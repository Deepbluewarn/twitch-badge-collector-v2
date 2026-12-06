import {
    TBC_BLOCK_LIST_REQUEST, TBC_SOCKET_CHAT_ACTION, TBC_SOCKET_REPLAY_ACTION, TBC_SOCKET_REPLAY_REQUEST, type TbcSocketChatMessage,
} from '@/interfaces/chat-attributes';
import type { CompositeFilterElement } from '@/interfaces/filter';
import { COLLECT_TABS_KEY, CollectTab, DEFAULT_TABS, evaluateTabs, normalizeTabs } from '@/filter/tabs';
import { toChatInfo, type ChzzkSocketChat } from '@/platform/chzzk-socket';
import { kindOf } from '@/render/chzzk-chat-view';
import type { ArchiveEntry, ArchiveRecorder } from './archive-recorder';
import { usedEmojis } from './chat-archive';

/**
 * 치지직 라이브 보관함 입구 — 소켓 탭(ws-tap.ts)이 넘긴 채팅을 직접 받아 필터에 걸린 것만 기록한다.
 *
 * 모아보기 창(Local·useChatStream)을 거치지 않는다. 창이 안 붙거나 내려가도, 원본 대기·화면 경로·캡쳐와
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
    let pendingMine: ChzzkSocketChat[] = [];
    /** 지금 소켓의 채팅 채널 — 다른 채널로 옮겨 붙은 건 끊김이 아니다 */
    let cid = '';
    /** 지금 채널에서 받은 가장 늦은 채팅 시각 */
    let lastTime = 0;
    /** 다시 붙은 뒤 첫 묶음을 기다리는 중이면 끊기기 전 마지막 시각 */
    let gapFrom: number | null = null;
    /** 시청자가 차단한 사용자 — 치지직이 그리지 않는 채팅은 보관하지 않는다 */
    let blocked = new Set<string>();

    function chats(list: ChzzkSocketChat[]) {
        if (list.length === 0) return;
        const times = list.map(c => c.time);
        if (gapFrom !== null) {
            const earliest = Math.min(...times);
            if (earliest > gapFrom) recorder.gap(gapFrom, earliest);
            gapFrom = null;
        }
        lastTime = Math.max(lastTime, ...times);

        const filters = getFilters();
        const tabs = getTabs();
        const channelId = getChannelId();
        for (const chat of list) {
            if (seen.has(chat.id)) continue;
            seen.add(chat.id);
            if (blocked.has(chat.uid)) continue;
            if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value!);
            recordMine(chat);
            const info = toChatInfo(chat);
            const r = evaluateTabs(info, filters, tabs, channelId);
            if (!r.pass) continue;
            recorder.record({ ...entryOf(chat, info.nickName), marker: r.markerColor ?? DEFAULT_MARKER });
        }
    }

    function recordMine(chat: ChzzkSocketChat) {
        if (!mine || chat.anonymous) return;
        if (myUid === undefined) {
            pendingMine.push(chat);
            if (pendingMine.length > PENDING_MINE_LIMIT) pendingMine.shift();
        } else if (myUid && chat.uid === myUid) {
            mine.record(entryOf(chat, chat.nickname));
        }
    }

    return {
        handle(msg) {
            if (msg.kind === 'connected') {
                if (msg.cid && msg.cid === cid && lastTime > 0) gapFrom = lastTime;
                else { gapFrom = null; lastTime = 0; }
                cid = msg.cid;
            } else if (msg.kind === 'chats') {
                chats(msg.chats);
            } else if (msg.kind === 'block-list') {
                blocked = new Set(msg.uids);
            } else if (msg.kind === 'user-status') {
                myUid = msg.uid;
                const q = pendingMine;
                pendingMine = [];
                q.forEach(recordMine);
            } else if (msg.kind === 'blind') {
                // 해제(CANCEL)는 무시한다 — 보관함은 한 번 가린 본문을 되살리지 않는다
                if (msg.event.blindType !== 'CANCEL') {
                    recorder.hide(msg.event.id);
                    mine?.hide(msg.event.id);
                }
            }
        },
    };
}

/**
 * 콘텐츠 스크립트에서 띄운다. 필터는 저장소에서 읽고 바뀌면 따라간다 — 다 읽기 전에 온 메시지는 모아 뒀다가
 * 읽은 뒤 판정한다. 돌려준 함수로 멈춘다.
 */
export function startChzzkArchiveFeed(
    recorder: ArchiveRecorder,
    getChannelId: () => string | null,
    mine?: ArchiveRecorder,
): () => void {
    let filters: CompositeFilterElement[] = [];
    const set = (v: unknown) => {
        filters = Array.isArray(v) ? (v as CompositeFilterElement[]).filter(f => f.platform === 'chzzk') : [];
    };
    let tabs = DEFAULT_TABS;
    const onStorage = (changes: Record<string, { newValue?: unknown }>) => {
        if ('filter' in changes) set(changes.filter.newValue);
        if (COLLECT_TABS_KEY in changes) tabs = normalizeTabs(changes[COLLECT_TABS_KEY].newValue);
    };
    browser.storage.local.onChanged.addListener(onStorage);

    const feed = createChzzkArchiveFeed(recorder, () => filters, getChannelId, mine, () => tabs);
    let waiting: TbcSocketChatMessage[] | null = [];
    const onMessage = (e: MessageEvent) => {
        const action = e.data?.action;
        if (e.source !== window || (action !== TBC_SOCKET_CHAT_ACTION && action !== TBC_SOCKET_REPLAY_ACTION)) return;
        if (waiting) waiting.push(e.data);
        else feed.handle(e.data as TbcSocketChatMessage);
    };
    window.addEventListener('message', onMessage);
    // 차단 목록을 먼저 — 다시 받는 채팅보다 앞서 와야 차단한 사람 채팅을 거른다
    window.postMessage({ action: TBC_BLOCK_LIST_REQUEST }, '*');
    window.postMessage({ action: TBC_SOCKET_REPLAY_REQUEST }, '*');

    browser.storage.local.get(['filter', COLLECT_TABS_KEY])
        .then(r => { set(r.filter); tabs = normalizeTabs(r[COLLECT_TABS_KEY]); })
        .catch(() => { /* 필터 없음 = 아무것도 안 걸림 */ })
        .finally(() => {
            const q = waiting ?? [];
            waiting = null;
            q.forEach(m => feed.handle(m));
        });

    return () => {
        window.removeEventListener('message', onMessage);
        browser.storage.local.onChanged.removeListener(onStorage);
        for (const r of [recorder, mine]) {
            if (!r) continue;
            void r.flush();
            r.stop();
        }
    };
}
