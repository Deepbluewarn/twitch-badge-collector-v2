import {
    TBC_PAGE_STATE_REQUEST, TBC_SOCKET_CHAT_ACTION, TBC_SOCKET_REPLAY_ACTION, TBC_SOCKET_REPLAY_REQUEST, type TbcSocketChatMessage,
} from '@/interfaces/chat-attributes';
import type { CompositeFilterElement } from '@/interfaces/filter';
import { CollectTab, DEFAULT_TABS, evaluateTabs } from '@/filter/tabs';
import { watchFilterState } from '@/filter/store';
import { applyBlindEvent, toChatInfo, type ChzzkSocketChat } from '@/platform/chzzk-socket';
import { kindOf } from '@/render/chzzk-chat-view';
import type { ArchiveEntry, ArchiveRecorder } from './archive-recorder';
import { usedEmojis } from './chat-archive';

/**
 * 치지직 라이브 보관함 입구 — 소켓 탭(ws-tap.ts)이 넘긴 채팅을 직접 받아 필터에 걸린 것만 기록한다.
 *
 * 수집기(src/collect/)와 수집 창을 거치지 않는다. 창이 안 붙거나 내려가도, 원본 대기·화면 경로·캡쳐와
 * 상관없이 쌓인다. 소켓 데이터만 받으므로 같은 채팅은 늘 같은 key(`uid_time`)다.
 * 소켓 탭은 소켓 렌더 모드 스위치와 무관하게 항상 걸려 있어 모드가 꺼진 사용자도 여기로 들어온다.
 *
 * 끊김: 치지직은 소켓이 끊기면 다시 붙고 최근 채팅(최대 50개)을 다시 준다. 그 묶음이 끊기기 전 마지막으로
 * 받은 채팅까지 닿으면 빠진 게 없고, 못 닿으면 그사이를 끊김 구간으로 남긴다. 시각은 둘 다 서버 시각이라
 * 탭이 얼었다 풀려도 어긋나지 않는다.
 *
 * 뜰 때 소켓 탭에 지난 메시지를 다시 달라고 한다(TBC_SOCKET_REPLAY_REQUEST) — 페이지보다 늦게 떠서 놓친
 * 접속 직후 최근 채팅, 확장 업데이트 때 옛 스크립트가 받고 못 보낸 채팅을 메운다. 이미 본 채팅은 건너뛴다.
 *
 * 내 채팅: mine을 주면 로그인한 시청자(user-status)가 쓴 채팅을 필터와 상관없이 따로 기록한다.
 * 로그인 상태가 오기 전에 받은 채팅은 조금 들고 있다가 상태가 오면 다시 본다.
 */

/** 필터를 다시 볼 필요 없는 값 */
export function archiveFieldsOf(chat: ChzzkSocketChat): Pick<ArchiveEntry, 'badges' | 'kind' | 'amount' | 'hidden'> {
    const kind = kindOf(chat.type);
    const amount = kind === 'donation' ? Number(chat.extras.payAmount) || undefined : undefined;
    return { badges: chat.badges, kind, amount, hidden: chat.status !== 'NORMAL' || undefined };
}

/** 같은 채팅을 두 번 판정하지 않으려고 기억해 둘 개수 */
const SEEN_LIMIT = 5000;
/** 필터 그룹에 색이 없을 때 모아보기와 같은 기본 표시 색 */
const DEFAULT_MARKER = '#FFC107';
/** 로그인 상태를 기다리며 들고 있을 채팅 수 — 접속 직후 최근 채팅(50개)을 덮는다 */
const PENDING_MINE_LIMIT = 200;

/** 다시 붙은 뒤 최근 채팅 묶음을 기다리는 시간(채팅 시각 기준). 넘으면 오지 않는 것으로 본다 */
const RECENT_WAIT_MS = 10_000;

/** 보관할 본문 — 필터는 이모티콘을 뺀 글자로 보지만, 보관은 토큰째. 이모티콘만 보낸 채팅도 비지 않게 */
function entryOf(chat: ChzzkSocketChat, nickname: string): ArchiveEntry {
    const normal = chat.status === 'NORMAL';
    const text = normal ? chat.message.trim() : '';
    return {
        key: chat.id, time: chat.time, nickname, text,
        ...(normal ? { emojis: usedEmojis(text, chat.emojis) } : {}),
        ...archiveFieldsOf(chat),
    };
}

export interface ChzzkArchiveFeed {
    handle(msg: TbcSocketChatMessage): void;
}

export function createChzzkArchiveFeed(
    recorder: Pick<ArchiveRecorder, 'record' | 'hide' | 'gap'>,
    getFilters: () => CompositeFilterElement[],
    getChannelId: () => string | null,
    mine?: Pick<ArchiveRecorder, 'record' | 'hide'>,
    getTabs: () => CollectTab[] = () => DEFAULT_TABS,
): ChzzkArchiveFeed {
    const seen = new Set<string>();
    /** 로그인한 시청자. undefined = 아직 모름, null = 로그인하지 않음 */
    let myUid: string | null | undefined;
    let pendingMine: { chat: ChzzkSocketChat; channelId?: string }[] = [];
    /** 지금 소켓의 채팅 채널 — 다른 채널로 옮겨 붙은 건 끊김이 아니다 */
    let cid = '';
    let channelOfCid: string | undefined;
    /** 지금 채널에서 받은 가장 늦은 채팅 시각 */
    let lastTime = 0;
    /** 다시 붙은 뒤 첫 묶음을 기다리는 중이면 끊기기 전 마지막 시각 */
    let gapFrom: number | null = null;
    /** 최근 채팅 묶음보다 먼저 온 라이브 채팅의 첫 시각. 최근 채팅이 그 앞을 메울 수 있어 바로 끊김으로 적지 않는다 */
    let gapUntil: number | null = null;
    /** 시청자가 차단한 사용자 — 치지직이 그리지 않는 채팅은 보관하지 않는다 */
    let blocked = new Set<string>();

    function closeGap(until: number | null, channelId?: string) {
        if (gapFrom !== null && until !== null && until > gapFrom) recorder.gap(gapFrom, until, channelId);
        gapFrom = gapUntil = null;
    }

    function chats(list: ChzzkSocketChat[], recent: boolean, socketChannel?: string) {
        if (list.length === 0) return;
        const times = list.map(c => c.time);
        if (gapFrom !== null) {
            gapUntil = Math.min(gapUntil ?? Infinity, ...times);
            if (recent || Math.max(...times) - gapUntil > RECENT_WAIT_MS) closeGap(gapUntil, socketChannel);
        }
        lastTime = Math.max(lastTime, ...times);

        const filters = getFilters();
        const tabs = getTabs();
        const channelId = socketChannel ?? getChannelId();
        for (const chat of list) {
            // 새로고침하거나 끊긴 사이에 가려진 채팅은 신호 없이 가려진 상태로 온다
            if (recent && chat.status !== 'NORMAL') hide(chat.id, socketChannel);
            if (seen.has(chat.id)) continue;
            seen.add(chat.id);
            if (blocked.has(chat.uid)) continue;
            if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value!);
            recordMine(chat, socketChannel);
            const info = toChatInfo(chat);
            const r = evaluateTabs(info, filters, tabs, channelId);
            if (!r.pass) continue;
            recorder.record({ ...entryOf(chat, info.nickName), marker: r.markerColor ?? DEFAULT_MARKER }, socketChannel);
        }
    }

    function hide(id: string, channelId?: string) {
        recorder.hide(id, channelId);
        if (myUid && id.startsWith(`${myUid}_`)) mine?.hide(id, channelId);
    }

    function recordMine(chat: ChzzkSocketChat, channelId?: string) {
        if (!mine || chat.anonymous) return;
        if (myUid === undefined) {
            pendingMine.push({ chat, channelId });
            if (pendingMine.length > PENDING_MINE_LIMIT) pendingMine.shift();
        } else if (myUid && chat.uid === myUid) {
            mine.record(entryOf(chat, chat.nickname), channelId);
        }
    }

    return {
        handle(msg) {
            if (msg.kind === 'connected') {
                // 최근 채팅을 받기 전에 또 끊겼으면 앞의 끊김부터 적는다
                closeGap(gapUntil, channelOfCid);
                if (msg.cid && msg.cid === cid && lastTime > 0) gapFrom = lastTime;
                else lastTime = 0;
                cid = msg.cid;
                channelOfCid = msg.channelId;
            } else if (msg.kind === 'chats') {
                chats(msg.chats, msg.recent, msg.channelId);
            } else if (msg.kind === 'block-list') {
                blocked = new Set(msg.uids);
            } else if (msg.kind === 'user-status') {
                myUid = msg.uid;
                const q = pendingMine;
                pendingMine = [];
                q.forEach(p => recordMine(p.chat, p.channelId));
            } else if (msg.kind === 'blind') {
                // 해제(CANCEL)는 무시한다 — 보관함은 한 번 가린 본문을 되살리지 않는다
                if (msg.event.blindType !== 'CANCEL') {
                    hide(msg.event.id, msg.channelId);
                    // 로그인 상태를 기다리는 채팅도 가린다
                    pendingMine = pendingMine.map(p => p.chat.id === msg.event.id ? { ...p, chat: applyBlindEvent(p.chat, msg.event) } : p);
                }
            }
        },
    };
}

/**
 * 이 버전 전부터 열려 있던 페이지의 소켓 탭은 채널을 적지 않는다(MAIN 스크립트는 새로고침 전까지 옛것이다).
 * 그런 메시지는 지금 채널 것으로 저장되므로, 마지막 채팅 채널(cid)과 다른 것을 뺀다.
 */
export function lastChannelOnly(msgs: TbcSocketChatMessage[]): TbcSocketChatMessage[] {
    const cidOf = (m: TbcSocketChatMessage) => m.kind === 'connected' ? m.cid : m.kind === 'chats' ? m.chats[0]?.chatChannelId : undefined;
    const last = msgs.map(cidOf).filter(Boolean).pop();
    return msgs.filter(m => {
        const c = cidOf(m);
        return !c || c === last || (m.kind === 'connected' || m.kind === 'chats') && !!m.channelId;
    });
}

/**
 * 콘텐츠 스크립트에서 띄운다. 필터는 저장소에서 읽고 바뀌면 따라간다 — 다 읽기 전에 온 메시지는 모아 뒀다가
 * 읽은 뒤 판정한다. 돌려준 함수로 멈춘다.
 *
 * 지난 메시지의 답도 끝까지 모은 뒤에 판정한다. 채널을 적지 않던 소켓 탭의 답에는 앞 방송의 채팅이 섞여 있고, 어느 것이
 * 지금 방송인지는 답의 끝까지 봐야 안다(lastChannelOnly). 답은 누가 요청하든 여기로 온다. 수집기도 뜰 때 요청한다.
 */
export function startChzzkArchiveFeed(
    recorder: ArchiveRecorder,
    getChannelId: () => string | null,
    mine?: ArchiveRecorder,
): () => void {
    let filters: CompositeFilterElement[] = [];
    let tabs = DEFAULT_TABS;
    let queue: TbcSocketChatMessage[] = [];
    let ready = false;
    /** 답을 다 받지 않은 요청 수 */
    let replays = 0;
    const release = () => {
        if (!ready || replays > 0) return;
        const q = queue;
        queue = [];
        lastChannelOnly(q).forEach(m => feed.handle(m));
    };
    // 다 읽은 뒤(실패해도) 모아 둔 메시지를 판정한다. 필터를 못 읽으면 아무것도 안 걸린다
    const filtersRead = () => { ready = true; release(); };
    const stopWatch = watchFilterState(state => {
        filters = state.filters.filter(f => f.platform === 'chzzk');
        tabs = state.tabs;
        if (!ready) filtersRead();
    }, filtersRead);

    const feed = createChzzkArchiveFeed(recorder, () => filters, getChannelId, mine, () => tabs);
    // 답의 끝을 아는 표시. 소켓 탭은 요청을 받은 자리에서 답을 모두 보내고 메시지는 보낸 순서대로 온다. 요청을 본 자리에서
    // 보낸 표시는 답보다 먼저 올 수 있어(등록 순서), 그것을 받고 한 번 더 보낸다. 두 번째 표시는 답보다 늦다
    const mark = `tbc-archive-replay-${Math.random().toString(36).slice(2)}`;
    const onMessage = (e: MessageEvent) => {
        if (e.source !== window) return;
        const action = e.data?.action;
        if (action === TBC_SOCKET_REPLAY_REQUEST) {
            replays++;
            window.postMessage({ action: mark, last: false }, '*');
        } else if (action === mark) {
            if (!e.data.last) window.postMessage({ action: mark, last: true }, '*');
            else { replays--; release(); }
        } else if (action === TBC_SOCKET_CHAT_ACTION || action === TBC_SOCKET_REPLAY_ACTION) {
            queue.push(e.data);
            release();
        }
    };
    window.addEventListener('message', onMessage);
    // 차단 목록을 먼저 — 다시 받는 채팅보다 앞서 와야 차단한 사람 채팅을 거른다
    window.postMessage({ action: TBC_PAGE_STATE_REQUEST }, '*');
    window.postMessage({ action: TBC_SOCKET_REPLAY_REQUEST }, '*');

    return () => {
        window.removeEventListener('message', onMessage);
        stopWatch();
        // 답을 받던 중이면 받은 데까지 넣는다
        replays = 0;
        release();
        for (const r of [recorder, mine]) {
            if (!r) continue;
            void r.flush();
            r.stop();
        }
    };
}
