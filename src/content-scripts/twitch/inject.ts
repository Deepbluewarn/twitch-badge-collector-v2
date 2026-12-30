import { isChannelOffNow } from "../base/channel-off-flag";
import { getReactProps } from "@/utils/react";
import { Observer } from "../base/observer";
import { CHAT_ATTR, TBC_CHAT_PASSED_ACTION, TbcChatPassedMessage } from "@/interfaces/chat-attributes";
import { extractChannelId, getPlatformConfig, getAtPath, manifestReady, onManifestChange } from "@/platform/host-selectors";
import { twitchKindInfo, twitchVodKindInfo } from "@/platform/twitch-kinds";
import { setKindAttrs } from "@/platform/kind-detail";
import { createChatChannel } from "@/platform/chat-channel";
import { twitchChannelOf } from "@/platform/twitch";

// 채팅 종류를 읽는 props 경로(라이브만). OTA manifest에 없으면 이 값을 쓴다. 다시보기는 배지로 구독자인지만 읽는다(twitchVodKindInfo)
const MESSAGE_PATH = "children.props.message";

const channelOf = createChatChannel(() => twitchChannelOf(location.pathname) ?? extractChannelId(location.pathname, getPlatformConfig('twitch')));

let path = window.location.pathname.split('/')[1];

function isLive() {
    return path !== 'videos';
}

const callback = (_elem: Element | null, mr?: MutationRecord[]) => {
    // 꺼진 채널 — 원본 채팅에 아무것도 붙이지 않고 넘기지도 않는다
    if (!mr || isChannelOffNow()) return;

    const records = Array.from(mr);

    records.forEach(mr => {
        const addedNodes = mr.addedNodes;
        if (!addedNodes) return;

        addedNodes.forEach((node) => {
            // 채팅 목록에 텍스트·주석 노드가 끼어 들어올 때가 있다 — 요소만
            if (!(node instanceof Element)) return;
            const _props = getReactProps(node);
            const paths = getPlatformConfig('twitch').reactPropsPaths!;
            const propPaths = isLive() ? paths.live! : paths.vod!;

            const message_id = getAtPath<string>(_props, propPaths.messageId);
            const message_channel = isLive()
                ? getAtPath<string>(_props, propPaths.channelLogin)
                : undefined;
            const message_channel_id = !isLive()
                ? getAtPath<string>(_props, propPaths.channelId)
                : undefined;
            const badges = getAtPath<Record<string, string>>(_props, propPaths.badges);

            const el = node as Element;

            if (badges) {
                let badges_str = Object.entries(badges).map(b => `${b[0]}/${b[1]}`);
                el.setAttribute(CHAT_ATTR.BADGES, JSON.stringify(badges_str));
            }
            if (message_id) el.setAttribute(CHAT_ATTR.KEY, message_id);
            if (message_channel) el.setAttribute(CHAT_ATTR.CHANNEL, message_channel);
            if (message_channel_id) el.setAttribute(CHAT_ATTR.CHANNEL_ID, message_channel_id);
            const channel = channelOf(message_channel);
            if (channel) el.setAttribute(CHAT_ATTR.FROM, channel);
            if (isLive()) {
                // type은 모든 채팅에 있다. 못 읽으면 속성을 달지 않아 extract가 kind를 모름으로 둔다
                const message = getAtPath<Record<string, unknown>>(_props, propPaths.message ?? MESSAGE_PATH);
                if (message && typeof message.type === 'number') setKindAttrs(el, twitchKindInfo(message));
            } else {
                const info = twitchVodKindInfo(badges);
                if (info) setKindAttrs(el, info);
            }

            // key 없으면 ISOLATED에서 querySelector로 못 찾으므로 skip.
            if (!message_id) return;

            // 같은 MAIN 동기 컨텍스트에서 prevSibling key 추출 — race 없음.
            let prev = el.previousElementSibling;
            while (prev && !prev.getAttribute(CHAT_ATTR.KEY)) {
                prev = prev.previousElementSibling;
            }
            const prevKey = prev?.getAttribute(CHAT_ATTR.KEY) ?? null;

            const msg: TbcChatPassedMessage = {
                action: TBC_CHAT_PASSED_ACTION,
                key: message_id,
                time: 0, // twitch는 inject 단에서 time 안 박음 (persistence 미지원)
                prevKey,
                channel,
                html: (el as HTMLElement).outerHTML,
            };
            window.postMessage(msg, '*');
        });
    });
};

let liveObserver: Observer | null = null;
let vodObserver: Observer | null = null;

function init() {
    channelOf();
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
