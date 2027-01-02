import { getReactFiber, getReactProps } from "@/utils/react";
import { isChannelOffNow } from "../base/channel-off-flag";
import { Observer } from "../base/observer";
import { createRowPasser, type RowReading } from "../base/pass-row";
import { CHAT_ATTR, type TbcChatPassedMessage } from "@/interfaces/chat-attributes";
import { broadcastIdOf, getPlatformConfig, getAtPath, manifestReady, onManifestChange } from "@/platform/host-selectors";
import { chzzkKindInfo, subscriberFromProps } from "@/platform/chzzk-socket";
import { setKindAttrs } from "@/platform/kind-detail";

// 종류를 읽는 props 경로. OTA manifest에 없으면(옛 manifest) 이 값을 쓴다
const KIND_PATHS = {
    messageType: "children.props.chatMessage.type",
    messageContent: "children.props.chatMessage.originalContent",
    messageEmojis: "children.props.chatMessage.extras.emojis",
    messagePayAmount: "children.props.chatMessage.extras.payAmount",
    messageProfile: "children.props.chatMessage.profile",
};
const STATUS_PATH = "children.props.chatMessage.status";

const STREAMING_CHANNEL_PATH = "children.props.chatMessage.extras.streamingChannelId";

/**
 * 채팅의 지금 상태. 나중에 가려지면 줄에 붙은 props는 NORMAL로 남고 새 값은 fiber에만 있다(2027-01-02 실제 페이지). 어느 쪽이
 * 새것인지는 알 수 없지만, 가림이 풀리면 줄이 새로 그려지므로 가려졌다는 값이 하나라도 있으면 그것이 새것이다. 읽지 못하면 undefined
 */
function statusOf(node: Node, keyPath: string, key: string): string | undefined {
    const fiber = getReactFiber(node);
    const seen = [getReactProps(node), fiber?.memoizedProps, fiber?.alternate?.memoizedProps]
        .filter(p => getAtPath<string>(p, keyPath) === key)
        .map(p => getAtPath<unknown>(p, STATUS_PATH))
        .filter((s): s is string => typeof s === 'string');
    return seen.find(s => s !== 'NORMAL') ?? seen[0];
}

/** 채팅 줄 하나를 읽는다 */
function read(el: Element): RowReading | null {
    const _props = getReactProps(el);
    const paths = getPlatformConfig('chzzk').reactPropsPaths!;
    // live와 vod의 차이는 messageTime 필드만 — isReplayChat 값으로 분기.
    const isReplayChat = getAtPath<boolean>(_props, paths.live!.isReplayChat);
    const propPaths = isReplayChat ? paths.vod! : paths.live!;

    const key = getAtPath<string>(_props, propPaths.messageKey);
    // 채팅 줄이 아니다(목록을 감싼 상자 등)
    if (!key) return null;
    const time = getAtPath<string | number>(_props, propPaths.messageTime);
    const badges = getAtPath<Array<{ imageSource: string }>>(_props, propPaths.messageBadges);
    const said = getAtPath<unknown>(_props, STREAMING_CHANNEL_PATH);
    const status = statusOf(el, propPaths.messageKey, key);

    // 채팅 종류: 소켓과 같은 원본(type, originalContent, extras.emojis). type은 모든 채팅에 있어
    // 못 읽으면 props 경로가 깨진 것이다 — 속성을 달지 않아 extract가 kind를 모름으로 둔다.
    let original: TbcChatPassedMessage['original'];
    let kind: ReturnType<typeof chzzkKindInfo> | undefined;
    const type = getAtPath<number>(_props, propPaths.messageType ?? KIND_PATHS.messageType);
    if (typeof type === 'number') {
        const content = getAtPath<string>(_props, propPaths.messageContent ?? KIND_PATHS.messageContent);
        const emojis = getAtPath<Record<string, string>>(_props, propPaths.messageEmojis ?? KIND_PATHS.messageEmojis);
        if (typeof content === 'string' && (status === 'NORMAL' || status === 'CBOTBLIND')) original = { message: content, emojis: emojis ?? {} };
        kind = chzzkKindInfo({
            type,
            message: typeof content === 'string' ? content : '',
            emojis: emojis ?? {},
            payAmount: getAtPath(_props, propPaths.messagePayAmount ?? KIND_PATHS.messagePayAmount),
            subscriber: subscriberFromProps(getAtPath(_props, propPaths.messageProfile ?? KIND_PATHS.messageProfile)),
        });
    }

    return {
        key,
        time: typeof time === 'number' ? time : parseInt(String(time ?? '0'), 10) || 0,
        // 다시보기의 채널은 영상 번호다. 줄에는 방송한 채널이 적혀 있어, 방금 그 방송을 떠나왔으면 앞 방송의 줄로 읽힌다
        said: !isReplayChat && typeof said === 'string' ? said : null,
        mark() {
            el.setAttribute(CHAT_ATTR.TIME, String(time ?? ''));
            el.setAttribute(CHAT_ATTR.BADGES, JSON.stringify(badges?.map((e) => e.imageSource) ?? []));
            if (isReplayChat) el.setAttribute(CHAT_ATTR.REPLAY_CHAT, String(isReplayChat));
            if (kind) setKindAttrs(el, kind);
        },
        extra: { ...(status ? { status } : {}), ...(original ? { original } : {}) },
    };
}

const rows = createRowPasser('chzzk', () => broadcastIdOf(location.pathname, getPlatformConfig('chzzk')), read);

const callback = (room: Element | null, mr?: MutationRecord[]) => {
    // 꺼진 채널. 원본 채팅에 아무것도 붙이지 않고 넘기지도 않는다
    if (isChannelOffNow()) return;
    // 채팅방을 찾은 때. 그 전에 그려진 줄은 변경으로 오지 않는다
    if (!mr) {
        if (room) rows.passExisting(room);
        return;
    }
    const changed = new Set<Element>();
    for (const { target, addedNodes } of mr) {
        // 채팅 목록에 텍스트, 주석 노드가 끼어 들어올 때가 있다. 요소만 본다
        addedNodes.forEach(node => { if (node instanceof Element) rows.pass(node); });
        const row = (target instanceof Element ? target : target.parentElement)?.closest(`[${CHAT_ATTR.KEY}]`);
        if (row) changed.add(row);
    }
    // 이미 넘긴 줄의 안쪽이 바뀌었다. 닉네임 창을 열 때도 바뀌므로, 바뀐 모양이 아니라 상태로 판단해 가려진 줄만 다시 넘긴다
    for (const row of changed) {
        const paths = getPlatformConfig('chzzk').reactPropsPaths!;
        const replay = getAtPath<boolean>(getReactProps(row), paths.live!.isReplayChat);
        const status = statusOf(row, (replay ? paths.vod! : paths.live!).messageKey, row.getAttribute(CHAT_ATTR.KEY)!);
        if (status && status !== 'NORMAL') rows.pass(row);
    }
};

let observers: Observer[] = [];

function init() {
    rows.moved();
    // 이전 감시를 끊고 붙는다 — 안 끊으면 SPA 이동/manifest 갱신마다 감시가 쌓여 채팅이 중복 전달된다.
    observers.forEach(o => o.disconnect());
    const sel = getPlatformConfig('chzzk').selectors;
    observers = [new Observer(sel.chatRoomLive, false, true), new Observer(sel.chatRoomVod, false, true)];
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
