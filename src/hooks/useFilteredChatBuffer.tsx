import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { PlatformAdapter } from "@/platform";
import { sameChannel } from "@/platform/chat-channel";
import { convertToJSX } from "@/utils/converter";
import type { ChatUpdate, PassedChat } from "./useChatStream";
import { CappedMap } from "@/utils/capped";
import { applyBlindToHtml, coverBlocked, isCovered } from "@/render/chat-cover";
import type { ChzzkBlindEvent } from "@/platform/chzzk-socket";
import { CHANNEL_MAX_BYTES, ChatHistoryTooLarge, hasChatHistoryStore, loadChatHistory, removeChatHistory, saveChatHistory } from "@/utils/chat-history-store";
import { leftoverChatsShown, takeLeftoverChats } from "@/content-scripts/base/salvage";
import { contextAlive, uiMessage } from "@/utils/extension-api";
import { CHAT_ATTR, TBC_SOCKET_CHAT_ACTION, type TbcSocketChatMessage } from "@/interfaces/chat-attributes";
import { socketIdFromHostKey } from "@/content-scripts/chzzk/socket-shadow";

interface ChatWrapperProps {
    time: number;
    restored?: boolean;
    children?: React.ReactNode;
}

/**
 * 새 채팅이든 복원이든 Fragment 그대로 — 호스트 페이지 레이아웃 영향 0.
 */
function ChatWrapper(props: ChatWrapperProps) {
    return <>{props.children}</>;
}

/** 캡쳐 모드 ON일 때 채팅 root에 붙는 클래스 — 클릭/호버 hint. */
export const CAPTURE_MODE_CLASS = 'tbcv2-capture-mode';
/** 캡쳐 모드에서 선택된 채팅 root에 붙는 클래스. */
export const CAPTURE_SELECTED_CLASS = 'tbcv2-capture-selected';

/**
 * useFilteredChatBuffer가 보관/저장하는 단위.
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
    /** 어느 채널의 채팅인지. 창에는 지금 보는 채널의 것만 보인다(onlyChannel) */
    channel: string | null;
    /** 걸린 수집 창 탭 id. 없으면(탭이 생기기 전 채팅, 업데이트 때 옛 창에서 떠 온 채팅) 첫 탭 */
    tabs?: string[];
}

interface PersistedPayload {
    version: 1;
    chats: Pick<SavedChat, 'key' | 'time' | 'html' | 'nickname' | 'text' | 'badges' | 'tabs'>[];
}

/** 수집 창 탭 보기. 없으면 탭 구분 없이 모두 보인다 */
export interface TabView {
    /** 보이는 탭 */
    active: string;
    /** tabs가 없는 채팅이 속한 탭 */
    first: string;
}

/**
 * 시각이 같은 두 채팅이 같은 채팅인지. 새로고침이나 업데이트 뒤엔 같은 채팅의 key 끝부분이 달라져 시각으로 맞추는데,
 * 빠른 방송에선 다른 사람의 채팅도 같은 밀리초에 올라온다. 두 key에서 작성자를 읽을 수 있으면 작성자까지 본다.
 */
function sameAuthor(a: string, b: string): boolean {
    const x = socketIdFromHostKey(a), y = socketIdFromHostKey(b);
    return !x || !y || x === y;
}

/** 새로고침 전 채팅은 key 끝부분이 다를 수 있어 작성자와 시각까지만 본다 */
const idOf = (key: string) => socketIdFromHostKey(key) ?? key;

function blindChat(c: SavedChat, ev: ChzzkBlindEvent): SavedChat {
    const html = applyBlindToHtml(c.html, c.nickname, ev);
    if (html === c.html) return c;
    return { ...c, html, text: ev.blindType === 'CANCEL' ? ev.message?.content.replace(/\{:[^:{}]+:\}/g, ' ').trim() ?? '' : '' };
}

/** 기억해 둘 가림 신호 수. 저장된 채팅을 불러오기 전에 온 신호를 불러온 뒤 적용한다 */
const BLIND_LIMIT = 500;

/**
 * 수집 창에 다른 채널의 채팅이 보이지 않게 하는 한 곳. 채팅이 어느 길로 언제 들어왔든 그리기, 막대 미리보기, 저장,
 * 캡처는 모두 이것을 거친 목록만 본다. 채널이 없는 페이지에서는 거르지 않는다(같은 채널로 돌아오면 그대로 있게)
 */
function onlyChannel(list: SavedChat[], channelId: string | null | undefined): SavedChat[] {
    if (!channelId || list.every(c => sameChannel(c.channel, channelId))) return list;
    return list.filter(c => sameChannel(c.channel, channelId));
}

const tabsOf = (c: SavedChat, first: string) => c.tabs ?? [first];

/**
 * 탭마다 최근 cap개를 남기고 오래된 채팅을 덜어 낸다. 채팅이 많은 탭이 적은 탭의 채팅을 밀어내지 않게
 * 전체가 아니라 탭마다 센다(후원 탭이 기본 탭 채팅에 밀려 비지 않게). 여러 탭에 걸린 채팅은 한 탭이라도
 * cap 안에 들면 남는다. 탭이 하나면 전체 cap개. 덜어 낼 것이 없으면 같은 배열을 돌려준다.
 */
export function trimChats(list: SavedChat[], cap: number, order: PlatformAdapter['chatOrder'], first: string): SavedChat[] {
    if (list.length <= cap) return list;
    const counts = new Map<string, number>();
    const keep = new Array<boolean>(list.length).fill(false);
    let dropped = false;
    for (let n = 0; n < list.length; n++) {
        const i = order === 'newest-top' ? n : list.length - 1 - n;
        let kept = false;
        for (const tab of tabsOf(list[i], first)) {
            const k = counts.get(tab) ?? 0;
            if (k < cap) kept = true;
            counts.set(tab, k + 1);
        }
        keep[i] = kept;
        if (!kept) dropped = true;
    }
    return dropped ? list.filter((_, i) => keep[i]) : list;
}

/**
 * Bar preview 소스 = savedChats 배열의 최신 원소. Event는 순수 전달 채널.
 * Buffer가 savedChats 변경 시 자동으로 latest 도출 → 발행. addChat/loadPersisted 등
 * 개별 지점에서 emit 신경 쓸 필요 없음. 배열이 진실, event는 파생.
 * covered는 본문이 가려진 채팅. 같은 채팅을 다시 보내 앞서 보낸 본문을 지운다.
 */
function emitPreview(detail: { nickname: string; text: string; badges: string[]; time: number; covered?: boolean }) {
    window.dispatchEvent(new CustomEvent('tbc-filtered-chat', { detail }));
}
function emitPreviewCleared() {
    window.dispatchEvent(new CustomEvent('tbc-chats-cleared'));
}
/** 보이는 탭에만 채팅이 없다. 막대는 내용만 비우고 남긴다(숨기면 팝오버를 열어 다른 탭을 고를 수 없다) */
function emitPreviewTabEmpty() {
    window.dispatchEvent(new CustomEvent('tbc-tab-empty'));
}

// 저장 간격. storage.local은 디스크라, 채팅이 많은 방송에서 자주 쓰면(최대 채널당 1MB) 부담이 크다.
// 새로고침·업데이트 때 잃는 건 이 간격 안의 최근 채팅뿐.
const PERSIST_INTERVAL_MS = 2000;
const EVICTION_DROP_RATIO = 0.1;

/**
 * 채팅 유지는 *세션* 단위 — 새로고침/탭 이동/확장 업데이트엔 살아남되 브라우저 재시작엔 깨끗이 비움.
 * 저장소와 수명 관리는 src/utils/chat-history-store.ts (storage.local + 브라우저 시작 시 삭제).
 *
 * 저장. 채널 한도(CHANNEL_MAX_BYTES)를 넘으면 오래된 쪽부터 덜어 내고 재시도. 오래된 쪽은 chatOrder에 따라
 * 다르다 — 치지직(newest-top)은 끝이 오래된 것이다. 예전엔 늘 앞을 덜어 치지직에선 최신 채팅을 버렸다.
 */
async function saveWithEviction(key: string, payload: PersistedPayload, order: PlatformAdapter['chatOrder']): Promise<void> {
    if (!hasChatHistoryStore()) return;
    let attempt = payload;
    while (attempt.chats.length > 0) {
        try {
            await saveChatHistory(key, attempt);
            return;
        } catch (e) {
            // 크기 초과가 아니면(확장과 끊김 등) 줄여서 다시 해도 소용없다
            if (!(e instanceof ChatHistoryTooLarge)) return;
            // 10%씩 덜며 매번 다시 재면 2.5MB짜리는 직렬화를 아홉 번 한다 — 잰 크기로 한 번에 덜어 낸다
            const ratio = Math.min(1 - EVICTION_DROP_RATIO, (CHANNEL_MAX_BYTES / e.bytes) * (1 - EVICTION_DROP_RATIO));
            const keep = Math.min(attempt.chats.length - 1, Math.floor(attempt.chats.length * ratio));
            const n = Math.max(0, keep);
            attempt = { ...attempt, chats: order === 'newest-top' ? attempt.chats.slice(0, n) : attempt.chats.slice(attempt.chats.length - n) };
        }
    }
}

async function loadPersisted(key: string): Promise<SavedChat[]> {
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

/**
 * Container에 표시되는 채팅 *배열*의 상태 관리.
 *
 * 책임:
 *  - dedupe (같은 key 무시 + persistence 어댑터는 same-time 무시)
 *  - 위치 결정 (host DOM prevSibling 기반, fallback은 time 추정)
 *  - 트림 (maxChats 초과 시 오래된 쪽부터)
 *  - 선택적 persistence: persistenceKey 주어지면 마운트 시 load,
 *    버퍼 변경 시 debounced save (quota 초과 시 오래된 채팅부터 evict).
 *
 * 기존 buffer 요소 순서는 절대 변경 안 함 — 새 chat의 자리만 splice insert.
 * 평소엔 prevKey(host DOM 직전 sibling) 기반. time은 prevKey 누락 시 fallback에서만.
 */
interface CaptureViewState {
    captureMode: boolean;
    selectedKeys: Set<string>;
}

export default function useFilteredChatBuffer(
    adapter: PlatformAdapter,
    maxChats: number,
    channelId?: string | null,
    persistenceKey?: string,
    capture?: CaptureViewState,
    tabView?: TabView,
) {
    const [allChats, setSavedChats] = useState<SavedChat[]>([]);
    const savedChats = useMemo(() => onlyChannel(allChats, channelId), [allChats, channelId]);
    const persistTimerRef = useRef<number | null>(null);
    const isHydratedRef = useRef(false);
    const blindsRef = useRef(new CappedMap<string, ChzzkBlindEvent>(BLIND_LIMIT));
    /** 로그인한 시청자가 차단한 사용자. null = 아직 모름(접지도 펴지도 않는다). 저장된 채팅은 그대로 두고 그릴 때만 접는다 */
    const [blockedUids, setBlockedUids] = useState<Set<string> | null>(null);
    // useChatStream이 목록을 달라고 하기 전에 듣고 있어야 한다
    useLayoutEffect(() => {
        const onMessage = (e: MessageEvent) => {
            const msg = e.data as TbcSocketChatMessage | undefined;
            if (e.source !== window || msg?.action !== TBC_SOCKET_CHAT_ACTION || msg.kind !== 'block-list' || !contextAlive()) return;
            setBlockedUids(prev => prev && prev.size === msg.uids.length && msg.uids.every(u => prev.has(u)) ? prev : new Set(msg.uids));
        };
        window.addEventListener('message', onMessage);
        return () => window.removeEventListener('message', onMessage);
    }, []);
    const isBlocked = (key: string) => {
        const id = blockedUids?.size ? socketIdFromHostKey(key) : null;
        return !!id && blockedUids!.has(id.slice(0, id.lastIndexOf('_')));
    };
    // capture 상태는 ref로 — addChat의 useCallback이 dep 안 잡고 최신 값 읽음
    const captureRef = useRef(capture);
    useEffect(() => { captureRef.current = capture; }, [capture]);
    // maxChats도 ref로 — useChatStream이 빈 deps로 onChatPassed 클로저를 mount 시점에 동결.
    // useCallback dep로 addChat을 갱신해도 stream의 listener는 안 바뀜.
    // 결과: storage 비동기 로드로 maxChats가 100→10000 갱신돼도 trim은 100으로 계속 작동.
    // ref로 최신값 읽어서 우회.
    const maxChatsRef = useRef(maxChats);
    useEffect(() => { maxChatsRef.current = maxChats; }, [maxChats]);
    const firstTab = tabView?.first ?? '';
    const firstTabRef = useRef(firstTab);
    firstTabRef.current = firstTab;

    // capture 모드 해제될 때 누적된 초과분을 한 번에 trim. 모드 동안 maxChats 넘게
    // 쌓일 수 있어 (사용자가 선택 중인 채팅 보존 위해) 해제 시점에 정리.
    useEffect(() => {
        if (capture?.captureMode) return;
        setSavedChats(prev => trimChats(prev, maxChats, adapter.chatOrder, firstTab));
    }, [capture?.captureMode, maxChats, adapter.chatOrder, firstTab]);

    // 채널 이동 감지는 channelId 기준. persistenceKey로 감지하면 안 됨 — 이 key는
    // chatPersistence 설정이 off거나 pageMode가 live가 아니면 undefined라서:
    //  - 설정 off면 key가 늘 undefined → 채널 이동을 영영 못 잡고 옛 채널 chat이 계속 누적
    //  - live A → 채널 홈/검색 등 non-live 페이지 → live B로 경유하면 중간에 key가
    //    undefined로 떨어져 "직전 채널" 기억이 날아가고, B에서도 A의 chat이 잔류
    // 그래서 채널 미확정(falsy) 구간에선 직전 channelId 기억을 유지하고, 실제로 다른
    // 채널로 확정 이동한 순간에만 비운다. persistence 지원 안 하는 어댑터(Twitch)도 동일.
    const channelIdRef = useRef(channelId);
    channelIdRef.current = channelId;
    const prevChannelIdRef = useRef<string | null | undefined>(undefined);
    useEffect(() => {
        if (!channelId) return;
        const prev = prevChannelIdRef.current;
        prevChannelIdRef.current = channelId;
        if (prev === undefined || prev === channelId) return;
        // 옛 채널 chat은 이미 보이지 않는다(onlyChannel). 여기서는 메모리에서 치운다. 새 채널 것은 이미 왔을 수 있어 남긴다.
        setSavedChats(prev => onlyChannel(prev, channelId));
        isHydratedRef.current = false;
        emitPreviewCleared();
    }, [channelId]);

    // 마운트 시 + persistenceKey 변경 시 storage에서 load.
    // 채널 이동으로 인한 clear는 위 effect가 (선언 순서상) 먼저 처리 → 여기서 보는 prev는
    // 초기 mount의 [] 또는 로드 중 들어온 신규 live chat뿐이라 병합 대상.
    //
    // 확장 업데이트 직후라면 옛 창에 보이던 채팅(salvage.ts)부터 채운다 — 채팅 유지 설정과 상관없이,
    // 저장소보다 최신이다(저장은 2초 간격). 저장소에 그보다 오래된 채팅이 있으면 아래 병합이 붙인다.
    useEffect(() => {
        const withBlind = (c: SavedChat) => {
            const ev = blindsRef.current.get(idOf(c.key));
            return ev ? blindChat(c, ev) : c;
        };
        const leftover = takeLeftoverChats(channelIdRef.current).map(c => ({
            ...c, restored: true, nickname: '', text: '',
        })).map(withBlind);
        if (leftover.length > 0) {
            const kept = trimChats(leftover, maxChats, adapter.chatOrder, firstTabRef.current);
            setSavedChats(prev => prev.length === 0 ? kept : prev);
        }
        if (!persistenceKey) {
            isHydratedRef.current = true;
            return;
        }
        // 불러오기 전에 저장하면 저장된 채팅을 덮는다. 설정을 읽은 뒤에야 key가 정해지므로 그사이 켜져 있을 수 있다
        isHydratedRef.current = false;
        let cancelled = false;
        loadPersisted(persistenceKey).then(loaded => {
            if (cancelled) return;
            setSavedChats(prev => {
                const trimmed = trimChats(loaded.map(withBlind), maxChats, adapter.chatOrder, firstTabRef.current);
                if (prev.length === 0) return trimmed;
                const loadedKeys = new Set(trimmed.map(c => c.key));
                // 시각과 작성자로도 맞춘다(addChat과 같다) — 소켓 모드에선 옛 창에서 떠 온 채팅의 key가 화면 key라
                // 저장소 key와 모양이 달라, key만 보면 업데이트 전 채팅이 두 번 들어간다.
                const loadedAt = new Map<number, string[]>();
                for (const c of trimmed) loadedAt.set(c.time, [...loadedAt.get(c.time) ?? [], c.key]);
                const newLiveChats = prev.filter(c => !loadedKeys.has(c.key)
                    && !(adapter.supportsChatPersistence && loadedAt.get(c.time)?.some(k => sameAuthor(k, c.key))));
                if (newLiveChats.length === 0) return trimmed;
                return adapter.chatOrder === 'newest-top'
                    ? [...newLiveChats, ...trimmed]
                    : [...trimmed, ...newLiveChats];
            });
            isHydratedRef.current = true;
            // preview는 아래 useEffect [savedChats]가 자동 도출/발행.
        }).catch(e => { if (contextAlive()) throw e; /* 끊긴 동안은 읽을 수 없다. 새 스크립트가 다시 읽는다 */ });
        return () => { cancelled = true; };
    }, [persistenceKey, maxChats, adapter.chatOrder]);

    // effect가 돌 때는 화면에 반영된 뒤다
    useEffect(() => { if (savedChats.length > 0) leftoverChatsShown(); }, [savedChats]);

    // savedChats 변경 시: bar preview용 latest 도출 후 발행.
    // 소스는 배열 자체 — 어떤 경로(addChat/loadPersisted/trim)로 배열이 바뀌든
    // 항상 배열 최신단으로 발행. 이벤트 발화 지점 개별로 관리 안 함.
    // 첫 렌더에 배열이 빈 채로 시작하지만, 이땐 굳이 cleared 발행 안 함 — clear()나
    // channel switch 경로가 명시적으로 cleared 발행 담당.
    // 탭을 쓰면 보이는 탭의 채팅만 — 막대 미리보기도 수집 창과 같은 것을 보인다
    const activeTab = tabView?.active;
    const viewChats = useMemo(() => activeTab === undefined
        ? savedChats
        : savedChats.filter(c => tabsOf(c, firstTab).includes(activeTab)), [savedChats, activeTab, firstTab]);
    const hasChats = savedChats.length > 0;
    const prevLatestKeyRef = useRef<string | null>(null);
    useEffect(() => {
        const latest = adapter.chatOrder === 'newest-top'
            ? viewChats[0]
            : viewChats[viewChats.length - 1];
        if (!latest) {
            // 앞서 보낸 채팅이 막대에 남지 않게 비운다
            if (hasChats) emitPreviewTabEmpty();
            else if (prevLatestKeyRef.current !== null) emitPreviewCleared();
            prevLatestKeyRef.current = null;
            return;
        }
        // 나중에 가려진 채팅은 막대에서도 본문을 지운다
        const covered = isBlocked(latest.key) || isCovered(latest.html);
        const shown = `${latest.key}|${covered}|${latest.text}`;
        if (prevLatestKeyRef.current === shown) return;
        prevLatestKeyRef.current = shown;
        emitPreview({ nickname: latest.nickname, text: covered ? '' : latest.text, badges: latest.badges ?? [], time: latest.time, ...(covered ? { covered } : {}) });
    }, [viewChats, hasChats, adapter.chatOrder, blockedUids]);

    // savedChats 변경 시: persistenceKey 있으면 저장 — 많아야 PERSIST_INTERVAL_MS마다 한 번.
    // 예전엔 바뀔 때마다 타이머를 다시 걸어(debounce), 채팅이 쉬지 않고 들어오는 방송에선 저장이 계속 밀려
    // 새로고침·업데이트 때 최근 채팅이 빠졌다. 이미 예약돼 있으면 두고, 터질 때 최신 상태를 저장한다.
    /** 아직 저장하지 않은 변경을 저장한다. 바뀔 때의 key와 목록을 담고 있어 언제 불러도 그 채널 자리에 들어간다 */
    const unsavedRef = useRef<(() => void) | null>(null);
    useEffect(() => {
        if (!persistenceKey || !isHydratedRef.current) { unsavedRef.current = null; return; }
        unsavedRef.current = () => {
            unsavedRef.current = null;
            if (!contextAlive()) return;
            const payload: PersistedPayload = {
                version: 1,
                chats: savedChats.map(({ key, time, html, nickname, text, badges, tabs }) => ({ key, time, html, nickname, text, badges, tabs })),
            };
            void saveWithEviction(persistenceKey, payload, adapter.chatOrder);
        };
        if (persistTimerRef.current !== null) return;
        persistTimerRef.current = window.setTimeout(() => {
            persistTimerRef.current = null;
            unsavedRef.current?.();
        }, PERSIST_INTERVAL_MS);
    }, [savedChats, persistenceKey]);
    // 채널을 떠나거나 창이 내려갈 때는 기다리지 않고 저장한다. persistenceKey로 하면 안 된다. 채팅 유지를 끌 때도
    // 바뀌는데, 그때는 background가 저장된 채팅을 모두 지우므로 저장하면 지운 채팅이 되살아난다.
    useEffect(() => () => unsavedRef.current?.(), [channelId]);
    useEffect(() => () => {
        if (persistTimerRef.current !== null) {
            window.clearTimeout(persistTimerRef.current);
            persistTimerRef.current = null;
        }
    }, [persistenceKey]);

    const addChat = useCallback(({ clone, key, time, prevKey, nickname, text, badges, tabs, channel = null }: PassedChat) => {
        // 확장과 끊긴 뒤(업데이트로 새 스크립트가 오는 중)엔 창을 건드리지 않는다. 다시 그리다 확장 API가
        // 던지면 React가 창을 통째로 내리고, 새 스크립트가 넘겨받을 채팅(salvage.ts)이 사라진다.
        if (!contextAlive()) return;
        const from = channel ?? adapter.getCurrentChannelId();
        setSavedChats(prev => {
            // dedupe: 같은 세션은 key로(안정적인 React key 또는 동일 채팅 재발화 방지).
            // cross-session backfill은 time과 작성자로(서버 timestamp — 같은 채팅엔 같은 값).
            // time-dedupe는 persistence 켜진 어댑터에서만 의미 있음 (storage에서 load한
            // restored 채팅 vs 라이브로 다시 들어오는 같은 채팅 매칭). persistence 미지원
            // 어댑터(Twitch)는 inject가 CHAT_ATTR.TIME을 안 붙여 time=0으로 전부 들어오는데,
            // 이때 time-dedupe를 켜면 두 번째 채팅부터 첫 채팅과 매치되어 모두 drop됨.
            if (prev.some(c => c.key === key)) return prev;
            if (adapter.supportsChatPersistence && prev.some(c => c.time === time && sameAuthor(c.key, key))) return prev;

            // 삽입 위치는 host DOM에서의 prevSibling을 기준으로 결정.
            // - prevKey === null     → host DOM 맨 앞 → newest-top은 buffer 맨 앞, newest-bottom은 맨 끝.
            // - prevKey가 buffer에 존재 → 그 chat 바로 뒤에 splice insert.
            // - prevKey가 buffer에 없음  → chatOrder 기본값(newest-top=prepend, oldest-top=append).
            //
            // time/sort 안 씀. chzzk의 time이 도착 순서와 어긋나는 경우 있어 신뢰 불가.
            // host DOM 순서는 항상 진실이므로 그걸 미러링.
            // 기존 buffer 요소의 순서는 절대 변경 안 함 — 새 chat의 자리만 찾아 splice.
            const newEntry: SavedChat = { key, time, html: clone.outerHTML, restored: false, nickname, text, badges, channel: from, ...(tabs ? { tabs } : {}) };
            let next: SavedChat[];
            if (prevKey === null) {
                // newest-bottom(twitch)에서 null은 "앞에 key 달린 형제가 없음"이다 — 처음 들어온
                // 채팅이거나 매니저가 채팅창을 비운 직후. 둘 다 새 채팅이라 끝(최신 쪽)에 붙인다.
                // 맨 앞에 넣으면 순서가 뒤집히고, 개수가 꽉 찼을 땐 아래 트림이 방금 넣은 걸 바로 지운다.
                next = adapter.chatOrder === 'newest-top' ? [newEntry, ...prev] : [...prev, newEntry];
            } else {
                const idx = prev.findIndex(c => c.key === prevKey);
                if (idx === -1) {
                    // prevKey가 buffer에 없을 때만 time으로 위치 추정 fallback.
                    // 단순 prepend/append fallback은 chat이 newer/older인지 모르고 추측 →
                    // chronologically 잘못된 위치에 박혀 후속 chain이 어긋남.
                    // time 비교는 fallback에서만 — AFTER_PREV 일반 케이스엔 영향 X.
                    // 따라서 chzzk time jitter로 인한 stuck-chat 재발 없음.
                    const i = adapter.chatOrder === 'newest-top'
                        ? prev.findIndex(c => c.time < time)
                        : prev.findIndex(c => c.time > time);
                    const insertIdx = i === -1 ? prev.length : i;
                    next = [...prev.slice(0, insertIdx), newEntry, ...prev.slice(insertIdx)];
                } else {
                    next = [...prev.slice(0, idx + 1), newEntry, ...prev.slice(idx + 1)];
                }
            }

            // capture 모드 동안엔 trim 일시 정지 — 사용자가 보고 있는 채팅이 사라지지
            // 않도록. capture 모드 해제 시 별도 useEffect에서 한 번에 trim.
            if (captureRef.current?.captureMode) return next;
            return trimChats(next, maxChatsRef.current, adapter.chatOrder, firstTabRef.current);
        });
    }, [adapter]);

    /**
     * 이미 들어간 채팅의 내용을 교체한다 (위치·key·time은 그대로). 소켓 모드에서 채팅이
     * 나중에 블라인드되거나 해제될 때 쓴다. 없는 key면 아무것도 안 한다 — trim으로 이미
     * 빠졌거나 필터를 통과하지 않은 채팅이다. 저장(persistence)은 savedChats 변경으로 따라간다.
     */
    const updateChat = useCallback((update: ChatUpdate) => {
        if (!contextAlive()) return;
        const { key } = update;
        if ('blind' in update) blindsRef.current.set(key, update.blind);
        setSavedChats(prev => {
            const idx = prev.findIndex(c => c.key === key || idOf(c.key) === key);
            if (idx === -1) return prev;
            const old = prev[idx];
            const chat = 'blind' in update ? blindChat(old, update.blind) : { ...old, html: update.clone.outerHTML, text: update.text };
            if (chat === old) return prev;
            const next = [...prev];
            next[idx] = chat;
            return next;
        });
    }, []);

    /** 들어 있는 채팅을 다시 그린다(템플릿이 바뀌었을 때). draw가 null을 주는 채팅은 그대로 둔다 */
    const redraw = useCallback((draw: (key: string) => HTMLElement | null) => {
        if (!contextAlive()) return;
        setSavedChats(prev => {
            let changed = false;
            const next = prev.map(c => {
                const html = draw(c.key)?.outerHTML;
                if (html === undefined || html === c.html) return c;
                changed = true;
                return { ...c, html };
            });
            return changed ? next : prev;
        });
    }, []);

    const clear = useCallback(() => {
        setSavedChats([]);
        // persisted storage도 즉시 비움 — 디바운스된 save가 결국 빈 payload를 쓰겠지만
        // 사용자가 "초기화" 클릭 직후 새로고침해도 깨끗해야 함.
        if (persistenceKey) {
            void removeChatHistory(persistenceKey).catch(() => {});
        }
        emitPreviewCleared();
    }, [persistenceKey]);

    // 렌더용 ReactElement 매핑. 다른 탭 채팅도 숨긴 채로 그린다 — 확장 업데이트 때 새 창은 화면의 옛 창에서
    // 채팅을 떠 오는데(salvage.ts), 채팅 유지를 끈 사용자는 그 밖에 넘길 길이 없다. 탭마다 한도가 있어
    // 그리는 양은 한도 × 탭 수를 넘지 않는다. SavedChat.html을 DOMPurify로 sanitize 후
    // DOM Element로 환원 → 캡쳐 클래스 부여 → convertToJSX.
    // 채팅 하나가 들어올 때마다 전부 다시 만들면 1000개 창에서 초당 수만 번 파싱한다 — 같은 SavedChat
    // (updateChat은 새 객체로 바꾼다)과 같은 캡쳐 상태면 지난번 결과를 그대로 쓴다.
    const renderCacheRef = useRef(new Map<string, { chat: SavedChat; mode: boolean; selected: boolean; hidden: boolean; blocked: boolean; known: boolean; el: React.ReactElement }>());
    const chats = useMemo(() => {
        const prevCache = renderCacheRef.current;
        const nextCache = new Map<string, { chat: SavedChat; mode: boolean; selected: boolean; hidden: boolean; blocked: boolean; known: boolean; el: React.ReactElement }>();
        const mode = !!capture?.captureMode;
        const known = blockedUids !== null;
        const out = savedChats.map(c => {
            const hidden = activeTab !== undefined && !tabsOf(c, firstTab).includes(activeTab);
            const selected = !hidden && !!capture?.selectedKeys.has(c.key);
            // 차단 목록을 아직 모르면 저장된 모양 그대로
            const blocked = isBlocked(c.key);
            const hit = prevCache.get(c.key);
            if (hit && hit.chat === c && hit.mode === mode && hit.selected === selected && hit.hidden === hidden && hit.blocked === blocked && hit.known === known) {
                nextCache.set(c.key, hit);
                return hit.el;
            }
            const sanitized = DOMPurify.sanitize(known ? coverBlocked(c.html, c.nickname, blocked) : c.html);
            const wrapper = document.createElement('div');
            wrapper.innerHTML = sanitized;
            const node = wrapper.firstElementChild as HTMLElement | null;
            if (node) {
                // 클릭 선택과 캡처는 이 속성으로 채팅을 찾는다. 소켓 채팅을 치지직 원본 모양으로 그리면
                // 원본의 key(끝에 UUID가 붙는다)가 남아 c.key와 달랐다 — 선택 표시가 안 붙고 전체 선택은 캡처되지 않았다.
                node.setAttribute(CHAT_ATTR.KEY, c.key);
                if (c.tabs) node.setAttribute(CHAT_ATTR.TABS, JSON.stringify(c.tabs));
                // 숨김은 Local.css 규칙이 맡는다(인라인 !important는 JSX로 바꾸며 떨어진다)
                if (hidden) node.setAttribute(CHAT_ATTR.TAB_HIDDEN, '');
                if (mode) node.classList.add(CAPTURE_MODE_CLASS);
                if (selected) node.classList.add(CAPTURE_SELECTED_CLASS);
                // 창을 바꿀 때 새 창이 읽는다(salvage.ts)
                if (c.channel) node.setAttribute(CHAT_ATTR.FROM, c.channel);
                // 저장해 둔 채팅은 hover 때 채널을 보인다(디버그용)
                if (c.restored && c.channel) node.setAttribute('title', uiMessage('chatSourceRestored', [c.channel]));
            }
            const content = node ? convertToJSX(node) : null;
            const el = React.createElement(
                ChatWrapper,
                { key: c.key, time: c.time, restored: c.restored },
                content,
            );
            nextCache.set(c.key, { chat: c, mode, selected, hidden, blocked, known, el });
            return el;
        });
        renderCacheRef.current = nextCache;
        return out;
    }, [savedChats, blockedUids, activeTab, firstTab, capture?.captureMode, capture?.selectedKeys]);

    // 밖(캡처 선택 등)에는 보이는 채팅만 — 다른 탭 채팅이 '전체 선택'에 끼지 않게
    return { chats, addChat, updateChat, redraw, clear, savedChats: viewChats };
}
