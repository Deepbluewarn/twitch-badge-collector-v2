import { isChannelOffNow } from "../base/channel-off-flag";
import { getReactProps } from "@/utils/react";
import { Observer } from "../base/observer";
import { createRowPasser, type RowReading } from "../base/pass-row";
import { CHAT_ATTR } from "@/interfaces/chat-attributes";
import { getPlatformConfig, getAtPath, manifestReady, onManifestChange } from "@/platform/host-selectors";
import { twitchKindInfo, twitchVodKindInfo } from "@/platform/twitch-kinds";
import { setKindAttrs } from "@/platform/kind-detail";
import { twitchPageId } from "@/platform/twitch";
import { createVodInfo } from "./vod-info";

// 채팅 종류를 읽는 props 경로(라이브만). OTA manifest에 없으면 이 값을 쓴다. 다시보기는 배지로 구독자인지만 읽는다(twitchVodKindInfo)
const MESSAGE_PATH = "children.props.message";

const pageId = () => twitchPageId(location.pathname, getPlatformConfig('twitch'));
const tellVodInfo = createVodInfo();

let path = window.location.pathname.split('/')[1];

function isLive() {
    return path !== 'videos';
}

/** 채팅 줄 하나를 읽는다 */
function read(el: Element): RowReading | null {
    const _props = getReactProps(el);
    const paths = getPlatformConfig('twitch').reactPropsPaths!;
    const live = isLive();
    const propPaths = live ? paths.live! : paths.vod!;

    const key = getAtPath<string>(_props, propPaths.messageId);
    if (!key) return null;
    const login = live ? getAtPath<string>(_props, propPaths.channelLogin) : undefined;
    const channelId = live ? undefined : getAtPath<string>(_props, propPaths.channelId);
    const badges = getAtPath<Record<string, string>>(_props, propPaths.badges);
    // type은 모든 채팅에 있다. 못 읽으면 속성을 달지 않아 extract가 kind를 모름으로 둔다
    const message = live ? getAtPath<Record<string, unknown>>(_props, propPaths.message ?? MESSAGE_PATH) : undefined;
    const kind = !live ? twitchVodKindInfo(badges) : message && typeof message.type === 'number' ? twitchKindInfo(message) : null;

    return {
        key,
        time: 0, // twitch는 inject 단에서 time 안 박음 (persistence 미지원)
        said: login,
        mark() {
            if (badges) el.setAttribute(CHAT_ATTR.BADGES, JSON.stringify(Object.entries(badges).map(b => `${b[0]}/${b[1]}`)));
            if (login) el.setAttribute(CHAT_ATTR.CHANNEL, login);
            if (channelId) el.setAttribute(CHAT_ATTR.CHANNEL_ID, channelId);
            if (kind) setKindAttrs(el, kind);
        },
        // 채팅보다 먼저 알린다. 채널을 지정한 필터가 첫 채팅부터 적용된다
        before: live ? undefined : () => tellVodInfo(el, pageId()),
    };
}

const rows = createRowPasser('twitch', pageId, read);

const callback = (room: Element | null, mr?: MutationRecord[]) => {
    // 꺼진 채널. 원본 채팅에 아무것도 붙이지 않고 넘기지도 않는다
    if (isChannelOffNow()) return;
    // 채팅방을 찾은 때. 그 전에 그려진 줄은 변경으로 오지 않는다
    if (!mr) {
        if (room) rows.passExisting(room);
        return;
    }
    for (const { addedNodes } of mr) {
        // 채팅 목록에 텍스트, 주석 노드가 끼어 들어올 때가 있다. 요소만 본다
        addedNodes.forEach(node => { if (node instanceof Element) rows.pass(node); });
    }
};

let liveObserver: Observer | null = null;
let vodObserver: Observer | null = null;

function init() {
    rows.moved();
    path = window.location.pathname.split('/')[1];
    const sel = getPlatformConfig('twitch').selectors;

    // 매번 새 Observer 만듦 — manifest가 갱신됐을 수 있으므로 selector 다시 읽음.
    // 이전 감시는 끊는다 — 안 끊으면 SPA 이동/manifest 갱신마다 쌓여 채팅이 중복 전달된다.
    liveObserver?.disconnect();
    vodObserver?.disconnect();
    liveObserver = new Observer(sel.chatRoomLive, false);
    vodObserver = new Observer(sel.chatRoomVod, false);

    if (isLive()) liveObserver.observe(callback);
    else vodObserver.observe(callback);
}

async function bootstrap() {
    // manifestReady 는 MAIN 에서 즉시 resolve 한다 — manifest 를 기다리지 않는다.
    // (ISOLATED 는 document_idle 이라 기다려봐야 못 받는다. host-selectors 주석 참고.)
    // bundled 로 먼저 붙고, manifest 가 도착하면 reactPropsPaths 는 매 채팅 다시 읽으므로
    // 그 시점부터 자동으로 최신이 된다. chat room selector 는 새 manifest 가 오면 다시 붙는다.
    await manifestReady;
    init();
    onManifestChange(() => init());
}

bootstrap();

window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    const message = event.data;
    if (message?.action === 'tbc-historyUpdated') {
        init();
    }
});
