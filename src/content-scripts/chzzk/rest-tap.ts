import { BLOCK_LIST_URL, USER_STATUS_URL, VOD_CHATS_URL, VOD_INFO_URL, parseBlockListResponse, parseUserStatusResponse, parseVodChatResponse, parseVodInfoResponse } from "@/platform/chzzk-socket";
import { LIVE_STATUS_URL, rememberChatRoom } from "./chat-rooms";
import { isChannelOffNow } from '../base/channel-off-flag';
import { TBC_BLOCK_LIST_REQUEST, TBC_SOCKET_CHAT_ACTION, TbcSocketChatMessage } from "@/interfaces/chat-attributes";

/**
 * 치지직 REST 응답 수동 탭 (MAIN world). host가 받은 응답을 읽기만 한다 — 요청을 새로
 * 만들거나 응답을 바꾸지 않는다. 치지직은 axios(XHR)로 부르지만(2026-10 번들) fetch로
 * 바뀔 수 있어 둘 다 본다.
 *
 *  - 다시보기 채팅 `/service/v1/videos/{no}/chats` — ~45초 분량씩 미리 온다.
 *  - 다시보기 영상 정보 `/service/v3.1/videos/{no}` — 채널을 지정한 필터가 그 채널의 다시보기에도 맞게.
 *  - 방송 상태 `/channels/{id}/live-status` — 채팅 소켓이 어느 채널 것인지 알려고(chat-rooms.ts). 넘기지 않고 적어만 둔다.
 *  - 차단 목록 `privateUserBlocks/allUserIdHash` — 차단한 사용자의 채팅을 직접 그리지 않으려고.
 *  - 로그인 상태 `user/getUserStatus` — 내 채팅 기록에서 내 채팅을 알아보려고.
 */

type Post = (msg: TbcSocketChatMessage) => void;
/** 마지막으로 받은 차단 목록, 로그인 상태, 영상 정보 — 늦게 뜬 콘텐츠 스크립트가 달라고 하면 다시 보낸다 */
let lastBlockList: TbcSocketChatMessage | null = null;
let lastUserStatus: TbcSocketChatMessage | null = null;
let lastVodInfo: TbcSocketChatMessage | null = null;
// 꺼진 채널에서는 아무것도 넘기지 않는다
const defaultPost: Post = (msg) => {
    if (msg.kind === 'block-list') lastBlockList = msg;
    if (msg.kind === 'user-status') lastUserStatus = msg;
    if (msg.kind === 'vod-info') lastVodInfo = msg;
    if (!isChannelOffNow()) window.postMessage(msg, '*');
};

/** 모아보기나 보관함이 차단 목록을 달라고 하면(TBC_BLOCK_LIST_REQUEST) 마지막 목록과 로그인 상태, 영상 정보를 다시 보낸다. */
export function installChzzkBlockListReplay() {
    window.addEventListener('message', e => {
        if (e.source !== window || e.data?.action !== TBC_BLOCK_LIST_REQUEST || isChannelOffNow()) return;
        if (lastBlockList) window.postMessage(lastBlockList, '*');
        if (lastUserStatus) window.postMessage(lastUserStatus, '*');
        if (lastVodInfo) window.postMessage(lastVodInfo, '*');
    });
}
const TAPPED = Symbol.for('tbc.chzzkRestTap');

/** 엿볼 주소와, 응답 본문을 메시지로 바꾸는 방법. */
const ROUTES: { url: RegExp; toMessage: (body: unknown, url: string) => TbcSocketChatMessage | null }[] = [
    {
        url: VOD_CHATS_URL,
        toMessage: (body, url) => {
            const chats = parseVodChatResponse(body);
            // 요청 주소의 영상 번호를 적는다. 그려진 줄에는 어느 영상인지 없다
            return chats.length ? { action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-chats', videoNo: VOD_CHATS_URL.exec(url)?.[1], chats } : null;
        },
    },
    { url: LIVE_STATUS_URL, toMessage: (body, url) => { rememberChatRoom(url, body); return null; } },
    {
        url: VOD_INFO_URL,
        toMessage: body => {
            const info = parseVodInfoResponse(body);
            return info && { action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-info', ...info };
        },
    },
    {
        url: BLOCK_LIST_URL,
        toMessage: body => {
            const uids = parseBlockListResponse(body);
            return uids ? { action: TBC_SOCKET_CHAT_ACTION, kind: 'block-list', uids } : null;
        },
    },
    {
        url: USER_STATUS_URL,
        toMessage: body => {
            const uid = parseUserStatusResponse(body);
            return uid === undefined ? null : { action: TBC_SOCKET_CHAT_ACTION, kind: 'user-status', uid };
        },
    },
];

const routeOf = (url: string) => ROUTES.find(r => r.url.test(url));

function emit(route: (typeof ROUTES)[number], url: string, body: unknown, post: Post) {
    // 탭이 host 요청 처리에 영향을 주면 안 된다 — 어떤 예외도 밖으로 내보내지 않는다.
    try {
        const msg = route.toMessage(body, url);
        if (msg) post(msg);
    } catch { /* 모양이 다르면 무시 */ }
}

interface RestTapTarget {
    XMLHttpRequest?: typeof XMLHttpRequest;
    fetch?: typeof fetch;
}

/**
 * 이미 감쌌는지는 감싼 대상(XHR prototype, fetch 함수)에 표시한다 — 같은 클래스를 두 번 감싸
 * 응답 하나에 post가 여러 번 나가는 일이 없게.
 * @returns 이번 호출로 하나라도 새로 설치했으면 true.
 */
export function installChzzkRestTap(target: RestTapTarget = window, post: Post = defaultPost): boolean {
    let installed = false;

    const XHR = target.XMLHttpRequest;
    if (XHR && !(XHR.prototype as any)[TAPPED]) {
        (XHR.prototype as any)[TAPPED] = true;
        installed = true;
        const open = XHR.prototype.open;
        XHR.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
            try {
                const route = routeOf(String(url));
                if (route) {
                    this.addEventListener('load', () => {
                        try {
                            if (this.status < 200 || this.status >= 300) return;
                            const body = this.responseType === 'json' ? this.response
                                : (this.responseType === '' || this.responseType === 'text') ? JSON.parse(this.responseText) : null;
                            emit(route, String(url), body, post);
                        } catch { /* 해석 실패는 무시 */ }
                    });
                }
            } catch { /* never break host */ }
            return (open as any).call(this, method, url, ...rest);
        } as typeof XHR.prototype.open;
    }

    const origFetch = target.fetch;
    if (origFetch && !(origFetch as any)[TAPPED]) {
        installed = true;
        const tapped = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
            const p = origFetch.call(this, input, init);
            try {
                const u = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
                const route = routeOf(u);
                if (route) {
                    p.then(res => res.ok ? res.clone().json() : null).then(body => body && emit(route, u, body, post)).catch(() => { /* 무시 */ });
                }
            } catch { /* never break host */ }
            return p;
        } as typeof fetch;
        (tapped as any)[TAPPED] = true;
        target.fetch = tapped;
    }
    return installed;
}
