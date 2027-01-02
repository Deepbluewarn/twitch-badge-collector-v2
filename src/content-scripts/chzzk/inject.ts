import { getReactProps } from "@/utils/react";
import { isChannelOffNow } from "../base/channel-off-flag";
import { selectElement } from "@/utils/utils-common";
import { Observer } from "../base/observer";
import { CHAT_ATTR, TBC_CHAT_PASSED_ACTION, TBC_SCREEN_CHATS_REQUEST, TbcChatPassedMessage } from "@/interfaces/chat-attributes";
import { broadcastIdOf, getPlatformConfig, getAtPath, manifestReady, onManifestChange } from "@/platform/host-selectors";
import { chzzkKindInfo, subscriberFromProps } from "@/platform/chzzk-socket";
import { setKindAttrs } from "@/platform/kind-detail";
import { createChatChannel } from "@/platform/chat-channel";

// 종류를 읽는 props 경로. OTA manifest에 없으면(옛 manifest) 이 값을 쓴다
const KIND_PATHS = {
    messageType: "children.props.chatMessage.type",
    messageContent: "children.props.chatMessage.originalContent",
    messageEmojis: "children.props.chatMessage.extras.emojis",
    messagePayAmount: "children.props.chatMessage.extras.payAmount",
    messageProfile: "children.props.chatMessage.profile",
};
// 올 때부터 가려진 채팅만 CBOTBLIND다. 나중에 가려지면 NORMAL로 남아 운영자가 가린 것과 구분되지 않는다(2027-01-02 번들과 실제 줄)
const STATUS_PATH = "children.props.chatMessage.status";

const STREAMING_CHANNEL_PATH = "children.props.chatMessage.extras.streamingChannelId";
const channelOf = createChatChannel(() => broadcastIdOf(location.pathname, getPlatformConfig('chzzk')));

/** 채팅 줄 하나에 표시용 속성을 붙이고 콘텐츠 스크립트에 넘긴다. 채팅이 아니면 false */
function pass(node: Element, initial = false): boolean {
    const _props = getReactProps(node);
    const paths = getPlatformConfig('chzzk').reactPropsPaths!;
    // live와 vod의 차이는 messageTime 필드만 — isReplayChat 값으로 분기.
    const isReplayChat = getAtPath<boolean>(_props, paths.live!.isReplayChat);
    const propPaths = isReplayChat ? paths.vod! : paths.live!;

    const messageKey = getAtPath<string>(_props, propPaths.messageKey);
    const time = getAtPath<string | number>(_props, propPaths.messageTime);
    const badges = getAtPath<Array<{ imageSource: string }>>(_props, propPaths.messageBadges);

    // 채팅 줄이 아니다(목록을 감싼 상자 등)
    if (!messageKey) return false;
    const el = node as Element;
    const key = messageKey;
    // 이미 채널을 적어 둔 줄이면 그대로 쓴다. 방송을 옮긴 뒤에도 앞 방송의 줄이 화면에 남아 있을 수 있어, 다시 읽으면 새 방송의 채팅이 된다
    const written = el.getAttribute(CHAT_ATTR.KEY) === key ? el.getAttribute(CHAT_ATTR.FROM) : null;
    el.setAttribute(CHAT_ATTR.KEY, key);
    el.setAttribute(CHAT_ATTR.TIME, String(time ?? ''));
    const said = getAtPath<unknown>(_props, STREAMING_CHANNEL_PATH);
    const channel = written ?? channelOf(typeof said === 'string' ? said : null);
    if (channel) el.setAttribute(CHAT_ATTR.FROM, channel);
    el.setAttribute(CHAT_ATTR.BADGES, JSON.stringify(badges?.map((e) => e.imageSource) ?? []));
    if (isReplayChat) el.setAttribute(CHAT_ATTR.REPLAY_CHAT, String(isReplayChat));
    // 채팅 종류: 소켓과 같은 원본(type, originalContent, extras.emojis). type은 모든 채팅에 있어
    // 못 읽으면 props 경로가 깨진 것이다 — 속성을 달지 않아 extract가 kind를 모름으로 둔다.
    let cleanbot: TbcChatPassedMessage['cleanbot'];
    const type = getAtPath<number>(_props, propPaths.messageType ?? KIND_PATHS.messageType);
    if (typeof type === 'number') {
        const content = getAtPath<string>(_props, propPaths.messageContent ?? KIND_PATHS.messageContent);
        const emojis = getAtPath<Record<string, string>>(_props, propPaths.messageEmojis ?? KIND_PATHS.messageEmojis);
        if (content && typeof content === 'string' && getAtPath<string>(_props, STATUS_PATH) === 'CBOTBLIND') cleanbot = { message: content, emojis: emojis ?? {} };
        setKindAttrs(el, chzzkKindInfo({
            type,
            message: typeof content === 'string' ? content : '',
            emojis: emojis ?? {},
            payAmount: getAtPath(_props, propPaths.messagePayAmount ?? KIND_PATHS.messagePayAmount),
            subscriber: subscriberFromProps(getAtPath(_props, propPaths.messageProfile ?? KIND_PATHS.messageProfile)),
        }));
    }

    // 같은 MAIN 동기 컨텍스트에서 prevSibling key 추출 — forEach 순차 실행이므로
    // 이번 batch 중 자신 이전 chat들은 이미 KEY 세팅 완료. 이전 mutation에서 들어온
    // chat들도 KEY 보유. race 없음.
    let prev = el.previousElementSibling;
    while (prev && !prev.getAttribute(CHAT_ATTR.KEY)) {
        prev = prev.previousElementSibling;
    }
    const prevKey = prev?.getAttribute(CHAT_ATTR.KEY) ?? null;

    const msg: TbcChatPassedMessage = {
        action: TBC_CHAT_PASSED_ACTION,
        key,
        time: typeof time === 'number' ? time : parseInt(String(time ?? '0'), 10) || 0,
        prevKey,
        channel,
        html: (el as HTMLElement).outerHTML,
        ...(initial ? { initial } : {}),
        ...(cleanbot ? { cleanbot } : {}),
    };
    window.postMessage(msg, '*');
    return true;
}

/** 채팅방에 이미 있는 줄. 줄이 몇 겹 안에 있는지는 정해져 있지 않아 채팅이 나올 때까지 들어간다 */
function passExisting(parent: Element) {
    for (const el of parent.children) if (!pass(el, true)) passExisting(el);
}

const callback = (room: Element | null, mr?: MutationRecord[]) => {
    // 꺼진 채널. 원본 채팅에 아무것도 붙이지 않고 넘기지도 않는다
    if (isChannelOffNow()) return;
    // 채팅방을 찾은 때. 그 전에 그려진 줄은 변경으로 오지 않는다
    if (!mr) {
        if (room) passExisting(room);
        return;
    }
    for (const { addedNodes } of mr) {
        // 채팅 목록에 텍스트, 주석 노드가 끼어 들어올 때가 있다. 요소만 본다
        addedNodes.forEach(node => { if (node instanceof Element) pass(node); });
    }
};

// 콘텐츠 스크립트는 우리보다 늦게 떠서 앞서 넘긴 줄을 받지 못한다. 뜨면 화면에 있는 줄을 달라고 한다
window.addEventListener('message', e => {
    if (e.source !== window || e.data?.action !== TBC_SCREEN_CHATS_REQUEST || isChannelOffNow()) return;
    const sel = getPlatformConfig('chzzk').selectors;
    const room = selectElement(sel.chatRoomLive) ?? selectElement(sel.chatRoomVod);
    if (room) passExisting(room);
});

let observers: Observer[] = [];

function init() {
    channelOf();
    // 이전 감시를 끊고 붙는다 — 안 끊으면 SPA 이동/manifest 갱신마다 감시가 쌓여 채팅이 중복 전달된다.
    observers.forEach(o => o.disconnect());
    const sel = getPlatformConfig('chzzk').selectors;
    observers = [new Observer(sel.chatRoomLive, false), new Observer(sel.chatRoomVod, false)];
    observers.forEach(o => o.observe(callback));
}

async function bootstrap() {
    // manifestReady 는 MAIN 에서 즉시 resolve 한다 — manifest 를 기다리지 않는다.
    // (ISOLATED 는 document_idle 이라 기다려봐야 못 받는다. host-selectors 주석 참고.)
    // bundled 로 먼저 붙고, manifest 가 늦게 도착하면 새 selector 로 다시 붙는다.
    // 번들 selector 가 깨졌을 때 OTA 만으로 첫 로드부터 고쳐지는 건 이 재부착 덕분이다.
    await manifestReady;
    init();
    onManifestChange(() => init());
}

bootstrap();

window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    if (e.data?.type !== 'TBC_ON_HISTORY_STATE_UPDATED') return;
    init();
});
