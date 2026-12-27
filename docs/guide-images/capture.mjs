// 사이트 기능 안내(badgecollector.dev/extension/guide/)에 넣는 확장 화면을 찍는다.
// 빌드한 확장(.output/chrome-mv3)에 지어낸 필터, 채널, 보관 채팅을 넣고, 치지직 API와 방송 탭은 지어낸 응답으로 바꿔 끼운다.
// 실행: npm run build 뒤 node docs/guide-images/capture.mjs [출력 폴더]
//   출력 기본값: ../badgecollector-site/public/extension/guide
//   --debug 를 붙이면 자르기 전 전체 화면도 남긴다
//   --lists 는 설명서 틀(560x350)에 맞춘 좁은 목록 사진(marker, exclude, archive)만 찍는다. 틀에 맞추기는 frame.mjs
//   --advanced 는 고급 설정 사진만 찍는다
//   --dialog 는 필터 추가 창 사진(상태마다 한 장)과 자리(dialog.json)만 만든다
//   --tabcolor 는 탭의 이름, 색상 변경 창만 찍는다
//   --looks 는 채팅 스타일 사진(불러온 모양 셋과 HTML 편집 화면)만 찍는다
//   --live --capture 는 채팅 캡처 사진만 찍는다(낮은 창이라 고른 줄과 다운로드 버튼이 한 장에 든다)
//   --tabs 는 주요 기능의 탭 사진(tabs-main)만 찍는다
//   --live --pane 은 수집 창 대표 사진만 찍는다
//   --live 는 방송 화면 쪽만 찍는다(실제 치지직 방송, 1분 남짓). --url=<방송 주소>로 방송을 고른다
import { chromium } from "../../node_modules/playwright/index.mjs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const HERE = dirname(fileURLToPath(import.meta.url));
const EXT = resolve(HERE, "../../.output/chrome-mv3");
const args = process.argv.slice(2);
const DEBUG = args.includes("--debug");
const OUT = resolve(args.find(a => !a.startsWith("--")) ?? resolve(HERE, "../../../badgecollector-site/public/extension/guide"));
mkdirSync(OUT, { recursive: true });

// 지어낸 채널, 시청자만 쓴다. 사진은 글자 한 자를 얹은 색 동그라미
const avatar = (ch, bg) => "data:image/svg+xml," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${bg}"/><text x="32" y="42" font-size="28" text-anchor="middle" fill="#fff" font-family="sans-serif">${ch}</text></svg>`);
const CHANNELS = [
  { channelId: "aaaa1111", channelName: "노을빛방송", channelImageUrl: avatar("노", "#f59e0b"), verifiedMark: true, verifiedMarkType: "PARTNER" },
  { channelId: "bbbb2222", channelName: "고양이수다", channelImageUrl: avatar("고", "#10b981"), verifiedMark: false },
  { channelId: "cccc3333", channelName: "새벽게임단", channelImageUrl: avatar("새", "#6366f1"), verifiedMark: false },
];
const USERS = [
  { channelId: "u0001", channelName: "단골손님", channelImageUrl: avatar("단", "#ec4899"), verifiedMark: false },
  { channelId: "u0002", channelName: "단골손님2", channelImageUrl: avatar("단", "#0ea5e9"), verifiedMark: false },
  { channelId: "u0003", channelName: "단골집사장", channelImageUrl: avatar("단", "#84cc16"), verifiedMark: false },
];

const G = "https://ssl.pstatic.net/static/nng/glive/";
let n = 0;
const id = () => "g" + n++;
const f = (filters, extra = {}) => ({ filterType: "include", id: id(), filterNote: "", filters, platform: "chzzk", ...extra });
const badge = (img, badgeName) => ({ category: "badge", id: id(), type: "include", value: G + img, badgeName });
const FILTERS = [
  f([badge("icon/streamer.png", "역할: 스트리머")], { markerColor: "#FFC107" }),
  f([badge("icon/manager.png", "역할: 채널 관리자")], { markerColor: "#4ade80", filterChannelId: "aaaa1111", filterChannelName: "노을빛방송", filterChannelImage: CHANNELS[0].channelImageUrl }),
  f([{ category: "name", id: id(), type: "include", value: "단골손님", userId: "u0001", userImage: USERS[0].channelImageUrl }], { markerColor: "#60a5fa", filterNote: "매일 오는 분" }),
  f([{ category: "keyword", id: id(), type: "include", value: "공지" }], { markerColor: "#a78bfa", filterChannelId: "bbbb2222", filterChannelName: "고양이수다", filterChannelImage: CHANNELS[1].channelImageUrl }),
  // 새 설치와 같은 후원 탭 필터
  f([{ category: "kind", id: id(), type: "include", value: "donation" }], { tabId: "donation" }),
  f([{ category: "kind", id: id(), type: "include", value: "subscription" }], { tabId: "donation" }),
];
const TABS = [{ id: "default", name: "" }, { id: "donation", name: "후원" }];

// 보관함: 노을빛방송 어제 저녁 방송
const STREAMER = G + "icon/streamer.png", MANAGER = G + "icon/manager.png";
const ARCHIVE_LINES = [
  ["노을빛", [STREAMER], "오늘 방송 여기까지! 다들 고마워요"],
  ["노을빛매니저", [MANAGER], "공지: 다음 방송은 금요일 저녁 8시입니다"],
  ["단골손님", [], "오늘도 재밌었어요 금요일에 봐요"],
  ["노을빛", [STREAMER], "금요일엔 시청자 참여 게임 할게요"],
  ["노을빛매니저", [MANAGER], "참여 신청은 방송 시작 10분 전부터 받습니다"],
  ["노을빛", [STREAMER], "아 그리고 다음 주 화요일은 쉽니다"],
  ["단골손님", [], "푹 쉬세요!"],
  ["노을빛매니저", [MANAGER], "클립 올려 주신 분들 감사합니다"],
];
const MARKER = { 노을빛: "#FFC107", 노을빛매니저: "#4ade80", 단골손님: "#60a5fa" };

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), "tbc-guide-"));
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, viewport: { width: 1040, height: 1000 }, deviceScaleFactor: 2, locale: "ko-KR",
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--lang=ko", "--mute-audio"],
  });
  // 치지직 방송 탭이 열려 있는 것처럼: 확장 페이지의 tabs.query, tabs.sendMessage를 지어낸 응답으로
  await ctx.addInitScript(({ CHANNELS, USERS }) => {
    if (location.protocol !== "chrome-extension:") return;
    const all = [...CHANNELS, ...USERS];
    chrome.tabs.query = async () => [{ id: 4242, url: "https://chzzk.naver.com/live/aaaa1111", active: true, discarded: false }];
    chrome.tabs.sendMessage = async (_tab, msg) => {
      if (msg?.type === "tbc-chzzk-api") {
        const q = /search\/channels\?keyword=([^&]*)/.exec(msg.path);
        if (q) {
          const k = decodeURIComponent(q[1]);
          return { status: 200, body: { code: 200, content: { data: all.filter(c => c.channelName.includes(k)).map(channel => ({ channel })) } } };
        }
        const c = all.find(c => c.channelId === /channels\/([^/?]+)/.exec(msg.path)?.[1]);
        return c ? { status: 200, body: { code: 200, content: c } } : { status: 404, body: null };
      }
      if (msg?.type === "tbc-channel-info") return { platform: "chzzk", channelId: "aaaa1111", off: false };
      throw new Error("Could not establish connection. Receiving end does not exist.");
    };
  }, { CHANNELS, USERS });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  const host = new URL(sw.url()).host;
  const p = await ctx.newPage();
  await p.goto(`chrome-extension://${host}/setting.html`);
  await p.waitForTimeout(800);
  await p.evaluate(async ({ FILTERS, TABS, CHANNELS, LINES, MARKER }) => {
    const now = Date.now();
    await chrome.storage.local.set({
      filter: FILTERS,
      collectTabs: TABS,
      chatArchive: { enabled: true, days: 30 },
      archiveChannelNames: Object.fromEntries(CHANNELS.map(c => [c.channelId, { name: c.channelName, image: c.channelImageUrl, at: now }])),
    });
    const db = await new Promise((ok, no) => {
      const r = indexedDB.open("tbc-chat-archive", 1);
      r.onupgradeneeded = () => {
        const chats = r.result.createObjectStore("chats", { keyPath: "id" });
        chats.createIndex("channelTime", ["channel", "time"]);
        chats.createIndex("savedAt", "savedAt");
        r.result.createObjectStore("channels", { keyPath: "channel" });
      };
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    });
    const tx = db.transaction(["chats", "channels"], "readwrite");
    const start = new Date(); start.setDate(start.getDate() - 1); start.setHours(22, 41, 0, 0);
    const put = (cid, lines) => {
      const channel = `chzzk:${cid}:live`;
      lines.forEach(([nickname, badges, text], i) => {
        const time = start.getTime() + i * 47_000;
        tx.objectStore("chats").put({ id: `${channel}|${i}`, channel, time, savedAt: time, nickname, text, badges, kind: "chat", marker: MARKER[nickname] });
      });
      tx.objectStore("channels").put({ channel, platform: "chzzk", channelId: cid, mode: "live", lastAt: start.getTime() + lines.length * 47_000 });
    };
    put("aaaa1111", LINES);
    put("bbbb2222", LINES.slice(0, 3).map(([, b, t]) => ["고양이집사", b, t]));
    put("cccc3333", LINES.slice(0, 5).map(([, b, t]) => ["새벽대장", b, t]));
    await new Promise(ok => { tx.oncomplete = ok; });
  }, { FILTERS, TABS, CHANNELS, LINES: ARCHIVE_LINES, MARKER });
  return { ctx, p, host };
}

/** el에서 위로 올라가 너비가 minWidth 넘는 상자를 찾아 그만큼 찍는다 */
async function shot(p, name, locator, { minWidth = 0, pad = 0 } = {}) {
  if (DEBUG) await p.screenshot({ path: join(OUT, `debug-${name}.png`), fullPage: true });
  const r = await locator.evaluate((e, minWidth) => {
    while (e.parentElement && e.getBoundingClientRect().width < minWidth) e = e.parentElement;
    const b = e.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }, minWidth);
  await p.screenshot({ path: join(OUT, `${name}.png`), clip: { x: r.x - pad, y: r.y - pad, width: r.width + pad * 2, height: r.height + pad * 2 } });
  console.log("saved", name);
}

/** from 글자가 든 상자 위쪽부터 to 글자가 든 상자 아래쪽까지. 글자에서 위로 올라가 너비가 minWidth 넘는 상자를 쓴다 */
// padY: 위아래 여백을 따로 줄 때 (바로 위아래에 다른 카드가 붙어 있으면 0)
// card: from이 든 둥근 카드 전체를 찍는다 (to는 무시). 카드 안쪽만 자르면 가장자리에 옆 테두리가 걸린다
async function shotRange(p, name, from, to, { minWidth = 600, toWidth = minWidth, pad = 12, padY = pad, maxHeight = 0, fromBox = false, card = false } = {}) {
  if (DEBUG) await p.screenshot({ path: join(OUT, `debug-${name}.png`), fullPage: true });
  const r = await p.evaluate(({ from, to, minWidth, toWidth, maxHeight, fromBox, card }) => {
    const el = (text, minWidth) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t = w.nextNode(); t; t = w.nextNode()) {
        if (t.textContent.trim() !== text) continue;
        let e = t.parentElement;
        if (!e.getClientRects().length) continue;
        while (e.parentElement && e.getBoundingClientRect().width < minWidth) e = e.parentElement;
        return e;
      }
      throw new Error("not found: " + text);
    };
    const box = (text, minWidth) => el(text, minWidth).getBoundingClientRect();
    if (card) {
      let e = el(from, minWidth);
      while (e.parentElement && getComputedStyle(e).borderTopLeftRadius === "0px") e = e.parentElement;
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }
    const a = box(from, minWidth), b = box(to, toWidth);
    // fromBox: 가로는 from 상자에 맞춘다 (to가 그 안에 뜨는 목록일 때)
    const x = fromBox ? a.x : Math.min(a.x, b.x), right = fromBox ? a.right : Math.max(a.right, b.right);
    const y = Math.min(a.y, b.y);
    let height = Math.max(a.bottom, b.bottom) - y;
    if (maxHeight) height = Math.min(height, maxHeight);
    return { x, y, width: right - x, height };
  }, { from, to, minWidth, toWidth, maxHeight, fromBox, card });
  await p.screenshot({ path: join(OUT, `${name}.png`), clip: { x: r.x - pad, y: r.y - padY, width: r.width + pad * 2, height: r.height + padY * 2 } });
  console.log("saved", name);
}

// 방송 화면 쪽(모아보기, 캡처, 팝오버)은 실제 치지직 방송을 띄워 찍는다. 시청자 닉네임, 채팅, 구독 배지, 후원 순위는
// 찍기 전에 지어낸 것으로 바꾸고, 새로 들어오는 채팅도 바로 바꾼다. 찍은 뒤 사람이 한 번 더 확인할 것.
const FAKE_NAMES = ["달빛산책", "치즈한조각", "오늘도출근", "새벽감성", "고양이집사", "라면두개", "초록사과", "구름위산책", "느긋한하루", "바닷가소년",
  "주말엔게임", "별빛수집가", "파란우산", "따뜻한라떼", "단골손님", "졸린펭귄", "산책하는곰", "노란우비"];
const FAKE_LAUGH = ["ㅋㅋㅋㅋㅋ", "ㅋㅋㅋ 이게 되네", "ㅋㅋㅋㅋㅋㅋㅋㅋ", "아 ㅋㅋ 진짜", "ㅋㅋㅋ 타이밍 봐", "ㅋㅋ 나만 웃겨?", "ㅋㅋㅋㅋ 레전드"];
const FAKE_TEXT = ["안녕하세요", "오늘 방송 재밌네요", "방금 그거 뭐였죠", "와 대박", "화질 좋다", "점심 뭐 드셨어요", "오늘 몇 시까지 해요?", "GG",
  "이거 어떻게 깨요", "다음 판 가자", "목소리 좋다", "와 소름", ...FAKE_LAUGH];

async function anonymize(p) {
  await p.evaluate(({ NAMES, LAUGH, TEXT, BADGE }) => {
    if (window.__anon) return window.__anon();
    const pick = (arr, key) => { let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0; return arr[Math.abs(h) % arr.length]; };
    // 모아보기 목록은 React가 노드를 그대로 두고 글자만 바꾸기도 해서, 표시를 남기지 않고 지어낸 글자가 아니면 늘 다시 쓴다
    const fake = new Set([...NAMES, ...LAUGH, ...TEXT]), names = new Set(NAMES);
    // 치지직 채팅 닉네임, 팝오버 막대, 확장이 직접 그린 줄(새로고침 전에 모인 채팅)의 닉네임
    const NICKS = '[class*="_nickname_"] [class*="_text_"], .tbcv2-float-nick, .tbc-chat-nick';
    const fix = () => {
      for (const el of document.querySelectorAll(NICKS)) {
        if (!names.has(el.textContent)) el.textContent = pick(NAMES, el.textContent);
      }
      // 채팅 한 줄 안의 다른 글자(본문, 후원 문구)는 전부. 한 줄 = 닉네임 하나만 든 가장 큰 상자 (모아보기는 data-tbc-chat-key)
      const NICK = '[class*="_nickname_"] [class*="_text_"]';
      const items = new Set(document.querySelectorAll("[data-tbc-chat-key]"));
      for (const nick of document.querySelectorAll(NICK)) {
        if (nick.closest("[data-tbc-chat-key], .tbcv2-float")) continue;
        let row = nick;
        while (row.parentElement && row.parentElement.tagName !== "ASIDE" && row.parentElement.querySelectorAll(NICK).length === 1) row = row.parentElement;
        items.add(row);
      }
      const keep = /^[\d,.:\s]*$/;
      for (const item of items) {
        // 채널 이모티콘도 그 채널 그림이라 글자로 (한 줄에 하나만 남기고 지운다)
        // 치지직 공통 그림(ssl.pstatic.net/static: 치즈, 기본 이모티콘)과 배지는 그대로
        const emotes = [...item.querySelectorAll("img")].filter(img => !img.closest('[class*="_nickname_"], [class*="_icon_"]') && img.src.includes("nng-phinf") && !img.src.includes("/badge/"));
        emotes.forEach((img, i) => i === 0 ? img.replaceWith(document.createTextNode(pick(LAUGH, img.src))) : img.remove());
        const w = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
        for (let t = w.nextNode(); t; t = w.nextNode()) {
          const v = t.textContent.trim();
          if (!v || keep.test(v) || fake.has(v)) continue;
          if (t.parentElement.closest('[class*="_nickname_"], .tbc-chat-nick, .tbcv2-chat-time, button:not([class*="_nickname_"])')) continue;
          t.textContent = pick(v.includes("ㅋ") ? LAUGH : TEXT, v);
        }
      }
      for (const nick of document.querySelectorAll(".tbcv2-float-nick")) {
        const t = nick.nextSibling;
        if (t?.nodeType === 3 && !fake.has(t.textContent)) t.textContent = pick(t.textContent.includes("ㅋ") ? LAUGH : TEXT, t.textContent);
      }
      for (const el of document.querySelectorAll(NICKS)) {
        if (!names.has(el.textContent)) el.textContent = pick(NAMES, el.textContent);
      }
      // 채널마다 그린 구독 배지는 일반 배지로
      for (const img of document.querySelectorAll('img[src*="/subscription/"]')) if (img.src !== BADGE) img.src = BADGE;
    };
    const hide = () => {
      // 후원 순위(시청자 닉네임), 입력창 안내. 채팅창 위 순위 띠는 이름표 없이 메달만 있어서 class로
      for (const el of document.querySelectorAll('aside [class*="ranking" i]')) if (!el.closest('[class*="ranking" i] [class*="ranking" i]')) el.style.display = "none";
      // 채팅 목록 위에 겹쳐 띄우는 고정 영역(미션 카드, 고정 메시지)
      for (const el of document.querySelectorAll('aside [class*="_fixed_"]')) if (getComputedStyle(el).position === "absolute") el.style.display = "none";
      for (const el of document.querySelectorAll("aside *")) {
        if (el.childElementCount === 0 && /파워 랭킹|후원 랭킹|피버타/.test(el.textContent)) {
          let box = el; while (box.parentElement && box.parentElement.tagName !== "ASIDE" && box.parentElement.childElementCount < 3) box = box.parentElement;
          box.style.display = "none";
        }
      }
    };
    const all = () => { if (!window.__hold) { fix(); hide(); } };
    new MutationObserver(all).observe(document.body, { childList: true, subtree: true, characterData: true });
    setInterval(all, 50);
    window.__anon = all;
    all();
  }, { NAMES: FAKE_NAMES, LAUGH: FAKE_LAUGH, TEXT: FAKE_TEXT, BADGE: G + "badge/cheatkey_12m.png" });
}

// 대표 사진(pane)의 채팅. 위 칸은 스트리머, 매니저, 파트너만, 아래 칸은 시청자 사이에 같은 채팅이 섞인 모습
const HERO = [
  ["m", "노을지기", "오늘 시참은 9시부터 받습니다"], ["s", "노을빛방송", "잠깐 물 마시고 올게요"], ["p", "고양이수다", "이따 같이 해요"],
  ["s", "노을빛방송", "좋아요 10분 뒤에 봐요"], ["m", "노을지기", "공지 확인해 주세요"], ["p", "밤하늘게임", "저도 자리 있나요?"],
  ["s", "노을빛방송", "한 자리 남았어요"], ["p", "밤하늘게임", "지금 갈게요"], ["m", "노을지기", "참여 신청은 마감입니다"],
  ["s", "노을빛방송", "다음 판 바로 시작해요"],
];
const HERO_HEIGHT = 760;
const HERO_BADGE = { s: G + "icon/streamer.png", m: G + "icon/manager.png", p: "https://ssl.pstatic.net/static/nng/glive/image/icon_partner_mark.png" };

// 채팅창을 그대로 복제해 얹고 복제본의 줄만 바꾼다. 뒤의 진짜 채팅이 계속 흘러도 사진에는 안 나온다
async function stageHero(p) {
  return p.evaluate(({ HERO, HERO_BADGE, VIEWERS, TEXT, HEIGHT }) => {
    window.__anon(); window.__hold = true;
    const aside = document.querySelector("#chzzk-container").closest("aside");
    const copy = aside.cloneNode(true);
    const r = aside.getBoundingClientRect();
    aside.parentElement.append(copy);
    Object.assign(copy.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: HEIGHT + "px", zIndex: 99999, background: "#141517" });
    // 부모에 transform이 있으면 fixed도 부모 기준이라 어긋난 만큼 되돌린다
    const c = copy.getBoundingClientRect();
    copy.style.left = r.left - (c.left - r.left) + "px"; copy.style.top = r.top - (c.top - r.top) + "px";
    const src = [...aside.querySelectorAll("*")], dst = [...copy.querySelectorAll("*")];
    src.forEach((e, i) => { if (e.scrollTop) dst[i].scrollTop = e.scrollTop; });
    const NICK = '[class*="_nickname_"] [class*="_text_"]';
    const shown = e => { const b = e.getBoundingClientRect(); return b.height > 0; };
    const seen = dst.filter(e => e.matches(NICK) && shown(e));
    const rowOf = n => { const c = n.closest("[data-tbc-chat-key]"); if (c) return c; let x = n; while (x.parentElement !== copy && x.parentElement.querySelectorAll(NICK).length === 1) x = x.parentElement; return x; };
    const inPane = n => !!n.closest("#chzzk-container");
    const simple = n => { const row = rowOf(n); return row.getBoundingClientRect().height < 40; };
    const badged = n => n.closest('[class*="_nickname_"]').parentElement.querySelector("img");
    // 줄을 갈아 끼우기 전에 본뜰 줄과 목록을 먼저 잡아 둔다
    const base = Object.fromEntries([true, false].map(where => {
      const row = rowOf(seen.filter(n => inPane(n) === where && simple(n)).find(badged));
      return [where, { row: row.cloneNode(true), list: row.parentElement }];
    }));
    const make = (where, [kind, nick, text], color) => {
      const row = base[where].row.cloneNode(true);
      const n = row.querySelector(NICK);
      const imgs = [...row.querySelectorAll("img")];
      imgs.forEach((im, i) => { if (i || !kind) (im.closest('[class*="_icon_"], [class*="_badge_"]') ?? im).remove(); else { im.removeAttribute("srcset"); im.src = HERO_BADGE[kind]; } });
      n.textContent = nick;
      const w = document.createTreeWalker(row, NodeFilter.SHOW_TEXT), rest = [];
      for (let x = w.nextNode(); x; x = w.nextNode()) if (x.textContent.trim() && !n.contains(x)) rest.push(x);
      rest.forEach((x, i) => { x.textContent = i === rest.length - 1 ? text : ""; });
      for (const e of [n, ...row.querySelectorAll('[class*="_nickname_"]')]) e.style.color = color;
      row.classList.toggle("tbcv2-highlight", false);
      row.querySelectorAll(".tbcv2-highlight").forEach(e => e.classList.remove("tbcv2-highlight"));
      return row;
    };
    const COLOR = { s: "#e2b13c", m: "#4ec08a", p: "#7aa7f0" };
    const VC = ["#a96fc9", "#5aa2c4", "#c9775a", "#79a85a", "#c46a94"];
    const hl = document.querySelector(".tbcv2-highlight");
    const hlStyle = hl?.getAttribute("style") ?? "";
    const place = (where, rows) => {
      const list = base[where].list;
      const made = rows.map((x, i) => make(where, x, x[0] ? COLOR[x[0]] : VC[i % 5]));
      // 치지직 채팅 목록은 아래가 먼저인 배치(column-reverse)다
      list.replaceChildren(...(getComputedStyle(list).flexDirection === "column-reverse" ? [...made].reverse() : made));
      return made;
    };
    place(true, HERO);
    const last = HERO.slice(-3), v = i => [null, VIEWERS[i], TEXT[i]];
    const chat = place(false, [v(0), v(1), v(2), last[0], v(3), v(4), v(5), last[1], v(6), v(7), last[2], v(8)]);
    for (const i of [3, 7, 10]) {
      const t = chat[i];
      t.classList.add("tbcv2-highlight"); if (hlStyle) t.setAttribute("style", hlStyle);
    }
    for (const e of [...copy.querySelectorAll("*")]) if (e.scrollHeight > e.clientHeight + 2) e.scrollTop = e.scrollHeight;
    // 입력창 위까지만 찍는다. 사진 안의 닉네임이 모두 지어낸 것인지도 돌려준다
    const box = copy.getBoundingClientRect();
    const input = [...copy.querySelectorAll("textarea, [contenteditable], [class*='input']")].map(e => e.getBoundingClientRect().top).filter(y => y > box.top + 200)[0] ?? box.bottom;
    const known = new Set([...HERO.map(h => h[1]), ...VIEWERS]);
    return { clip: { x: box.x, y: box.y, width: box.width, height: input - box.y - 8 }, moved: [box.x - r.x, box.y - r.y],
      strangers: [...copy.querySelectorAll(NICK)].map(e => e.textContent).filter(n => !known.has(n)) };
  }, { HERO, HERO_BADGE, HEIGHT: HERO_HEIGHT, VIEWERS: FAKE_NAMES, TEXT: ["안녕하세요", "ㅋㅋㅋㅋㅋ", "방금 그거 뭐였죠", "와 대박", "ㅋㅋㅋ 이게 되네", "다음 판 가자", "저도 하고 싶어요", "ㅋㅋㅋㅋㅋㅋ", "기대된다", "GG"] });
}

async function live() {
  const { ctx, p } = await launch();
  try {
    // 모아보기가 잘 차도록 ㅋ 키워드 필터를 더하고, 수집 표시 색을 보이게
    await p.evaluate(async () => {
      const { filter } = await chrome.storage.local.get("filter");
      filter.push({ filterType: "include", id: "kk", filterNote: "", platform: "chzzk", markerColor: "#60a5fa", filters: [{ category: "keyword", id: "kk1", type: "include", value: "ㅋ" }] });
      await chrome.storage.local.set({ filter });
    });
    const lives = await (await fetch("https://api.chzzk.naver.com/service/v1/lives?size=10&sortType=POPULAR", { headers: { "User-Agent": "Mozilla/5.0" } })).json();
    const url = args.find(a => a.startsWith("--url="))?.slice(6) ?? `https://chzzk.naver.com/live/${lives.content.data[3].channel.channelId}`;
    console.log("방송", url);
    const tab = await ctx.newPage();
    await tab.setViewportSize({ width: 1280, height: args.includes("--capture") ? 640 : 1000 });
    await tab.goto(url);
    await anonymize(tab);
    await tab.waitForTimeout(args.includes("--pane") || args.includes("--capture") ? 25000 : 90000);
    if (DEBUG) writeFileSync(join(OUT, "debug-rows.html"), await tab.evaluate(() =>
      [...document.querySelectorAll("#chzzk-container [data-tbc-chat-key]")].slice(-12).map(e => e.outerHTML).join("\n\n")));
    const chatBox = () => tab.evaluate(() => {
      const a = document.querySelector("#chzzk-container, #tbc-floating-chzzk").closest("aside"); const r = a.getBoundingClientRect();
      const input = [...a.querySelectorAll("textarea, [contenteditable], [class*='input']")].map(e => e.getBoundingClientRect().top).filter(t => t > 300)[0] ?? r.bottom;
      return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, input - r.y - 8) };
    });
    if (!args.includes("--capture")) {
    // 6-1. 기본 수집 창: 채팅창이 위아래로 나뉜 모습. 원래 채팅창에 수집 표시 띠가 보일 때까지 기다린다
    await tab.waitForFunction(() => {
      const line = document.querySelector("#handle-container").getBoundingClientRect().bottom;
      const bottom = document.querySelector("#chzzk-container").closest("aside").getBoundingClientRect().bottom - 150;
      return [...document.querySelectorAll(".tbcv2-highlight")].filter(e => {
        const r = e.getBoundingClientRect();
        return r.height > 0 && r.top > line + 10 && r.bottom < bottom;
      }).length >= 2;
    }, null, { timeout: 20000 }).catch(() => console.log("수집 표시가 두 줄 보이지 않는다. 대표 사진은 줄을 새로 그리므로 그대로 진행"));
    await anonymize(tab);
    await tab.waitForTimeout(300);
    const hero = await stageHero(tab);
    console.log("hero", hero);
    if (hero.strangers.length || hero.moved.some(d => Math.abs(d) > 1)) throw new Error("대표 사진에 실제 닉네임이 남았거나 복제본이 어긋났다");
    await tab.waitForTimeout(1500);
    await tab.screenshot({ path: join(OUT, "pane.png"), clip: hero.clip });
    console.log("saved pane");
    if (args.includes("--pane")) return;
    }
    await tab.reload();
    await anonymize(tab);
    await tab.waitForTimeout(60000);
    // 7. 캡처: 팝업의 "채팅 캡처 시작"과 같은 메시지를 보내고 채팅 세 줄을 고른다
    const sw = ctx.serviceWorkers()[0];
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ url: "*://chzzk.naver.com/*" });
      await chrome.tabs.sendMessage(t.id, { type: "tbc-start-capture" });
    });
    await tab.waitForTimeout(800);
    // 목록 창 안에 통째로 보이는 줄 가운데 아래쪽 세 줄(사이 하나 건너)을 고른다.
    // 맨 아래 줄은 피한다: 새 채팅이 들어오면 위로 밀려 올라가므로 아래쪽이어야 찍을 때까지 창 안에 남는다
    await tab.evaluate(() => {
      const rows = [...document.querySelectorAll("#chzzk-container [data-tbc-chat-key]")];
      let box = rows[0]?.parentElement;
      while (box && box.scrollHeight <= box.clientHeight) box = box.parentElement;
      const c = box.getBoundingClientRect();
      const visible = rows.filter(e => {
        const r = e.getBoundingClientRect();
        return r.height > 0 && r.top >= c.top && r.bottom <= c.bottom;
      });
      const n = visible.length;
      for (const i of [n - 5, n - 4, n - 2]) visible[i]?.click();
    });
    // 붐비는 방송이면 고른 줄이 금방 위로 밀려 올라가 바로 찍는다
    await tab.waitForTimeout(100);
    await anonymize(tab);
    await tab.screenshot({ path: join(OUT, "capture.png"), clip: await chatBox() });
    console.log("saved capture");
    if (args.includes("--capture")) return;
    if (DEBUG) await tab.screenshot({ path: join(OUT, "debug-capture.png") });
    await tab.getByRole("button", { name: "취소", exact: true }).click();
    // 7-1. 수집 창 탭 고르기: 막대 오른쪽 끝의 탭 버튼을 눌러 목록을 연다
    await p.evaluate(() => chrome.storage.local.set({ collectTabPicker: "on" }));
    await tab.reload();
    await anonymize(tab);
    await tab.waitForTimeout(30000);
    await tab.locator('button[aria-label="수집 창 탭"]').click();
    await tab.waitForTimeout(500);
    await anonymize(tab);
    await tab.screenshot({ path: join(OUT, "tab-pane.png"), clip: await chatBox() });
    console.log("saved tab-pane");
    await tab.keyboard.press("Escape");
    // 8. 팝오버
    await p.evaluate(() => chrome.storage.local.set({ displayMode: "floating", collectTabPicker: "off" }));
    await tab.reload();
    await anonymize(tab);
    await tab.waitForTimeout(30000);
    // 닫혀 있는 평소 모습 (채팅창은 그대로, 위에 막대 한 줄)
    await tab.screenshot({ path: join(OUT, "popover-closed.png"), clip: await chatBox() });
    console.log("saved popover-closed");
    await tab.locator("#tbc-floating-chzzk").click({ position: { x: 40, y: 10 } });
    await tab.waitForTimeout(1000);
    await anonymize(tab);
    await tab.screenshot({ path: join(OUT, "popover.png"), clip: await chatBox() });
    console.log("saved popover");
  } finally {
    await ctx.close();
  }
}

// 주요 기능의 탭 사진: 그룹마다 탭을 나눈 필터 목록. 이름은 모두 지어낸 것
async function tabsMain(p, page) {
  const person = (name, bg, i, tabId) => f([{ category: "name", id: id(), type: "include", value: name, userId: "t000" + i, userImage: avatar(name[0], bg) }], { tabId });
  await p.setViewportSize({ width: 720, height: 1000 });
  await p.evaluate(async s => { await chrome.storage.local.set(s); }, {
    collectTabs: [{ id: "default", name: "" }, { id: "crew", name: "합방 멤버" }, { id: "cup", name: "대회 참가자" }, { id: "donation", name: "후원" }],
    filter: [
      FILTERS[0], FILTERS[1], FILTERS[4], FILTERS[5],
      person("노을빛방송", "#f59e0b", 1, "crew"), person("고양이수다", "#10b981", 2, "crew"), person("밤하늘게임", "#6366f1", 3, "crew"), person("새벽라디오", "#ec4899", 4, "crew"),
      ...["은하수탑", "초록정글", "파도미드"].map((n, i) => person(n, "#0ea5e9", 5 + i, "cup")),
    ],
  });
  await page("filter");
  await p.getByText("합방 멤버", { exact: true }).first().click();
  await p.mouse.move(0, 0);
  await p.waitForTimeout(600);
  await shotRange(p, "tabs-main", "합방 멤버", null, { minWidth: 400, card: true, pad: 0 });
}

// 설명서 틀에 맞춘 좁은 목록. 뒤에 쓸 사진은 frame.mjs가 560x350으로 맞춘다
async function lists(p, page) {
  const card = (name, from) => shotRange(p, name, from, null, { minWidth: 400, card: true, pad: 0 });
  await p.setViewportSize({ width: 620, height: 1000 });
  await page("filter"); await p.mouse.move(0, 0); await p.waitForTimeout(400);
  await p.locator('button[aria-label="수집 표시 색"]').first().click();
  await p.waitForTimeout(500);
  {
    const r = await p.evaluate(() => {
      const panel = document.querySelector('[role="dialog"][aria-label="수집 표시 색"]').getBoundingClientRect();
      let row = document.querySelector('button[aria-label="수집 표시 색"]');
      while (row.parentElement && row.getBoundingClientRect().width < 500) row = row.parentElement;
      const a = row.getBoundingClientRect();
      return { x: 0, y: a.y - 90, width: innerWidth, height: panel.bottom + 16 - a.y + 90 };
    });
    await p.screenshot({ path: join(OUT, "marker.png"), clip: r });
    console.log("saved marker");
  }
  await p.keyboard.press("Escape");
  await page("archive");
  await p.getByText("채팅 8개").click(); await p.waitForTimeout(1200);
  await shotRange(p, "archive", "채팅 8개", "오늘 방송 여기까지! 다들 고마워요", { minWidth: 400, pad: 8 });
  await p.evaluate(async F => { await chrome.storage.local.set({ filter: F }); }, [
    FILTERS[0], FILTERS[2],
    f([{ category: "name", id: id(), type: "include", value: "도배봇" }], { filterType: "exclude" }),
    f([badge("image/icon_partner_mark.png", "역할: 파트너 마크")], { filterType: "sleep" }),
  ]);
  await page("filter"); await p.mouse.move(0, 0); await p.waitForTimeout(400);
  await card("exclude", "필터 4개");
}

// 고급 설정: 채널 관리자 배지와 키워드 공지, 두 조건을 모두 만족하는 필터. 창 위쪽의 고급 설정 스위치까지 찍고, frame.mjs의 spot에 넣을 스위치 자리를 출력한다
async function advanced(p, page) {
  const size = p.viewportSize();
  await p.setViewportSize({ width: 640, height: 1000 });
  await page("filter");
  await p.getByRole("button", { name: "새 필터 추가" }).click();
  await p.waitForTimeout(1500);
  await p.getByRole("switch", { name: "고급 설정" }).click();
  await p.waitForTimeout(500);
  await p.getByRole("dialog").getByText("채널 관리자", { exact: true }).first().click();
  await p.waitForTimeout(500);
  await p.getByRole("button", { name: "선택 추가" }).click();
  await p.waitForTimeout(400);
  await p.getByRole("button", { name: "조건 추가" }).click();
  await p.waitForTimeout(300);
  await p.getByRole("dialog").getByRole("combobox").filter({ hasText: "닉네임" }).first().click();
  await p.getByRole("option", { name: "키워드" }).click();
  await p.getByRole("dialog").getByRole("combobox").filter({ hasText: "키워드" }).locator("xpath=following::input[not(@aria-hidden)][1]").fill("공지");
  await p.waitForTimeout(400);
  await p.mouse.move(0, 0);
  const { clip, spot } = await p.evaluate(() => {
    const d = document.querySelector('[role="dialog"]').getBoundingClientRect();
    const sw = [...document.querySelectorAll('[role="switch"]')].find(e => (e.closest("label") ?? e.parentElement).textContent.includes("고급 설정"));
    const q = (sw.closest("label") ?? sw.parentElement).getBoundingClientRect();
    return { clip: { x: d.x, y: d.y, width: d.width, height: d.height }, spot: [q.x - d.x, q.y - d.y, q.width, q.height].map(Math.round) };
  });
  await p.screenshot({ path: join(OUT, "advanced.png"), clip });
  console.log("saved advanced", clip, "spot", spot);
  await p.setViewportSize(size);
}

// 필터 추가: 새 필터 추가 창 전체를 상태마다 찍고, 설명이 가리키는 자리(창 크기에 대한 %)를 dialog.json에 쓴다.
// 설명서는 번호를 누르면 그 상태의 사진으로 바꾸고 자리만 밝게 한다. 틀 맞춤(frame.mjs) 없이 그대로 쓴다
async function dialog(p, page) {
  await p.setViewportSize({ width: 1060, height: 800 });
  const d = p.getByRole("dialog"), spots = {};
  const cat = (from, to) => p.locator('[role="combobox"]').filter({ hasText: from }).first().click({ timeout: 5000 })
    .then(() => p.getByRole("option", { name: to }).click({ timeout: 5000 }));
  const open = async () => {
    await page("filter");
    await p.getByRole("button", { name: "새 필터 추가" }).click();
    await p.waitForTimeout(1500);
  };
  const shoot = async (name, ids) => {
    await p.mouse.move(0, 0);
    await p.waitForTimeout(400);
    const { clip, ...rest } = await p.evaluate(ids => {
      const box = document.querySelector('[role="dialog"]').getBoundingClientRect();
      const leaf = text => [...document.querySelectorAll('[role="dialog"] *')].find(e => e.children.length === 0 && e.textContent.trim().replace(/\s*\*$/, "") === text);
      const card = text => {
        let e = leaf(text);
        while (e.parentElement && (getComputedStyle(e).borderTopLeftRadius === "0px" || e.getBoundingClientRect().width < 300)) e = e.parentElement;
        return e.getBoundingClientRect();
      };
      const union = (...a) => { const x = Math.min(...a.map(r => r.left)), y = Math.min(...a.map(r => r.top)); return { left: x, top: y, right: Math.max(...a.map(r => r.right)), bottom: Math.max(...a.map(r => r.bottom)) }; };
      const rows = () => {
        const label = leaf("카테고리").getBoundingClientRect(), c = card("카테고리");
        const boxes = [...document.querySelectorAll('[role="dialog"] [role="combobox"], [role="dialog"] input')].map(e => e.getBoundingClientRect()).filter(r => r.width && r.top >= label.bottom - 2 && r.top < label.bottom + 80 && r.left < c.right);
        return { left: c.left + 8, right: c.right - 8, top: label.top - 7, bottom: Math.max(...boxes.map(r => r.bottom)) + 8 };
      };
      const list = () => [...document.querySelectorAll('[role="listbox"], ul')].filter(e => !e.closest('[role="dialog"]') || e.getAttribute("role") === "listbox").map(e => e.getBoundingClientRect()).filter(r => r.width > 80 && r.height > 40);
      const pad = (r, n) => ({ left: r.left - n, top: r.top - n, right: r.right + n, bottom: r.bottom + n });
      const find = {
        badge: () => { const t = leaf("배지 선택").getBoundingClientRect(); return [{ left: t.left - 10, top: t.top - 10, right: box.right - 6, bottom: box.bottom - 78 }]; },
        person: () => [rows(), ...list().map(r => pad(r, 7))],
        keyword: () => [rows()],
        kind: () => [rows(), ...list().map(r => pad(r, 7))],
        type: () => { const b = e => [...document.querySelectorAll('[role="dialog"] button, [role="dialog"] [role="radio"], [role="dialog"] label')].find(x => x.textContent.trim().endsWith(e)).getBoundingClientRect(); return [pad(union(b("수집"), b("제외")), 6)]; },
        advanced: () => { const sw = [...document.querySelectorAll('[role="switch"]')].find(e => (e.closest("label") ?? e.parentElement).textContent.includes("고급 설정")); return [pad((sw.closest("label") ?? sw.parentElement).getBoundingClientRect(), 7), rows()]; },
        channel: () => [pad(card("적용 채널"), 0)],
      };
      const pct = r => [(r.left - box.left) / box.width, (r.top - box.top) / box.height, (r.right - r.left) / box.width, (r.bottom - r.top) / box.height].map(v => Math.round(v * 10000) / 100);
      return { clip: { x: box.x, y: box.y, width: box.width, height: box.height }, ...Object.fromEntries(ids.map(id => [id, find[id]().map(pct)])) };
    }, ids);
    await p.screenshot({ path: join(OUT, `dialog-${name}.png`), clip });
    for (const id of ids) spots[id] = { image: name, spots: rest[id] };
    spots.size = [Math.round(clip.width), Math.round(clip.height)];
    console.log("saved dialog", name, spots.size);
  };
  await open();
  await shoot("base", ["badge", "type"]);
  await p.getByPlaceholder("닉네임 검색 또는 ID 입력").click();
  await p.keyboard.type("단골");
  await p.waitForTimeout(900);
  await shoot("person", ["person"]);
  await open();
  await cat("닉네임", "키워드");
  await d.getByRole("combobox").filter({ hasText: "키워드" }).locator("xpath=following::input[not(@aria-hidden)][1]").fill("공지");
  await shoot("keyword", ["keyword"]);
  await d.getByPlaceholder("채널 이름").fill("노을");
  await p.waitForTimeout(900);
  await p.locator("li button").filter({ hasText: "노을빛방송" }).click({ timeout: 5000 });
  await shoot("channel", ["channel"]);
  await open();
  await cat("닉네임", "채팅 종류");
  await p.waitForTimeout(300);
  await p.locator('[role="combobox"]').filter({ hasText: "후원" }).first().click({ timeout: 5000 });
  await shoot("kind", ["kind"]);
  await open();
  await p.getByRole("switch", { name: "고급 설정" }).click();
  await p.waitForTimeout(400);
  await d.getByText("채널 관리자", { exact: true }).first().click();
  await p.waitForTimeout(300);
  await p.getByRole("button", { name: "선택 추가" }).click();
  await p.getByRole("button", { name: "조건 추가" }).click();
  await p.waitForTimeout(300);
  await cat("닉네임", "키워드");
  await d.getByRole("combobox").filter({ hasText: "키워드" }).locator("xpath=following::input[not(@aria-hidden)][1]").fill("공지");
  await shoot("advanced", ["advanced"]);
  writeFileSync(join(OUT, "dialog.json"), JSON.stringify(spots, null, 1) + "\n");
}

// 수집 표시 색: 탭의 이름, 색상 변경 창
async function tabColor(p, page) {
  await p.setViewportSize({ width: 720, height: 800 });
  await p.evaluate(() => chrome.storage.local.set({ collectTabs: [{ id: "default", name: "" }, { id: "crew", name: "합방 멤버" }, { id: "donation", name: "후원" }] }));
  await page("filter");
  await p.getByText("합방 멤버", { exact: true }).first().click();
  await p.getByRole("button", { name: "탭 메뉴" }).click();
  await p.getByRole("menuitem", { name: "이름, 색상 변경" }).click();
  await p.waitForTimeout(500);
  const dlg = p.getByRole("dialog");
  await dlg.locator("button[aria-label^='#']").nth(3).click();
  await p.mouse.move(0, 0);
  await p.waitForTimeout(400);
  const b = await dlg.boundingBox();
  console.log("창", b);
  await p.screenshot({ path: join(OUT, "tab-color.png"), clip: b });
  console.log("saved tab-color");
}

// 채팅 스타일: 서로 다른 모양 셋과 HTML 편집 화면
async function looks(p, page) {
  await page("template");
  await p.getByRole("button", { name: "채팅 스타일 사용" }).click();
  // 고른 부분의 노란 테두리는 설명서 그림에 넣지 않는다
  await p.addStyleTag({ content: ".tbc-styled, .tbc-styled * { outline: none !important }" });
  await p.waitForTimeout(800);
  const preview = () => p.evaluate(() => {
    const b = document.querySelector(".tbc-styled").getBoundingClientRect();
    // 미리보기는 칸 안에서 스크롤된다. 보이는 데까지만 담는다
    const box = document.querySelector(".tbc-styled").parentElement.parentElement.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: Math.min(b.height, box.bottom - b.y) };
  });
  for (const [name, preset, theme] of [["look-bubble", "말풍선", "어두운 테마"], ["look-big", "큰 글자", "밝은 테마"], ["look-overlay", "방송 화면용", "어두운 테마"]]) {
    await p.getByRole("combobox", { name: "스타일 선택" }).click();
    await p.getByRole("option", { name: preset, exact: true }).click();
    await p.getByText(theme, { exact: true }).click();
    await p.mouse.move(0, 0);
    await p.waitForTimeout(600);
    await p.screenshot({ path: join(OUT, `${name}.png`), clip: await preview() });
    console.log("saved", name);
  }
  await p.getByText("HTML 편집", { exact: true }).click();
  await p.waitForTimeout(1000);
  await p.screenshot({ path: join(OUT, "look-html.png") });
  console.log("saved look-html");
}

if (args.includes("--live")) { await live(); process.exit(0); }

const { ctx, p, host } = await launch();
const page = path => p.goto(`chrome-extension://${host}/setting.html?initialPath=${path}`).then(() => p.waitForTimeout(1500));
if (args.includes("--lists")) { try { await lists(p, page); } finally { await ctx.close(); } process.exit(0); }
if (args.includes("--advanced")) { try { await advanced(p, page); } finally { await ctx.close(); } process.exit(0); }
if (args.includes("--dialog")) { try { await dialog(p, page); } finally { await ctx.close(); } process.exit(0); }
if (args.includes("--tabcolor")) { try { await tabColor(p, page); } finally { await ctx.close(); } process.exit(0); }
if (args.includes("--looks")) { try { await looks(p, page); } finally { await ctx.close(); } process.exit(0); }
if (args.includes("--tabs")) { try { await tabsMain(p, page); } finally { await ctx.close(); } process.exit(0); }
try {
  // 1. 보관함
  await page("archive");
  await p.getByText("채팅 8개").click();
  await p.waitForTimeout(1200);
  await shotRange(p, "archive", "채팅 8개", "오늘 방송 여기까지! 다들 고마워요", { pad: 16 });
  // 2. 채널 지정: 필터 목록 (좁으면 칩 이름이 잘려 넓게). 마우스가 줄 위에 있으면 그 줄이 강조된다
  await p.setViewportSize({ width: 1280, height: 1000 });
  await page("filter");
  await p.mouse.move(5, 5); await p.mouse.move(0, 0); await p.waitForTimeout(400);
  await shotRange(p, "channel", "모든 필터", null, { minWidth: 800, card: true, pad: 16, padY: 3 });
  // 2-1. 수집 창 탭: 필터 목록 위의 탭 줄 (탭 이름, 필터 수, 탭 추가). 좁은 화면에서 찍어 글자가 작지 않게
  await p.setViewportSize({ width: 860, height: 1000 });
  await p.waitForTimeout(400);
  {
    const r = await p.evaluate(() => {
      const add = [...document.querySelectorAll("button")].find(b => b.textContent.trim().endsWith("탭 추가"));
      let bar = add.parentElement; while (bar && !bar.textContent.includes("후원")) bar = bar.parentElement;
      const b = bar.getBoundingClientRect();
      let card = bar; while (card.parentElement && getComputedStyle(card).borderTopLeftRadius === "0px") card = card.parentElement;
      const y = card.getBoundingClientRect().y - 2; // 바로 위에 새 필터 추가 버튼이 있다
      return { x: b.x - 16, y, width: b.width + 32, height: b.bottom + 8 - y };
    });
    await p.screenshot({ path: join(OUT, "tabs.png"), clip: r });
    console.log("saved tabs");
  }
  await p.setViewportSize({ width: 1280, height: 1000 });
  await p.waitForTimeout(400);
  // 2-2. 수집 표시 색: 첫 필터의 색 칸을 눌러 고르는 창을 연다
  await p.getByRole("button", { name: "수집 표시 색상" }).first().click();
  await p.waitForTimeout(500);
  {
    const r = await p.evaluate(() => {
      const panel = document.querySelector('[role="dialog"][aria-label="수집 표시 색"]').getBoundingClientRect();
      let row = document.querySelector('button[aria-label="수집 표시 색"]');
      while (row.parentElement && row.getBoundingClientRect().width < 700) row = row.parentElement;
      const a = row.getBoundingClientRect(), pad = 16;
      const x = Math.min(a.x, panel.x) - pad, y = Math.min(a.y, panel.y) - pad;
      return { x, y, width: Math.max(a.right, panel.right) + pad - x, height: Math.max(a.bottom, panel.bottom) + pad - y };
    });
    await p.screenshot({ path: join(OUT, "marker.png"), clip: r });
    console.log("saved marker");
  }
  await p.keyboard.press("Escape");
  // 2-3. 필터 백업: 새 필터 추가 옆 더 보기 메뉴
  await page("filter");
  await p.mouse.move(0, 0);
  await p.getByRole("button", { name: "더 보기" }).click();
  await p.waitForTimeout(400);
  {
    const r = await p.evaluate(() => {
      const menu = document.querySelector('[role="menu"]').getBoundingClientRect();
      const add = [...document.querySelectorAll("button")].find(b => b.textContent.trim().endsWith("새 필터 추가")).getBoundingClientRect();
      const pad = 16, x = Math.min(menu.x, add.x) - pad, y = add.y - pad;
      return { x, y, width: Math.max(menu.right, add.right) + pad - x, height: menu.bottom + 4 - y };
    });
    await p.screenshot({ path: join(OUT, "export.png"), clip: r });
    console.log("saved export");
  }
  await p.keyboard.press("Escape");
  // 3. 사람으로 고르기: 새 필터 추가에서 닉네임 검색
  await p.setViewportSize({ width: 1040, height: 1000 });
  await page("filter");
  await p.getByRole("button", { name: "새 필터 추가" }).click();
  await p.waitForTimeout(800);
  await p.getByPlaceholder("닉네임 검색 또는 ID 입력").click();
  await p.keyboard.type("단골");
  await p.waitForTimeout(1200);
  await shotRange(p, "person", "카테고리", null, { minWidth: 400, card: true, pad: 16, padY: 4 });
  // 3-1. 배지 필터: 새 필터 추가의 배지 선택 칸
  await page("filter");
  await p.getByRole("button", { name: "새 필터 추가" }).click();
  await p.waitForTimeout(2000);
  await p.mouse.move(0, 0);
  await shotRange(p, "badge", "배지 선택", "무한한 잠재력의 3등", { minWidth: 300, toWidth: 130, pad: 16, padY: 4 });
  // 3-2. 채팅 종류: 카테고리를 채팅 종류로 바꾸고 종류 목록을 연다
  await p.locator('[role="combobox"]').filter({ hasText: "닉네임" }).first().click();
  await p.getByRole("option", { name: "채팅 종류" }).click();
  await p.waitForTimeout(400);
  await p.locator('[role="combobox"]').filter({ hasText: "후원" }).first().click();
  await p.waitForTimeout(400);
  {
    const r = await p.evaluate(() => {
      const t = [...document.querySelectorAll("*")].find(e => e.children.length === 0 && e.textContent.trim() === "카테고리");
      let card = t; while (card.parentElement && getComputedStyle(card).borderTopLeftRadius === "0px") card = card.parentElement;
      const c = card.getBoundingClientRect(), l = document.querySelector('[role="listbox"]').getBoundingClientRect(), pad = 16;
      const x = c.x - pad, y = c.y - 4;
      return { x, y, width: c.width + pad * 2, height: Math.max(c.bottom, l.bottom) + 4 - y };
    });
    await p.screenshot({ path: join(OUT, "kind.png"), clip: r });
    console.log("saved kind");
  }
  await p.keyboard.press("Escape");
  // 3-3. 고급 설정
  await advanced(p, page);
  // 4. 채팅 스타일: 템플릿을 켜고 스타일 코드로 예시 셋. 메시지 강조, 닉네임 강조(같은 배경과 테두리를 본문과 닉네임에), 닉네임은 파란 상자, 본문은 빨간 상자
  await page("template");
  await p.getByRole("button", { name: "채팅 스타일 사용" }).click();
  // 고른 부분의 노란 테두리는 설명서 그림에 넣지 않는다
  await p.addStyleTag({ content: ".tbc-styled, .tbc-styled * { outline: none !important }" });
  await p.waitForTimeout(1200);
  for (const [name, code] of [["look-text", "TBC2:RAgoAxf5nFHJMATv-A"], ["look-nick", "TBC2:RBAoAxf5nFHJMATv-A"], ["look-color", "TBC2:RBAoAxf5nFHJMATv-gv-WlpnFHJN_pqaA"]]) {
    await p.getByRole("button", { name: "공유" }).click();
    await p.getByRole("textbox", { name: "스타일 코드 적용" }).fill(code);
    await p.getByRole("button", { name: "적용", exact: true }).click();
    await p.mouse.move(0, 0); // 미리보기에 마우스가 올라가 있으면 그 부분에 점선 테두리가 생긴다
    await p.waitForTimeout(1500);
    const r = await p.evaluate(() => {
      const find = text => {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let t = w.nextNode(); t; t = w.nextNode()) if (t.textContent.trim() === text && t.parentElement.getClientRects().length) return t.parentElement;
      };
      // 미리보기의 어두운 채팅 창
      let e = find("다들 와줘서 고마워요");
      while (e.parentElement && (getComputedStyle(e).backgroundColor === "rgba(0, 0, 0, 0)" || e.getBoundingClientRect().width < 250)) e = e.parentElement;
      const box = e.getBoundingClientRect(), last = find("공지 확인해주세요").getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: last.bottom - box.y + 6 };
    });
    await p.screenshot({ path: join(OUT, `${name}.png`), clip: r });
    console.log("saved", name);
  }
  // 5. 제외와 꺼짐, 필터 시험, 내보내기: 제외, 꺼짐 필터를 더한 목록
  await p.setViewportSize({ width: 1280, height: 1000 });
  await p.evaluate(async F => { await chrome.storage.local.set({ filter: F }); }, [
    FILTERS[0], FILTERS[2], FILTERS[4], FILTERS[5],
    f([{ category: "name", id: id(), type: "include", value: "도배봇" }], { filterType: "exclude" }),
    f([badge("image/icon_partner_mark.png", "역할: 파트너 마크")], { filterType: "sleep" }),
  ]);
  await page("filter");
  await p.mouse.move(0, 0);
  await shotRange(p, "exclude", "필터 4개", null, { minWidth: 800, card: true, pad: 16, padY: 3 });
  await p.getByRole("button", { name: "필터 시험" }).click();
  await p.waitForTimeout(600);
  await p.getByPlaceholder("닉네임").first().fill("도배봇");
  await p.getByPlaceholder("채팅").first().fill("구독하고 가세요");
  await p.waitForTimeout(800);
  await shot(p, "test", p.locator('section[aria-label="필터 시험"]'), { pad: 0 });
  // 6. 팝업: 이 채널에서 사용, 채팅 캡처 시작
  await p.setViewportSize({ width: 320, height: 600 });
  await p.goto(`chrome-extension://${host}/popup.html`);
  await p.waitForTimeout(1500);
  await p.addStyleTag({ content: "body { padding-top: 12px }" }); // 맨 위 카드가 창 끝에 붙어 있다
  await shotRange(p, "popup", "노을빛방송", "비율 초기화", { minWidth: 260, pad: 12 });
  // 6-1. 팝업의 수집 창 탭 줄을 연 모습
  await p.getByRole("button", { name: /수집 창 탭/ }).click();
  await p.waitForTimeout(400);
  await shotRange(p, "popup-tabs", "노을빛방송", "비율 초기화", { minWidth: 260, pad: 12 });
  // 7. 일반 설정: 플랫폼별 사용
  await p.setViewportSize({ width: 1040, height: 1000 });
  await page("general");
  await shotRange(p, "platform", "치지직에서 사용", null, { minWidth: 500, card: true, pad: 16, padY: 4 });
} catch (e) {
  await p.screenshot({ path: join(OUT, "debug-fail.png"), fullPage: true });
  throw e;
} finally {
  await ctx.close();
}
