/**
 * Inject 스크립트가 host page 채팅 DOM 노드에 박는 data-* 속성들의 정식 이름.
 *
 * 두 쪽이 같이 읽고 써야 동작:
 *   - 쓰는 쪽: src/content-scripts/{twitch,chzzk}/inject.ts, base/pass-row.ts
 *   - 읽는 쪽: src/platform/{twitch,chzzk}.ts (Adapter.extract / prepareChatClone),
 *             src/collect/collector.ts (key, time)
 *
 * 두 쪽 모두 이 상수를 참조하면 컴파일 타임에 sync가 보장됨 — attribute 이름을
 * 바꾸면 양쪽이 함께 깨지므로 silent fail이 사라짐.
 */
export const CHAT_ATTR = {
    /** 중복 제거용 안정 키 (Twitch: message.id, Chzzk: chatMessage.key) */
    KEY: 'data-tbc-chat-key',
    /** 채팅 발생 시각 (ms epoch 또는 replay 상대 시간) */
    TIME: 'data-tbc-chat-time',
    /** JSON.stringified 배지 식별자 배열 */
    BADGES: 'data-tbc-chat-badges',
    /** Twitch 전용: 채널 login (구독 배지 채널 스코프용) */
    CHANNEL: 'data-tbc-chat-channel',
    /** Twitch 전용: 채널 id (구독 배지 채널 스코프용 — VOD 케이스) */
    CHANNEL_ID: 'data-tbc-chat-channel-id',
    /** 이 채팅을 받은 채널(getCurrentChannelId와 같은 값, chat-channel.ts). 수집 창은 지금 보는 채널의 것만 보인다 */
    FROM: 'data-tbc-chat-from',
    /** Chzzk 전용: 다시보기 채팅 여부 (truthy 문자열) */
    REPLAY_CHAT: 'data-tbc-chat-replay-chat',
    /** JSON.stringified 채팅 종류 배열(ChatKind). 없으면 종류를 못 읽은 것 */
    KINDS: 'data-tbc-chat-kinds',
    /** JSON.stringified 종류에 딸린 수와 알 수 없는 종류(KindDetail). 둘 다 없으면 달지 않는다 */
    KIND_DETAIL: 'data-tbc-chat-kind-detail',
    /** 수집 창에 그린 채팅의 걸린 탭(JSON 배열). 업데이트 때 새 창으로 넘기는 데(salvage.ts) 쓴다 */
    TABS: 'data-tbc-chat-tabs',
    /** 다른 탭 채팅이라 숨겨 그린 것(Local.css). 업데이트 때 넘기면서 뗀다 */
    TAB_HIDDEN: 'data-tbc-chat-tab-hidden',
    /** 치지직 수집 창에서 채팅을 오래된 것부터 담은 상자. 없으면 최신 것부터 담던 옛 버전의 창이다(salvage.ts) */
    OLDEST_FIRST: 'data-tbc-oldest-first',
} as const;

/**
 * 필터에 걸린 채팅의 원본 줄에 붙이는 표시(색 띠). 수집기가 붙인다.
 *
 * 외부 확장이 참조하는 이름이라 바꾸지 않는다(chat-attributes.test.ts가 확인).
 * 이 클래스가 붙은 줄에 자기 표시를 겹쳐 그리지 않는 확장이 있다.
 */
export const PROCESSED_CHAT_CLASS = 'tbcv2-highlight';

/**
 * 수집 창에서 복제한 채팅을 담는 목록의 id.
 *
 * 외부 확장이 참조하는 이름이라 바꾸지 않는다(chat-attributes.test.ts가 확인).
 * `#tbc-clone__chzzkui` 안의 줄을 복사본으로 보고 건너뛰는 확장이 있다.
 */
export const cloneListId = (type: string) => `tbc-clone__${type}ui`;

/**
 * inject.ts(MAIN world)가 host DOM mutation을 처리한 뒤 ISOLATED로 송신하는 메시지.
 * 같은 host mutation에 대해 MAIN과 ISOLATED MO가 독립적으로 콜백되어 race 가능 →
 * inject.ts에서 CHAT_ATTR.KEY 세팅 + prevKey 계산까지 모두 마친 후 발행. ISOLATED는
 * MO 대신 이 메시지를 듣고 DOM에서 element를 querySelector로 찾아 처리.
 */
export const TBC_CHAT_PASSED_ACTION = 'tbc-chat-passed';

export interface TbcChatPassedMessage {
    action: typeof TBC_CHAT_PASSED_ACTION;
    /** CHAT_ATTR.KEY 값 (chzzk: chatMessage.key, twitch: message.id) */
    key: string;
    /** ms epoch 또는 replay 상대 시간. twitch는 0. */
    time: number;
    /** host DOM 직전 chat sibling의 key. 같은 inject.ts 동기 컨텍스트에서 추출되어 race 없음. */
    prevKey: string | null;
    /** CHAT_ATTR.FROM 값 */
    channel: string | null;
    /** chat element의 outerHTML. ISOLATED가 host DOM lookup 없이 직접 파싱.
     *  chzzk가 virtual window로 element를 unmount할 수 있어 key-by-querySelector 신뢰 불가. */
    html: string;
    /** 수집기가 뜰 때 이미 화면에 있던 채팅 */
    initial?: boolean;
    /** 치지직의 채팅 상태(NORMAL, CBOTBLIND, HIDDEN, BLIND). 읽지 못했으면 없다 */
    status?: string;
    /** 원문. 가려진 줄에는 안내 문구만 있다. 운영자가 가린 채팅이면 적지 않는다 */
    original?: { message: string; emojis: Record<string, string> };
}

/**
 * chzzk 소켓 탭(MAIN world, ws-tap.ts)이 ISOLATED로 보내는 메시지.
 * HTML을 거치지 않고 치지직 채팅 소켓 패킷을 정규화해서 그대로 넘긴다.
 *  - `connected`: 채팅 소켓이 CONNECTED(10100)를 받음 — 탭이 살아있다는 신호.
 *    ISOLATED는 이게 안 오면 HTML 파싱 경로로 fallback한다.
 *  - `chats`: 채팅 묶음. `recent`면 접속 직후 받은 과거 채팅(15101).
 *    `channelId`는 그 소켓의 채널(ws-tap.ts). 받는 때의 주소로 정하면 채널을 옮긴 뒤 앞 채널 채팅이 새 채널 것이 된다.
 *  - `blind`: 이미 올라온 채팅의 블라인드/해제(94008). `channelId`는 `chats`와 같다.
 *  - `vod-chats`: 다시보기 채팅 REST 응답(미리 받은 ~45초 분량). `videoNo`는 요청한 영상. 표시는 host가 재생에 맞춰 그릴 때.
 *  - `vod-info`: 다시보기 영상 정보 응답. 그 영상(`videoNo`)의 채널. 채널을 지정한 필터에 쓴다.
 *  - `block-list`: 로그인 시청자의 차단 목록(userIdHash). host는 이 사용자들의 채팅을 그리지 않는다.
 *  - `user-status`: 로그인 시청자 자신의 userIdHash(로그인하지 않았으면 null). 내 채팅 기록에 쓴다.
 */
export const TBC_SOCKET_CHAT_ACTION = 'tbc-socket-chat';
/**
 * 보관함(chzzk-archive-feed)과 수집기(src/collect/collector.ts)가 뜰 때 소켓 탭에 지난 메시지를 다시 달라고 한다. 콘텐츠 스크립트는 페이지보다
 * 늦게 떠서 접속 직후 최근 채팅을 놓칠 수 있고, 확장 업데이트 때는 옛 스크립트가 받고 못 보낸 채팅이 있다.
 * 다시 보낼 때는 action만 REPLAY로 바꾼다.
 */
export const TBC_SOCKET_REPLAY_REQUEST = 'tbc-socket-replay-request';
export const TBC_SOCKET_REPLAY_ACTION = 'tbc-socket-replay';
/** 화면에 이미 있는 채팅을 보내 달라는 요청(수집기 → inject). 답은 TBC_CHAT_PASSED_ACTION이고 initial이 붙는다 */
export const TBC_SCREEN_CHATS_REQUEST = 'tbc-screen-chats-request';
/**
 * 페이지의 상태를 다시 달라고 한다. 치지직은 차단 목록을 페이지를 열 때 한 번만 받아 오는데, 콘텐츠 스크립트는
 * 대개 그 뒤에 떠서 놓친다. REST 탭이 마지막 목록을 기억했다가 보통 메시지(TBC_SOCKET_CHAT_ACTION)로 다시 보낸다.
 * 로그인 상태(user-status)와 다시보기 영상 정보(vod-info, 트위치 포함)도 같은 때 한 번만 받아 와서 함께 다시 보낸다.
 * 값은 바꾸지 않는다. 확장을 업데이트한 페이지에는 이 값을 듣는 옛 버전의 탭이 새로고침 전까지 남는다.
 */
export const TBC_PAGE_STATE_REQUEST = 'tbc-block-list-request';

export type TbcSocketChatMessage =
    | { action: typeof TBC_SOCKET_CHAT_ACTION; kind: 'connected'; cid: string; channelId?: string }
    | { action: typeof TBC_SOCKET_CHAT_ACTION; kind: 'chats'; recent: boolean; channelId?: string; /** 이 페이지에서 실시간 채팅이 온 순서. 첫 채팅의 번호이고 나머지는 이어진다. 적지 않던 버전(2.37.1까지)의 탭과 최근 채팅 묶음에는 없다 */ arrival?: number; chats: import('@/platform/chzzk-socket').ChzzkSocketChat[] }
    | { action: typeof TBC_SOCKET_CHAT_ACTION; kind: 'blind'; channelId?: string; event: import('@/platform/chzzk-socket').ChzzkBlindEvent }
    | { action: typeof TBC_SOCKET_CHAT_ACTION; kind: 'vod-chats'; videoNo?: string; chats: import('@/platform/chzzk-socket').ChzzkSocketChat[] }
    | { action: typeof TBC_SOCKET_CHAT_ACTION; kind: 'vod-info'; videoNo: string; channelId: string }
    | { action: typeof TBC_SOCKET_CHAT_ACTION; kind: 'block-list'; uids: string[] }
    | { action: typeof TBC_SOCKET_CHAT_ACTION; kind: 'user-status'; uid: string | null };
