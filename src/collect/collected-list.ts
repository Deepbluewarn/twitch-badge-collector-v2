/**
 * 수집 목록. 필터에 걸린 채팅을 순서대로 가진다. 수집 창(React) 밖에 있어, 창이 없거나 새로 만들어져도 그대로다
 * (docs/adr/0004-collected-list-outside-pane.md). 창은 이 목록을 구독해 그리기만 한다.
 */
import type { ChatUpdate, PassedChat } from './collector';
import type { PlatformAdapter } from '@/platform';
import { sameChannel } from '@/platform/chat-channel';
import { socketIdFromHostKey } from '@/platform/chzzk-chat-id';
import { applyBlindToHtml } from '@/render/chat-cover';
import type { ChzzkBlindEvent } from '@/platform/chzzk-socket';
import { CappedMap } from '@/utils/capped';
import { CHANNEL_MAX_BYTES, ChatHistoryTooLarge, hasChatHistoryStore, loadChatHistory, removeChatHistory, saveChatHistory } from '@/utils/chat-history-store';
import { contextAlive } from '@/utils/extension-api';

/**
 * 수집 목록의 채팅 하나.
 * html은 직렬화 가능한 채팅 노드 스냅샷 — DOMPurify로 sanitize 후 JSX로 환원.
 */
export interface SavedChat {
    key: string;
    time: number;
    html: string;
    restored: boolean;
    /** bar preview용 파생값 — html에서 매번 파싱하는 비용 회피. */
    nickname: string;
    text: string;
    /** bar preview 배지 그림 주소. 이 필드가 생기기 전에 저장된 채팅엔 없다. */
    badges?: string[];
    /** 어느 채널의 채팅인지 */
    channel: string | null;
    /** 실시간으로 온 순서(PassedChat.arrival). 저장하지 않는다. 불러온 채팅은 모두 지난 채팅이다 */
    arrival?: number;
    /** 수집을 시작하기 전에 온 것을 나중에 넘겨받은 채팅(PassedChat.replayed) */
    replayed?: boolean;
    /** 차단한 사용자지만 호스트가 그린 채팅(PassedChat.allowed) */
    allowed?: boolean;
    /** 걸린 수집 창 탭 id. 없으면(탭이 생기기 전 채팅, 업데이트 때 옛 창에서 떠 온 채팅) 첫 탭 */
    tabs?: string[];
}

/**
 * 시각이 같은 두 채팅이 같은 채팅인지. 새로고침이나 업데이트 뒤엔 같은 채팅의 key 끝부분이 달라져 시각으로 맞추는데,
 * 빠른 방송에선 다른 사람의 채팅도 같은 밀리초에 올라온다. 두 key에서 작성자를 읽을 수 있으면 작성자까지 본다.
 */
function sameAuthor(a: string, b: string): boolean {
    const x = socketIdFromHostKey(a), y = socketIdFromHostKey(b);
    return !x || !y || x === y;
}

export const tabsOf = (c: Pick<SavedChat, 'tabs'>, first: string) => c.tabs ?? [first];

/**
 * 탭마다 최근 cap개를 남기고 오래된 채팅을 덜어 낸다. 채팅이 많은 탭이 적은 탭의 채팅을 밀어내지 않게
 * 전체가 아니라 탭마다 센다(후원 탭이 기본 탭 채팅에 밀려 비지 않게). 여러 탭에 걸린 채팅은 cap을 넘긴 탭에서만
 * 빠지고, 남은 탭이 없으면 지운다. 넘긴 탭에도 남기면 그 탭에서 주변 채팅만 지워져 오래된 채팅이 맨 위에 고정된다.
 * 덜어 낼 것이 없으면 같은 배열을 돌려준다.
 */
export function trimChats<T extends Pick<SavedChat, 'tabs'>>(list: T[], cap: number, order: PlatformAdapter['chatOrder'], first: string): T[] {
    if (list.length <= cap) return list;
    const counts = new Map<string, number>();
    const out: (T | null)[] = [...list];
    let changed = false;
    for (let n = 0; n < list.length; n++) {
        const i = order === 'newest-top' ? n : list.length - 1 - n;
        const tabs = tabsOf(list[i], first);
        const left = tabs.filter(tab => {
            const k = counts.get(tab) ?? 0;
            counts.set(tab, k + 1);
            return k < cap;
        });
        if (left.length === tabs.length && left.length > 0) continue;
        out[i] = left.length ? { ...list[i], tabs: left } : null;
        changed = true;
    }
    return changed ? out.filter(c => c !== null) : list;
}

/**
 * 불러온 채팅(옛 창에서 떠 온 것, 저장소)에 그사이 목록에 들어온 채팅을 합친다.
 * 둘 다 있는 채팅은 불러온 쪽을 쓴다. 옛 창에서 이미 가려진 채팅의 본문이 되살아나지 않는다.
 * 시각과 작성자로도 맞춘다(insertChat과 같다). 소켓 모드에선 옛 창에서 떠 온 채팅의 key가 화면 key라 저장소 key와
 * 모양이 달라, key만 보면 업데이트 전 채팅이 두 번 들어간다.
 *
 * 그사이 들어온 것이 늘 새것은 아니다. 새로고침하면 비운 채팅이나 새 필터에 걸린 지난 채팅이 들어오고, 저장소는 용량
 * 때문에 오래된 쪽이 잘려 있다. 그래서 목록에 있던 순서를 지키며, 둘 다 있는 채팅과 시각으로 자리를 찾는다.
 */
export function mergeLoaded(loaded: SavedChat[], prev: SavedChat[], adapter: Pick<PlatformAdapter, 'chatOrder' | 'supportsChatPersistence'>): SavedChat[] {
    if (prev.length === 0) return loaded;
    const timed = adapter.supportsChatPersistence;
    const byKey = new Map(loaded.map(c => [c.key, c]));
    const byTime = new Map<number, SavedChat[]>();
    if (timed) for (const c of loaded) byTime.set(c.time, [...byTime.get(c.time) ?? [], c]);
    const same = (c: SavedChat) => byKey.get(c.key) ?? byTime.get(c.time)?.find(o => sameAuthor(o.key, c.key));
    // 시각이 없으면(트위치) 견줄 수 없다. 저장소도 쓰지 않아, 불러온 것은 업데이트 전 창의 채팅뿐이고 더 오래됐다
    if (!timed || adapter.chatOrder !== 'newest-top') {
        const fresh = prev.filter(c => !same(c));
        if (fresh.length === 0) return loaded;
        return adapter.chatOrder === 'newest-top' ? [...fresh, ...loaded] : [...loaded, ...fresh];
    }
    // 최신부터 내려가며 넣는다. at은 바로 앞(더 새것)에 놓은 채팅의 다음 자리다
    const out: SavedChat[] = [];
    let at = 0;
    const index = new Map(loaded.map((c, i) => [c, i]));
    const upTo = (i: number) => { while (at < i) out.push(loaded[at++]); };
    for (const c of prev) {
        const twin = same(c);
        if (twin) { upTo(index.get(twin)! + 1); continue; }
        // 지금 온 실시간 채팅은 불러온 것보다 새것이다. 시각이 조금 뒤처져도 마찬가지다
        if (c.arrival === undefined || c.replayed) upTo(at + Math.max(0, olderFrom(loaded, at, c.time)));
        out.push(c);
    }
    upTo(loaded.length);
    return out.length === loaded.length ? loaded : out;
}

/** at부터 처음으로 time보다 오래된 채팅까지의 거리. 없으면 끝까지 */
function olderFrom(list: SavedChat[], at: number, time: number): number {
    let i = at;
    while (i < list.length && list[i].time >= time) i++;
    return i - at;
}

/** 채팅 하나를 제자리에 넣는다. 이미 있으면 같은 배열을 돌려준다. timed는 채팅에 시각이 있는 플랫폼(치지직) */
export function insertChat(prev: SavedChat[], entry: SavedChat, prevKey: string | null, order: PlatformAdapter['chatOrder'], timed: boolean, replayed = false): SavedChat[] {
    // dedupe: 같은 세션은 key로(안정적인 React key 또는 동일 채팅 재발화 방지).
    // cross-session backfill은 time과 작성자로(서버 timestamp — 같은 채팅엔 같은 값).
    // time-dedupe는 persistence 켜진 어댑터에서만 의미 있음 (storage에서 load한
    // restored 채팅 vs 라이브로 다시 들어오는 같은 채팅 매칭). persistence 미지원
    // 어댑터(Twitch)는 inject가 CHAT_ATTR.TIME을 안 붙여 time=0으로 전부 들어오는데,
    // 이때 time-dedupe를 켜면 두 번째 채팅부터 첫 채팅과 매치되어 모두 drop됨.
    if (prev.some(c => c.key === entry.key)) return prev;
    if (timed && prev.some(c => c.time === entry.time && sameAuthor(c.key, entry.key))) return prev;

    // 삽입 위치는 host DOM에서의 prevSibling을 기준으로 결정.
    // - prevKey === null     → host DOM 맨 앞 → newest-top은 목록 맨 앞, newest-bottom은 맨 끝.
    // - prevKey가 목록에 존재 → 그 chat 바로 뒤에 splice insert.
    // - prevKey가 목록에 없음  → chatOrder 기본값(newest-top=prepend, oldest-top=append).
    //
    // 화면 경로는 host DOM 순서를 그대로 따른다. 소켓 채팅은 아래처럼 온 순서로 넣는다.
    // 기존 채팅의 순서는 절대 변경 안 함 — 새 chat의 자리만 찾아 splice.
    let next: SavedChat[];
    if (entry.arrival !== undefined) {
        // 실시간 소켓 채팅(치지직만. 최신이 앞이다). 치지직은 시각을 보지 않고 온 순서대로 그린다(2027-01-01 번들 확인).
        // 시각은 온 순서와 1초 넘게 어긋나기도 해서, 시각으로 넣으면 앞선 채팅 하나가 최신 자리에 남고 뒤의 채팅이
        // 그 위로 들어간다. 온 순서를 먼저 지키고, 그 사이의 온 순서가 없는 채팅(지난 채팅)보다는 새것으로 본다.
        // 나중에 넘겨받은 채팅은 지난 채팅보다 오래됐을 수 있어 시각을 본다
        const { arrival, time } = entry;
        const from = prev.findLastIndex(c => c.arrival !== undefined && c.arrival > arrival) + 1;
        const i = prev.findIndex((c, n) => n >= from && (c.arrival !== undefined || !replayed || c.time < time));
        const at = i === -1 ? prev.length : i;
        next = [...prev.slice(0, at), entry, ...prev.slice(at)];
    } else if (prevKey === null) {
        // newest-bottom(twitch)에서 null은 "앞에 key 달린 형제가 없음"이다 — 처음 들어온
        // 채팅이거나 매니저가 채팅창을 비운 직후. 둘 다 새 채팅이라 끝(최신 쪽)에 붙인다.
        // 맨 앞에 넣으면 순서가 뒤집히고, 개수가 꽉 찼을 땐 아래 트림이 방금 넣은 걸 바로 지운다.
        next = order === 'newest-top' ? [entry, ...prev] : [...prev, entry];
    } else {
        const idx = prev.findIndex(c => c.key === prevKey);
        if (idx === -1) {
            // prevKey가 목록에 없을 때만 time으로 위치 추정 fallback.
            // 단순 prepend/append fallback은 chat이 newer/older인지 모르고 추측 →
            // chronologically 잘못된 위치에 박혀 후속 chain이 어긋남.
            // time 비교는 fallback에서만 — AFTER_PREV 일반 케이스엔 영향 X.
            // 따라서 chzzk time jitter로 인한 stuck-chat 재발 없음.
            const i = order === 'newest-top'
                ? prev.findIndex(c => c.time < entry.time)
                : prev.findIndex(c => c.time > entry.time);
            const insertIdx = i === -1 ? prev.length : i;
            next = [...prev.slice(0, insertIdx), entry, ...prev.slice(insertIdx)];
        } else {
            next = [...prev.slice(0, idx + 1), entry, ...prev.slice(idx + 1)];
        }
    }
    return next;
}

export interface PersistedPayload {
    version: 1;
    chats: Pick<SavedChat, 'key' | 'time' | 'html' | 'nickname' | 'text' | 'badges' | 'tabs' | 'allowed'>[];
}

/** 새로고침 전 채팅은 key 끝부분이 다를 수 있어 작성자와 시각까지만 본다 */
export const idOf = (key: string) => socketIdFromHostKey(key) ?? key;

export function blindChat(c: SavedChat, ev: ChzzkBlindEvent): SavedChat {
    const html = applyBlindToHtml(c.html, c.nickname, ev);
    if (html === c.html) return c;
    return { ...c, html, text: ev.blindType === 'CANCEL' ? ev.message?.content.replace(/\{:[^:{}]+:\}/g, ' ').trim() ?? '' : '' };
}

/** 기억해 둘 가림 신호 수. 저장된 채팅을 불러오기 전에 온 신호를 불러온 뒤 적용한다 */
export const BLIND_LIMIT = 500;

// 저장 간격. storage.local은 디스크라, 채팅이 많은 방송에서 자주 쓰면(최대 채널당 1MB) 부담이 크다.
// 새로고침·업데이트 때 잃는 건 이 간격 안의 최근 채팅뿐.
export const PERSIST_INTERVAL_MS = 2000;
const EVICTION_DROP_RATIO = 0.1;

/**
 * 채팅 유지는 *세션* 단위 — 새로고침/탭 이동/확장 업데이트엔 살아남되 브라우저 재시작엔 깨끗이 비움.
 * 저장소와 수명 관리는 src/utils/chat-history-store.ts (storage.local + 브라우저 시작 시 삭제).
 *
 * 저장. 채널 한도(CHANNEL_MAX_BYTES)를 넘으면 탭마다 남길 개수를 줄이며 재시도한다(trimChats). 전체에서 오래된
 * 쪽부터 덜면 채팅이 적은 탭의 채팅이 새로고침 뒤에 먼저 사라진다.
 */
export async function saveWithEviction(key: string, payload: PersistedPayload, order: PlatformAdapter['chatOrder'], first = ''): Promise<boolean> {
    if (!hasChatHistoryStore()) return true;
    let attempt = payload;
    while (attempt.chats.length > 0) {
        try {
            await saveChatHistory(key, attempt);
            return true;
        } catch (e) {
            // 크기 초과가 아니면(확장과 끊김 등) 줄여서 다시 해도 소용없다
            if (!(e instanceof ChatHistoryTooLarge)) {
                if (contextAlive()) console.warn('[tbcv2] chat history write failed', e);
                return false;
            }
            // 10%씩 덜며 매번 다시 재면 2.5MB짜리는 직렬화를 아홉 번 한다 — 잰 크기로 한 번에 덜어 낸다
            const ratio = Math.min(1 - EVICTION_DROP_RATIO, (CHANNEL_MAX_BYTES / e.bytes) * (1 - EVICTION_DROP_RATIO));
            const counts = new Map<string, number>();
            for (const c of attempt.chats) for (const tab of tabsOf(c, first)) counts.set(tab, (counts.get(tab) ?? 0) + 1);
            // 가장 많은 탭부터 줄어든다. 적은 탭은 한도가 그 탭의 개수 아래로 내려올 때까지 그대로다
            const most = Math.max(...counts.values(), 1);
            attempt = { ...attempt, chats: trimChats(attempt.chats, Math.min(most - 1, Math.floor(most * ratio)), order, first) };
        }
    }
    return true;
}

export async function loadPersisted(key: string): Promise<SavedChat[]> {
    if (!hasChatHistoryStore()) return [];
    const payload = await loadChatHistory<PersistedPayload>(key);
    if (!payload || payload.version !== 1) return [];
    // v1 payload에 nickname/text 없던 시절 데이터도 있을 수 있음 — 없으면 빈 문자열로 채워
    // preview에 최소한의 뷰 유지 (다음 신규 chat이 곧 갱신).
    return payload.chats.map(c => ({
        ...c,
        restored: true,
        nickname: c.nickname ?? '',
        text: c.text ?? '',
        channel: key.split(':')[2],
    }));
}

export interface CollectedListOptions {
    order: PlatformAdapter['chatOrder'];
    /** 채팅에 시각이 있는지. 트위치는 없어 모두 0이다 */
    timed: boolean;
    channel: string | null;
}

export type CollectedList = ReturnType<typeof createCollectedList>;

export function createCollectedList({ order, timed, channel: initial }: CollectedListOptions) {
    const rules = { chatOrder: order, supportsChatPersistence: timed };
    let chats: SavedChat[] = [];
    let channel = initial;
    /** 마지막으로 확정된 채널. 채널이 없는 페이지를 거쳐도 어디서 옮겼는지 안다 */
    let lastChannel = initial;
    const listeners = new Set<() => void>();

    // 설정을 읽기 전에는 자르지 않는다. 기본값으로 자르면 이어받거나 불러온 채팅이 사라진다
    let limit = Infinity;
    let firstTab = '';
    let held = false;

    let key: string | undefined;
    /** 저장된 채팅을 불러오는 중. 그동안 저장하면 저장된 채팅을 덮는다 */
    let loading = false;
    /** 불러오기의 번호. 기다리는 사이 방송을 옮기거나 비웠으면 결과를 버린다 */
    let loadNo = 0;
    let unsaved = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** 불러오기 전에 온 가림 신호를 불러온 채팅에도 적용한다 */
    const blinds = new CappedMap<string, ChzzkBlindEvent>(BLIND_LIMIT);

    function set(next: SavedChat[]) {
        next = held ? next : trimChats(next, limit, order, firstTab);
        if (next === chats) return;
        chats = next;
        changed();
        listeners.forEach(f => f());
    }
    /** 저장하지 않고 비운다 */
    function empty() {
        if (!chats.length) return;
        chats = [];
        listeners.forEach(f => f());
    }

    function changed() {
        if (!key) return;
        unsaved = true;
        if (!loading) timer ??= setTimeout(flush, PERSIST_INTERVAL_MS);
    }
    /** 저장하지 않은 것을 지금 저장한다 */
    function flush() {
        clearTimeout(timer);
        timer = undefined;
        if (!key || loading || !unsaved || !contextAlive()) return;
        unsaved = false;
        const saved = chats.map(({ key, time, html, nickname, text, badges, tabs, allowed }) => ({ key, time, html, nickname, text, badges, tabs, allowed }));
        const to = key;
        // 저장하지 못했으면 다음 저장 때 다시 한다. 그사이 방송을 떠났으면 목록이 없어 다시 할 수 없다
        void saveWithEviction(key, { version: 1, chats: saved }, order, firstTab).then(ok => { if (!ok && key === to) changed(); });
    }
    function stopSaving() {
        clearTimeout(timer);
        timer = undefined;
        key = undefined;
        loading = unsaved = false;
        loadNo++;
    }

    const withBlind = (c: SavedChat) => {
        const ev = blinds.get(idOf(c.key));
        return ev ? blindChat(c, ev) : c;
    };
    /** 먼저 있던 채팅(옛 창, 저장소)을 합친다 */
    const merge = (older: SavedChat[]) => set(mergeLoaded(older.map(withBlind), chats, rules));

    return {
        /** 바뀌지 않았으면 같은 배열이다 */
        chats: () => chats,
        subscribe(f: () => void) {
            listeners.add(f);
            return () => { listeners.delete(f); };
        },
        add({ clone, key, time, arrival, replayed, prevKey, nickname, text, badges, tabs, allowed, channel: from }: PassedChat) {
            // 확장과 끊긴 뒤에는 새 스크립트가 옛 창의 채팅을 넘겨받는다. 그사이 창을 다시 그리지 않는다
            if (!contextAlive()) return;
            // 옮긴 뒤 늦게 온 앞 방송의 채팅. 홈처럼 방송이 아닌 페이지에서는 방금 떠난 방송의 것만 받는다
            const mine = channel ?? lastChannel;
            if (from && mine && !sameChannel(from, mine)) return;
            set(insertChat(chats, { key, time, html: clone.outerHTML, restored: false, nickname, text, badges, channel: from ?? channel, ...(arrival === undefined ? {} : { arrival, ...(replayed ? { replayed } : {}) }), ...(allowed ? { allowed } : {}), ...(tabs ? { tabs } : {}) }, prevKey, order, timed, replayed));
        },
        /** 들어 있는 채팅의 내용만 바꾼다. 없는 채팅이면 아무 일도 없다 */
        update(update: ChatUpdate) {
            if (!contextAlive()) return;
            if ('blind' in update) blinds.set(update.key, update.blind);
            const i = chats.findIndex(c => c.key === update.key || idOf(c.key) === update.key);
            if (i === -1) return;
            if ('tabs' in update) {
                set(update.tabs.length ? chats.map((c, n) => n === i ? { ...c, tabs: update.tabs } : c) : chats.filter((_, n) => n !== i));
                return;
            }
            const next = 'blind' in update ? blindChat(chats[i], update.blind) : { ...chats[i], html: update.clone.outerHTML, text: update.text };
            if (next !== chats[i]) set(chats.map((c, n) => n === i ? next : c));
        },
        /** 다시 그린다. draw가 null을 주는 채팅은 그대로 둔다 */
        redraw(draw: (key: string) => HTMLElement | null) {
            if (!contextAlive()) return;
            let any = false;
            const next = chats.map(c => {
                const html = draw(c.key)?.outerHTML;
                if (html === undefined || html === c.html) return c;
                any = true;
                return { ...c, html };
            });
            if (any) set(next);
        },
        /** 옛 창에서 떠 온 채팅(salvage.ts)을 넣는다 */
        adopt: merge,
        setLimit(max: number, first: string) {
            limit = max;
            firstTab = first;
            set(chats);
        },
        /** 캡처할 채팅을 고르는 동안 자르지 않는다 */
        hold(on: boolean) {
            held = on;
            set(chats);
        },
        /** 지금 보는 채널. 떠난 방송의 채팅은 바로 저장한다. 다른 방송으로 옮겼으면 비우고 true를 준다 */
        setChannel(next: string | null): boolean {
            if (next === channel) return false;
            flush();
            // 방송이 아닌 페이지에서 시작했으면(lastChannel 없음) 그동안 받은 것이 어느 방송의 것인지 모른다. 옮긴 것으로 본다
            const moved = !!next && !sameChannel(next, lastChannel);
            channel = next;
            if (next) lastChannel = next;
            if (moved) {
                stopSaving();
                empty();
            }
            return moved;
        },
        /** 저장하고 비운다. 이 채널에서 확장을 끌 때 */
        drop() {
            flush();
            stopSaving();
            empty();
        },
        /** 채팅 유지. 이 자리에서 불러오고 계속 저장한다. undefined면 더 저장하지 않는다 */
        persist(next: string | undefined) {
            if (next === key) return;
            stopSaving();
            if (!next) return;
            key = next;
            loading = true;
            unsaved = chats.length > 0;
            const no = loadNo;
            loadPersisted(next).then(loaded => {
                if (no !== loadNo) return;
                merge(loaded);
                loading = false;
                if (unsaved) changed();
            }).catch(e => {
                // 무엇이 저장돼 있는지 모른다. loading으로 남겨 저장하지 않는다. 저장하면 읽지 못한 채팅을 덮는다
                if (contextAlive()) console.warn('[tbcv2] chat history read failed', e);
            });
        },
        flush,
        clear() {
            clearTimeout(timer);
            timer = undefined;
            loading = unsaved = false;
            loadNo++;
            if (key) void removeChatHistory(key).catch(() => { /* 다음 저장이 덮는다 */ });
            empty();
        },
    };
}
