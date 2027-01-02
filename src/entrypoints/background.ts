import { runStyleAsk, runStyleExample, undoStyleAsk } from '@/render/jev/run';
import { STYLE_ASK_MESSAGE, STYLE_EXAMPLES, STYLE_UNDO_MESSAGE } from '@/render/jev/message';
import { MatchPattern } from 'wxt/utils/match-patterns';
import { FILTER_KEY, updateStoredFilters } from "@/filter/store";
import { splitBadgeName } from "@/filter/badge-name";
import defaultFilter, { installDefaults } from "@/defaultFilters";
import { COLLECT_TABS_KEY } from "@/filter/tabs";
import { DEFAULT_CAPTURE_CHATS, DEFAULT_MAX_CHATS, missingMaxChats } from "@/reducer/setting";
import { migrateVerifiedMarkFilters } from "@/filter/verified-migration";
import { fetchChzzkBadgeGroups } from "@/api/chzzk";
import { fetchAndApplyOta, fetchIfStale } from "@/platform/ota-fetch";
import { installChzzkApiOriginRule } from "@/api/chzzk-channel";
import { CHANNEL_INFO_MESSAGE, CHANNEL_OFF_BADGE_MESSAGE } from "@/utils/channel-off";
import { clearAllChatHistory } from "@/utils/chat-history-store";
import { flipRatioOnPositionChange } from "@/utils/position-ratio";
import { migrateBadgeLook, migrateLargeLook, migrateLegacyTemplates } from "@/render/chzzk-style";
import { archiveStore, myChatStore, sanitizeArchivedChat } from "@/archive/chat-archive";
import { ANONYMOUS_STATS_KEY, clearUsage, flushUsage, recordUsage, statsEnabled } from "@/telemetry/usage-stats";
import { USAGE_MARK_MESSAGE, isUsageFlag } from "@/telemetry/usage-mark";

export default defineBackground(() => {
  console.log('Hello background!', { id: browser.runtime.id });

  // OTA selectors fetch — install/update 시 즉시 + browser startup + 매 SW wake 시 stale 체크.
  // alarms permission 안 씀 — MV3 SW는 다양한 이벤트(content msg, tab nav 등)로 자주 깨므로
  // 능동 사용자에겐 사실상 1시간(TTL) 내 갱신됨. 비활동 사용자는 다음 사용 시 갱신.
  browser.runtime.onInstalled.addListener(() => { fetchAndApplyOta(); });
  browser.storage.local.onChanged.addListener(changes => { flipRatioOnPositionChange(changes.position); });
  browser.runtime.onStartup.addListener(() => { fetchIfStale(); });
  // 채팅 유지는 브라우저를 다시 켜면 비운다(storage.local에 두지만 수명은 예전 storage.session과 같게).
  browser.runtime.onStartup.addListener(() => { clearAllChatHistory().catch(e => console.warn('[tbcv2 bg] chat history clear failed', e)); });
  // 채팅 유지를 끄면 저장해 둔 것도 지운다. 남겨 두면 다시 켰을 때 예전 채팅이 나온다.
  browser.storage.local.onChanged.addListener(changes => {
    if (changes.chatPersistence?.newValue === 'off') clearAllChatHistory().catch(e => console.warn('[tbcv2 bg] chat history clear failed', e));
  });
  fetchIfStale();

  installChzzkApiOriginRule().catch(e => console.warn('[tbcv2 bg] chzzk api rule failed', e));

  // 익명 사용 통계 (src/telemetry) — Chrome, Edge만. 브라우저를 켤 때와 서비스 워커가 깰 때 지난 날 기록을 보낸다.
  if (import.meta.env.BROWSER !== 'firefox') {
    browser.runtime.onStartup.addListener(() => { flushUsage().catch(e => console.warn('[tbcv2 bg] usage flush failed', e)); });
    flushUsage().catch(e => console.warn('[tbcv2 bg] usage flush failed', e));
    browser.storage.local.onChanged.addListener(changes => {
      if (ANONYMOUS_STATS_KEY in changes && !statsEnabled(changes[ANONYMOUS_STATS_KEY].newValue)) clearUsage().catch(e => console.warn('[tbcv2 bg] usage clear failed', e));
    });
  }


  // 설정 기본값 채우기 — 없는 key만 write. 몇 번 호출해도 안전(idempotent).
  //
  // onInstalled 본문에 인라인으로 두지 않는 이유:
  //  1) 예전엔 chzzk 배지 fetch 뒤에 있어서, 그 fetch가 실패하면(오프라인 설치,
  //     API 장애, 차단기/브라우저의 요청 차단) listener가 그 자리에서 reject →
  //     기본값 write가 통째로 스킵됐다. filter만 있고 position/containerRatio는
  //     없는 반쪽 상태가 되고, position이 없으면 applyRatio가 비율을 반전 적용해
  //     "새로고침하면 조정한 비율이 안 먹는다"로 드러난다.
  //  2) 이미 그 상태로 설치된 사용자는 재설치 전엔 복구가 안 되므로 SW wake마다
  //     한 번 더 돌려 자가 복구시킨다 (fetchIfStale과 같은 패턴).
  async function ensureDefaultSettings() {
    const DEFAULTS: Record<string, unknown> = {
      position: "up",
      pointBoxAuto: "on",
      darkTheme: "system",
      chatTime: "off",
      maximumNumberChats: DEFAULT_MAX_CHATS,
      advancedFilter: "off",
      platform: "chzzk",
      containerRatio: 30,
      collectedChatMarker: "on",
      jumpToBottomButton: "on",
      chatPersistence: "on",
      displayMode: "inline",
      floatingBgColor: '',
      chzzkChatSide: "right",
      chzzkProfileCopyId: "on",
      chzzkChatResize: "off",
      chzzkClearFixedOverlay: "off",
      chzzkScramble: "off",
      slimChat: "off",
      chzzkCustomTemplate: "off",
      anonymousStats: "on",
      collectTabPicker: "off",
      // chzzkCleanbot은 넣지 않는다. 치지직을 처음 열 때 정한다(content-scripts/chzzk/cleanbot-default.ts)
      jumpToOriginal: "off",
      captureChatsPerImage: DEFAULT_CAPTURE_CHATS,
    };

    const keys = Object.keys(DEFAULTS);
    const stored = await browser.storage.local.get(keys);

    // truthy 체크(||)가 아니라 undefined 체크 — containerRatio 0은 "한쪽 100%"를
    // 뜻하는 합법 값이고 floatingBgColor ''도 "자동 감지"라는 의미 있는 값이다.
    // ||로 덮으면 업데이트마다 사용자 설정이 default로 되돌아간다.
    const missing: Record<string, unknown> = {};
    for (const key of keys) {
      if (stored[key] === undefined || stored[key] === null) {
        missing[key] = DEFAULTS[key];
      }
    }
    // 최대 개수는 예전 스토어 빌드에서 비어 있었다 — 다른 설정이 있는 기존 사용자는 100이 아니라 넉넉하게.
    if ('maximumNumberChats' in missing) missing.maximumNumberChats = missingMaxChats(stored);

    // 채울 게 없으면 write 생략 — 불필요한 onChanged broadcast 방지.
    if (Object.keys(missing).length === 0) return;

    await browser.storage.local.set(missing);
  }

  // 저장된 필터를 다듬어 다시 쓴다(플랫폼 없는 옛 필터는 트위치, 조건 없는 필터는 삭제. src/filter/store.ts).
  // 필터가 아예 없으면 기본 필터. 네트워크 불필요.
  async function normalizeStoredFilters() {
    if (!(FILTER_KEY in await browser.storage.local.get(FILTER_KEY))) {
      await browser.storage.local.set({ [FILTER_KEY]: defaultFilter });
      return;
    }
    await updateStoredFilters(() => null);
  }

  async function migrateVerifiedFilters() {
    await updateStoredFilters(filters => {
      const { list, changed } = migrateVerifiedMarkFilters(filters);
      return changed ? list : null;
    });
  }

  // chzzk 배지 이미지 URL은 서버에서 바뀔 수 있어 install/update마다 재동기화.
  // 필터 매칭은 이미지 URL 기준이라, 실패하면 URL이 바뀐 배지의 필터는 다음 동기화까지 안 걸린다.

  async function syncChzzkBadgeImages() {
    const groups = await fetchChzzkBadgeGroups();

    const chzzkBadgeMap = new Map<string, string>();
    groups.forEach(g => g.badges.forEach(b => {
      chzzkBadgeMap.set(b.name, b.imageUrl);
    }));

    await updateStoredFilters(filters => filters.map(filterObj => {
      if (filterObj.platform !== 'chzzk') return filterObj;
      return {
        ...filterObj,
        filters: filterObj.filters.map(f => {
          // 그룹 없이 이름만 있는 조건은 건너뛴다
          const parts = f.badgeName ? splitBadgeName(f.badgeName) : undefined;
          const name = parts?.group !== undefined ? parts.name : undefined;
          return name && f.category === 'badge' && chzzkBadgeMap.has(name) ? { ...f, value: chzzkBadgeMap.get(name)! } : f;
        }),
      };
    }));
  }

  // 보관함·내 채팅 기간 만료 — 시작할 때와, 쓰는 중에는 한 시간에 한 번
  const chatStores = [archiveStore, myChatStore];
  let lastArchivePurge = 0;
  function purgeArchiveIfDue() {
    if (Date.now() - lastArchivePurge < 3_600_000) return;
    lastArchivePurge = Date.now();
    for (const store of chatStores) {
      store.loadSetting().then(s => store.purge(s.days)).catch(e => console.warn('[tbcv2 bg] archive purge failed', store.dbName, e));
    }
  }
  purgeArchiveIfDue();

  // 기본값은 네트워크와 무관하게 항상. SW wake마다 불리지만 위 조기 return 덕에
  // 정상 상태에선 storage read 1회로 끝난다.
  ensureDefaultSettings().catch(e => console.warn('[tbcv2 bg] ensureDefaultSettings failed', e));

  // 업데이트 직후, 이미 열린 치지직·트위치 탭에 새 콘텐츠 스크립트를 넣는다 — 옛 스크립트는 확장과 끊겨
  // 수집이 멈춘다(content-scripts/base/lifecycle.ts가 정리하고 안내를 띄운다). Chrome은 열린 탭에 새 스크립트를
  // 넣어 주지 않는다. Firefox는 설치·업데이트 때 열린 탭에 선언된 콘텐츠 스크립트를 스스로 넣어서 건너뛴다.
  // 페이지 쪽 스크립트(*-main.js, MAIN world)는 업데이트 뒤에도 페이지에 살아 있어 다시 넣지 않는다. 새로 설치했을 때는
  // 없으므로 함께 넣는다. 치지직이 채팅 소켓을 이미 연 뒤라 새로고침 전까지는 원본 채팅창의 줄을 읽어 수집한다.
  browser.runtime.onInstalled.addListener(details => {
    if (import.meta.env.BROWSER === 'firefox') return;
    if (details.reason === 'update' || details.reason === 'install') injectContentScripts(details.reason === 'install');
  });

  browser.runtime.onInstalled.addListener(async function (details) {
    if (details.reason === "install") {
      const next = installDefaults(await browser.storage.local.get([FILTER_KEY, COLLECT_TABS_KEY]));
      if (next) await browser.storage.local.set(next);
    }

    // 네트워크 없이 되는 것부터 — 아래 fetch가 죽어도 설정/필터는 유효한 상태로 남는다.
    await ensureDefaultSettings();
    await normalizeStoredFilters();
    // 치지직 인증 마크가 파트너, 챌린저, 공식으로 나뉘었다. 예전 "인증 마크"(지금의 파트너) 필터를 바꾼다 (다시 돌려도 그대로)
    await migrateVerifiedFilters().catch(e => console.warn('[tbcv2 bg] migrateVerifiedFilters failed', e));
    // 배지 목록이 바뀌는 업데이트가 있다(인증 마크 나누기 등) — 7일 보관본을 비워 선택 화면이 새 목록을 받게
    if (details.reason === 'update') {
      const all = await browser.storage.local.get(null);
      const stale = Object.keys(all).filter(k => k.startsWith('badges:chzzk:'));
      if (stale.length) await browser.storage.local.remove(stale);
    }
    // 템플릿 "글자 크기: 크게"는 스타일의 글자 크기로, 예전 후원과 선물 템플릿은 지금 것으로, 배지 숨김은 스타일로 옮겼다
    if (details.reason === 'update') {
        await migrateLargeLook().catch(e => console.warn('[tbcv2 bg] migrateLargeLook failed', e));
        await migrateLegacyTemplates().catch(e => console.warn('[tbcv2 bg] migrateLegacyTemplates failed', e));
        await migrateBadgeLook().catch(e => console.warn('[tbcv2 bg] migrateBadgeLook failed', e));
    }

    try {
      await syncChzzkBadgeImages();
    } catch (e) {
      console.warn('[tbcv2 bg] chzzk badge sync skipped', e);
    }
  });

  // 채팅 이미지 캡쳐: 호스트 페이지의 fetch는 CORS 막혀서 배지/이모트 이미지 못 읽음.
  // 확장 background는 host_permissions origin에 ACAO 없어도 fetch 가능 →
  // blob → data URL로 변환해서 content로 회신.
  //
  // MV3 service worker에선 async 리스너 + Promise 반환이 채널 닫힘으로 이어지는
  // 케이스가 있어, sendResponse + `return true` 정석 패턴 사용.
  async function handleImageFetch(url: string): Promise<{ dataUrl?: string; error?: string }> {
    try {
      const res = await fetch(url);
      if (!res.ok) return { error: `HTTP ${res.status}` };
      const blob = await res.blob();
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      const base64 = btoa(binary);
      const contentType = blob.type || res.headers.get('Content-Type') || 'image/png';
      return { dataUrl: `data:${contentType};base64,${base64}` };
    } catch (e) {
      console.warn('[tbcv2 bg] image fetch failed', url, e);
      return { error: String(e) };
    }
  }

  async function handleDownload(dataUrl: string, filename?: string): Promise<{ ok?: boolean; error?: string }> {
    if (!browser.downloads?.download) {
      // manifest엔 있지만 runtime에 미적용 — extension reload 필요
      const msg = 'downloads API unavailable. 확장 관리 페이지에서 확장 새로고침 필요';
      console.warn('[tbcv2 bg]', msg);
      return { error: msg };
    }
    try {
      // 브라우저별 갈래:
      //  - Firefox(background script): URL.createObjectURL 사용 가능. dataURL은
      //    content script origin 묶임 문제로 downloads.download가 거부 → bg에서
      //    fetch → blob → createObjectURL로 변환 후 downloads.
      //  - Chrome MV3 SW: URL.createObjectURL 미지원. 대신 dataURL을 그대로
      //    downloads.download에 전달 가능 (Chrome은 dataURL 수락).
      if (typeof URL.createObjectURL === 'function') {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        try {
          await browser.downloads.download({
            url: objectUrl,
            filename: filename ?? 'capture.png',
            saveAs: false,
          });
          return { ok: true };
        } finally {
          setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
        }
      } else {
        await browser.downloads.download({
          url: dataUrl,
          filename: filename ?? 'capture.png',
          saveAs: false,
        });
        return { ok: true };
      }
    } catch (e) {
      console.warn('[tbcv2 bg] download failed', e);
      return { error: String(e) };
    }
  }

  browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'fetchImageAsDataUrl' && typeof msg.url === 'string') {
      handleImageFetch(msg.url).then(sendResponse);
      return true; // 비동기 응답 — 채널 유지.
    }
    if (msg?.type === 'downloadDataUrl' && typeof msg.dataUrl === 'string') {
      handleDownload(msg.dataUrl, msg.filename).then(sendResponse);
      return true;
    }
    if (msg?.type === CHANNEL_OFF_BADGE_MESSAGE && _sender.tab?.id != null) {
      // 이 채널에서 끈 탭은 확장 아이콘을 흑백으로 — 끈 걸 잊고 "고장 났나?" 하지 않게.
      setChannelOffBadge(_sender.tab.id, !!msg.off);
      return false;
    }
    // 보관함·내 채팅 (src/archive) — 콘텐츠 스크립트가 2초마다 묶어 보낸다. 실패하면 ok:false로 알려 다시 보내게 한다.
    const putStore = chatStores.find(st => st.putMessage === msg?.type);
    if (putStore && Array.isArray(msg.chats) && _sender.id === browser.runtime.id) {
      const chats = msg.chats.map(sanitizeArchivedChat).filter((c: unknown) => c !== null);
      putStore.put(chats)
        .then(() => { sendResponse({ ok: true }); purgeArchiveIfDue(); })
        .catch(e => { console.warn('[tbcv2 bg] archive put failed', e); sendResponse({ ok: false }); });
      return true;
    }
    const hideStore = chatStores.find(st => st.hideMessage === msg?.type);
    if (hideStore && Array.isArray(msg.ids) && _sender.id === browser.runtime.id) {
      hideStore.hide(msg.ids.filter((id: unknown) => typeof id === 'string'))
        .then(() => sendResponse({ ok: true }))
        .catch(e => { console.warn('[tbcv2 bg] archive hide failed', e); sendResponse({ ok: false }); });
      return true;
    }
    if (import.meta.env.BROWSER !== 'firefox' && msg?.type === USAGE_MARK_MESSAGE && Array.isArray(msg.flags) && _sender.id === browser.runtime.id) {
      recordUsage(msg.flags.filter(isUsageFlag)).catch(e => console.warn('[tbcv2 bg] usage mark failed', e));
      return false;
    }
    // AI로 스타일 변경 (src/render/jev). 채팅 스타일 설정 화면이 보낸다
    if (msg?.type === STYLE_ASK_MESSAGE && STYLE_EXAMPLES.includes(msg.example) && _sender.id === browser.runtime.id) {
      runStyleExample(msg.example, msg.keepTemplate === true).then(sendResponse, () => sendResponse({ ok: false, why: 'failed' }));
      return true;
    }
    if (msg?.type === STYLE_ASK_MESSAGE && typeof msg.text === 'string' && _sender.id === browser.runtime.id) {
      runStyleAsk(msg.text, undefined, msg.keepTemplate === true).then(sendResponse);
      return true;
    }
    if (msg?.type === STYLE_UNDO_MESSAGE && _sender.id === browser.runtime.id) {
      undoStyleAsk().then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    }
    if (msg?.type === 'tbc-force-ota-fetch') {
      // content script가 selector 매칭 실패 감지 시 즉시 OTA fetch 요청.
      // chzzk가 selector 깨뜨린 직후 자동 복구 경로.
      fetchAndApplyOta().then(sendResponse);
      return true;
    }
    return false; // 다른 핸들러로 패스.
  });

  // URL filter로 우리 사이트(트위치/치지직) 탭에서만 발화. content script 리스너가
  // 없는 탭에 메시지 보내면 "Could not establish connection" 발생하므로 미연 차단.
  // 그래도 timing 이슈(content script 로딩 전 이벤트)는 남을 수 있어 sendMessage는 catch.
  browser.webNavigation.onHistoryStateUpdated.addListener(
    (details) => {
      browser.tabs.sendMessage(details.tabId, {
        action: "onHistoryStateUpdated",
        url: details.url,
      }).catch(() => { /* receiver 부재(네비게이션 직후 등) — 무시 */ });
    },
    {
      url: [
        { hostSuffix: '.twitch.tv' },
        { hostEquals: 'twitch.tv' },
        { hostEquals: 'chzzk.naver.com' },
      ],
    }
  );
});

/**
 * 이 채널에서 끈 탭은 확장 아이콘을 흑백으로 — 배지 글자는 크기를 못 바꿔 아이콘을 너무 가린다.
 * 흑백 그림은 원래 아이콘에서 한 번 만들어 둔다(OffscreenCanvas). 켜면 그 탭만 원래 아이콘으로.
 */
const ICON_PATH = '/icon/icon.png';
let grayIcons: Promise<Record<number, ImageData>> | null = null;
function getGrayIcons() {
  grayIcons ??= (async () => {
    const bmp = await createImageBitmap(await (await fetch(browser.runtime.getURL(ICON_PATH))).blob());
    const out: Record<number, ImageData> = {};
    for (const size of [16, 32]) {
      const ctx = new OffscreenCanvas(size, size).getContext('2d')!;
      ctx.drawImage(bmp, 0, 0, size, size);
      const img = ctx.getImageData(0, 0, size, size);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = Math.round(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
        d[i] = d[i + 1] = d[i + 2] = g;
        d[i + 3] = Math.round(d[i + 3] * 0.7);
      }
      out[size] = img;
    }
    return out;
  })();
  grayIcons.catch(() => { grayIcons = null; });
  return grayIcons;
}

async function setChannelOffBadge(tabId: number, off: boolean) {
  // MV3 action / MV2(Firefox) browserAction
  const action = browser.action ?? (browser as unknown as { browserAction: typeof browser.action }).browserAction;
  if (!action) return;
  try {
    if (off) await action.setIcon({ tabId, imageData: await getGrayIcons() as Record<string, ImageData> });
    else await action.setIcon({ tabId, path: ICON_PATH });
  } catch (e) {
    console.warn('[tbcv2 bg] channel off icon failed', e);
  }
}

const REINJECT_TARGETS: { matches: string[]; excludes: string[]; js: string; main: string; css: string }[] = [
  // entrypoints/*.content의 matches·excludeMatches와 같게 — 평소에 안 들어가는 프레임에 넣지 않으려고.
  { matches: ['*://chzzk.naver.com/*'], excludes: [], js: 'content-scripts/chzzk.js', main: 'content-scripts/chzzk-main.js', css: 'content-scripts/chzzk.css' },
  { matches: ['*://*.twitch.tv/*'], excludes: ['*://passport.twitch.tv/*', '*://gql.twitch.tv/*'], js: 'content-scripts/twitch.js', main: 'content-scripts/twitch-main.js', css: 'content-scripts/twitch.css' },
];

/** 이 탭에 이미 콘텐츠 스크립트가 돌고 있나. 설치하는 순간 불러오던 탭에는 Chrome이 스스로 넣는다 */
const hasContentScript = (tabId: number) =>
  browser.tabs.sendMessage(tabId, { type: CHANNEL_INFO_MESSAGE }, { frameId: 0 }).then(r => !!r, () => false);

/** 열린 치지직, 트위치 탭에 콘텐츠 스크립트를 넣는다. fresh: 새로 설치해 페이지 쪽 스크립트도 없다 */
async function injectContentScripts(fresh: boolean) {
  if (!browser.scripting?.executeScript) return;
  for (const t of REINJECT_TARGETS) {
    const matches = t.matches.map(p => new MatchPattern(p));
    const excludes = t.excludes.map(p => new MatchPattern(p));
    const wanted = (url: string) => matches.some(m => m.includes(url)) && !excludes.some(m => m.includes(url));
    const tabs = await browser.tabs.query({ url: t.matches }).catch(() => []);
    for (const tab of tabs) {
      if (tab.id == null || tab.discarded) continue;
      if (fresh && (tab.status !== 'complete' || await hasContentScript(tab.id))) continue;
      try {
        // allFrames는 excludeMatches를 모르고, 호스트 권한이 있는 다른 출처 iframe(pstatic 등)에도 들어간다.
        const frames = await browser.webNavigation.getAllFrames({ tabId: tab.id }) ?? [];
        const frameIds = frames.filter(f => wanted(f.url)).map(f => f.frameId);
        if (frameIds.length === 0) continue;
        const target = { tabId: tab.id, frameIds };
        await browser.scripting.insertCSS({ target, files: [t.css] });
        if (fresh) await browser.scripting.executeScript({ target, files: [t.main], world: 'MAIN' });
        await browser.scripting.executeScript({ target, files: [t.js] });
      } catch (e) {
        console.warn('[tbcv2 bg] reinject failed', tab.id, e);
      }
    }
  }
}
