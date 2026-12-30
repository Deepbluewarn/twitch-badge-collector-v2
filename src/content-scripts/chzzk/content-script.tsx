import { BaseContainer } from "../base/container";
import { FloatingContainer } from "../base/floatingContainer";
import { Handle } from "../base/handler";
import { addHistoryStateListener } from "../base/historyStateListener";
import { Observer } from "../base/observer";
import { Logger } from "@/utils/logger";
import { ChzzkAdapter } from "@/platform/chzzk";
import {
    getPlatformConfig, manifestReady, getManifest,
    SELECTORS_MESSAGE_TYPE, SELECTORS_REQUEST_TYPE,
} from "@/platform/host-selectors";
import { applyChatSide, trackSidebarSwap } from "./chat-side";
import { ensureRolloutBucket } from "./socket-mode";
import { addStorageUpdateListener } from "@/utils/utils-browser";
import { beginHandoff, endHandoff } from "../base/handoff";
import { salvageWhile } from "../base/salvage";
import { clearHostMarks, setupChannelOff } from "../base/channel-off";
import { isChannelOffNow } from "../base/channel-off-flag";
import { onTeardown, startInstance } from "../base/lifecycle";
import { createArchiveRecorder } from "@/archive/archive-recorder";
import { myChatStore } from "@/archive/chat-archive";
import { startChzzkArchiveFeed } from "@/archive/chzzk-archive-feed";
import { setupProfileActions } from "./profile-actions";
import { keepCollectClearOfFixedOverlay } from "./fixed-overlay";
import { setupScramble } from "./scramble";
import { setupSlimChat } from "../base/slim-chat";
import { chzzkSlimChat } from "./slim-chat";
import { watchVodChannel } from "../base/filter-channel";

async function bootstrap() {
    // 업데이트 전 버전의 스크립트를 물러나게 하고 남은 창을 치운 뒤, 연결이 끊기는지 지켜본다.
    startInstance('chzzk', new ChzzkAdapter().getCurrentChannelId());
    // 소켓 모드 비율 배포 판정(isSocketRenderEnabled)은 동기라, 설치별 숫자를 먼저 읽어 둔다.
    await Promise.all([manifestReady, ensureRolloutBucket()]);

    // MAIN world(inject)는 browser API 가 없어 storage 를 못 읽는다 — 여기서 건네준다.
    // 듣기 먼저, 보내기 나중: MAIN 이 우리보다 먼저 떠서 요청을 이미 쐈다면 초기 push
    // 전에 그 요청을 받을 수 있어야 한다.
    const sendManifest = () =>
        window.postMessage({ type: SELECTORS_MESSAGE_TYPE, manifest: getManifest() }, '*');

    window.addEventListener('message', (e) => {
        if (e.source !== window) return;
        if (e.data?.type !== SELECTORS_REQUEST_TYPE) return;
        sendManifest();
    });

    sendManifest();

    // 영상 양옆 두 영역 맞교환. 채팅 쪽은 순수 CSS 스위치라 호스트 DOM이 아직 없어도
    // 미리 켜둘 수 있다 — 사이드바가 렌더되는 순간 이미 제자리다(깜빡임 없음).
    // 전역 내비 쪽은 폭 측정이 필요해 trackSidebarSwap이 따로 맡는다.
    applyChatSide((await browser.storage.local.get('chzzkChatSide')).chzzkChatSide);
    trackSidebarSwap();
    // 확장 CSS는 끊긴 뒤에도 남는다 — 스위치를 내려 치지직 기본 배치로.
    onTeardown(disconnected => { if (disconnected) applyChatSide(undefined); });
    // 설정 변경 즉시 반영 — CSS 스위치라 reload가 필요 없다.
    addStorageUpdateListener((key, newValue) => {
        if (key !== 'chzzkChatSide') return;
        applyChatSide(channelOff.isOff() ? undefined : newValue);
        trackSidebarSwap();
    });

    const adapter = new ChzzkAdapter();
    onTeardown(watchVodChannel());
    // 보관함(라이브)과 내 채팅 — 모아보기 창과 따로, 소켓 채팅을 바로 받아 기록한다. 꺼진 채널은 소켓 탭이 넘기지 않는다.
    // 채팅 소켓은 맨 위 창에만 있다.
    const liveChannel = () => {
        const id = adapter.getCurrentChannelId();
        return id && adapter.getPageMode() === 'live' ? { channelId: id, mode: 'live' as const } : null;
    };
    if (window === window.top) onTeardown(startChzzkArchiveFeed(
        createArchiveRecorder('chzzk', liveChannel),
        () => adapter.getCurrentChannelId(),
        createArchiveRecorder('chzzk', liveChannel, undefined, myChatStore),
    ));
    // 이 채널에서 끄기 — 끄면 창을 걷어 수집·보관까지 멈추고 화면 조정도 원래대로, 다시 켜면 창을 새로 만든다
    // (채팅 유지가 켜져 있으면 끄기 전 채팅을 다시 불러온다).
    const channelOff = setupChannelOff(adapter, async off => {
        applyChatSide(off ? undefined : (await browser.storage.local.get('chzzkChatSide')).chzzkChatSide);
        trackSidebarSwap();
        if (off) {
            for (const c of [liveContainer, vodContainer]) { c.destroy(); c.restoreHost(); }
            floatingLive.destroy();
            clearHostMarks();
            releaseFullscreen();
        } else {
            init();
        }
    });
    // 원래 채팅의 프로필 창에 "ID 복사"
    onTeardown(setupProfileActions());
    // 원래 채팅의 닉네임을 가명으로, 배지는 숨김
    onTeardown(setupScramble(() => adapter.getCurrentChannelId()));

    const SEL = getPlatformConfig('chzzk').selectors;
    // 미션, 예측 같은 치지직 고정 영역이 위에 놓인 수집 창을 덮지 않게 수집 창이 비킨다
    onTeardown(keepCollectClearOfFixedOverlay('chzzk', SEL.chatFixedOverlay, () => channelOff.isOff()));
    // 입력창, 승부예측과 미션 카드, 후원 순위 접기
    onTeardown(setupSlimChat(chzzkSlimChat(SEL)));

    const liveContainer = new BaseContainer(
        adapter,
        new Handle(adapter, '#tbc-chzzk-chat-list-container'),
        SEL.chatRoomLive,
    );

    const vodContainer = new BaseContainer(
        adapter,
        new Handle(adapter, '#tbc-chzzk-chat-list-container'),
        SEL.chatRoomVod,
        SEL.video,
        '#tbc-clone__chzzkui',
    );

    // readiness = chatRoomLive — chzzk가 chat 패널 렌더 완료 후에야 매칭.
    // 채널 이동 시 SPA 미완 DOM에 mount 시도 막아줌.
    const floatingLive = new FloatingContainer(adapter, 'aside#aside-chatting', SEL.chatRoomLive);

    // 라이브에 마지막으로 만든 창의 표시 방식. 바뀌면 새로고침 없이 옛 창을 걷고 새 방식으로 만든다.
    let lastDisplayMode: 'inline' | 'floating' | null = null;
    async function init() {
        if (await channelOff.evaluate()) return;
        const mode = adapter.getPageMode();
        const setting = await browser.storage.local.get('displayMode');
        const displayMode: 'inline' | 'floating' = setting.displayMode === 'floating' ? 'floating' : 'inline';
        console.log('init pageMode: ', mode, 'displayMode:', displayMode);

        if (mode === 'video') vodContainer.create();
        else if (mode === 'live') {
            if (lastDisplayMode !== null && lastDisplayMode !== displayMode) {
                lastDisplayMode = displayMode;
                // 전환 중에 오는 채팅은 handoff가 모은다. 옛 창이 방금 받은 채팅을 다 그릴 틈을 준 뒤 떠 둔다
                beginHandoff();
                await new Promise(r => setTimeout(r, 50));
                // 그사이 또 바꿨으면 나중 것이 맡는다
                if (lastDisplayMode !== displayMode) return;
                if (channelOff.isOff() || adapter.getPageMode() !== 'live') { endHandoff(); return; }
                // 보이던 채팅은 새 창이 이어받는다. 채팅 유지를 끈 사용자는 저장소에 남은 것이 없다
                salvageWhile('chzzk', adapter.getCurrentChannelId(), () => {
                    liveContainer.destroy();
                    liveContainer.restoreHost();
                    floatingLive.destroy();
                });
            }
            lastDisplayMode = displayMode;
            if (displayMode === 'floating') floatingLive.create();
            else liveContainer.create();
        }
    }

    addStorageUpdateListener(key => { if (key === 'displayMode') init(); });
    init();
    // SPA 채널 이동 시 init 재호출. floatingLive.create()는 readinessSelector
    // (chatRoomLive) 매칭까지 자체 대기 — 별도 timing 로직 불필요.
    // 추가로 tbc-channel-changed 발화 — React 트리는 remount 안 되므로 이 신호로
    // Local/useFilteredChatBuffer가 channelId 재조회 + persistenceKey 갱신.
    addHistoryStateListener('chzzk.naver.com', () => {
        init();
        // 전역 내비가 SPA 이동으로 갈아끼워졌을 수 있다. 좌측 배치가 꺼져 있거나
        // 잡고 있는 노드가 그대로면 no-op.
        trackSidebarSwap();
        window.dispatchEvent(new CustomEvent('tbc-channel-changed'));
    });
    // Chromium Navigation API — pushState 발화 즉시 감지. background webNavigation
    // round trip(수 ms~수 100 ms) 우회 → savedChats에 옛 채널 chat 스치는 창 축소.
    // Firefox엔 없음, addHistoryStateListener가 여전히 fallback.
    const nav = (window as unknown as { navigation?: EventTarget }).navigation;
    if (nav && typeof nav.addEventListener === 'function') {
        nav.addEventListener('navigatesuccess', () => {
            window.dispatchEvent(new CustomEvent('tbc-channel-changed'));
        });
    }
    const releaseFullscreen = setupFullscreenKeepAlive();

    if (SEL.pointButton) {
        const pointObserver = new Observer(SEL.pointButton, false);
        onTeardown(() => pointObserver.disconnect());
        pointObserver.observe(async (elem) => {
            if (!elem) return;
            if (channelOff.isOff()) return;
            const isPointAutoOn = (await browser.storage.local.get('pointBoxAuto')).pointBoxAuto;
            if (isPointAutoOn === 'off') return;
            (elem as HTMLButtonElement).click();
            Logger('observe pointButton callback: ', '포인트 박스를 클릭했어요!');
        });
    }
}

// chzzk fullscreen 진입 시 chzzk가 #aside-chatting에 is_folded 클래스 부여 → display:none
// → host React가 채팅 렌더 멈춤 → 우리 capture가 변화를 못 잡음.
//
// 단순히 display 강제하면 사용자가 chzzk의 채팅 버튼 토글했을 때 우리 !important inline이
// chzzk의 토글을 막아 chat panel이 안 열림 (사용자 보고된 버그).
//
// 해결: aside의 class를 MutationObserver로 watch.
//  - is_folded 클래스 있음 = chzzk가 의도적으로 hide → 우리가 offscreen으로 keep-alive
//  - is_folded 클래스 없음 = chzzk가 보이려 함 → 우리 override 제거, chzzk 정상 렌더
function setupFullscreenKeepAlive(): () => void {
    const ASIDE_ID = 'aside-chatting';
    // chzzk CSS-in-JS 패턴 변동 대응 — selector JSON에서 substring 읽음.
    // 구 패턴: `live_chatting_is_folded_xxx` (prefix). 신 패턴: `_is_folded_xxx_n`.
    // 둘 다 `includes`로 매칭되도록 substring 형태로 통일.
    const FOLDED_SUBSTRING = getPlatformConfig('chzzk').selectors.foldedClassSubstring
        ?? '_is_folded_';
    const HIDE_PROPS: Array<[string, string]> = [
        ['display', 'flex'],
        ['position', 'absolute'],
        ['left', '-99999px'],
        ['top', '0'],
        ['width', '320px'],
        ['height', '600px'],
        ['visibility', 'hidden'],
        ['pointer-events', 'none'],
        ['z-index', '-1'],
    ];

    let mo: MutationObserver | null = null;
    let overrideActive = false;

    function isFolded(aside: HTMLElement): boolean {
        return Array.from(aside.classList).some(c => c.includes(FOLDED_SUBSTRING));
    }

    function applyOverride(aside: HTMLElement) {
        if (overrideActive) return;
        HIDE_PROPS.forEach(([k, v]) => aside.style.setProperty(k, v, 'important'));
        overrideActive = true;
    }

    function removeOverride(aside: HTMLElement) {
        if (!overrideActive) return;
        HIDE_PROPS.forEach(([k]) => aside.style.removeProperty(k));
        overrideActive = false;
    }

    function sync() {
        const aside = document.getElementById(ASIDE_ID);
        if (!aside) return;
        // 꺼진 채널 — 치지직이 접은 채팅창을 그대로 둔다
        if (isFolded(aside) && !isChannelOffNow()) applyOverride(aside);
        else removeOverride(aside);
    }

    document.addEventListener('fullscreenchange', () => {
        const aside = document.getElementById(ASIDE_ID);
        if (!aside) return;
        if (document.fullscreenElement) {
            sync(); // 진입 시점 chzzk 의도 반영
            if (!mo) {
                mo = new MutationObserver(sync);
                mo.observe(aside, { attributes: true, attributeFilter: ['class'] });
            }
        } else {
            removeOverride(aside);
            mo?.disconnect();
            mo = null;
        }
    });

    // 채널을 끄면 덮어쓴 스타일을 바로 걷는다 — 다시 켜면 다음 sync()에서 다시 건다
    return () => {
        const aside = document.getElementById(ASIDE_ID);
        if (aside) removeOverride(aside);
    };
}

bootstrap();
