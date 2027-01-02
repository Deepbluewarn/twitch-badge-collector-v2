import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import DOMPurify from "dompurify";
import type { PlatformAdapter } from "@/platform";
import { convertToJSX } from "@/utils/converter";
import { tabsOf, type CollectedList, type SavedChat } from "@/collect/collected-list";
import { cleanbotText, coverBlocked, isCovered, revealCleanbot } from "@/render/chat-cover";
import { contextAlive, uiMessage } from "@/utils/extension-api";
import { CHAT_ATTR, TBC_PAGE_STATE_REQUEST, TBC_SOCKET_CHAT_ACTION, type TbcSocketChatMessage } from "@/interfaces/chat-attributes";
import { socketIdFromHostKey, uidOfChatId } from "@/platform/chzzk-chat-id";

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

/** 수집 창 탭 보기. 없으면 탭 구분 없이 모두 보인다 */
export interface TabView {
    /** 보이는 탭 */
    active: string;
    /** tabs가 없는 채팅이 속한 탭 */
    first: string;
    /** 지금 있는 탭 모두. 지운 탭에만 걸렸던 채팅은 목록에 남아 있어도(탭 삭제를 되돌리면 다시 보인다) 없는 것으로 친다 */
    ids?: string[];
}

/** 막대 미리보기에 보일 최신 채팅 */
export interface LatestChat {
    nickname: string;
    text: string;
    badges: string[];
    time: number;
    /** 본문이 가려진 채팅 */
    covered?: boolean;
    /** 새로 온 채팅이 아니다. 앞서 보낸 채팅을 지금 모양으로 다시 보냈거나 보이는 탭을 바꿨다. 새 채팅으로 세지 않는다 */
    again?: boolean;
}
/** 다른 탭에는 채팅이 있고 보이는 탭만 비었다. 막대는 내용만 비우고 남긴다(숨기면 팝오버를 열어 다른 탭을 고를 수 없다) */
export const TAB_EMPTY = 'tab-empty';
/** null이면 채팅이 하나도 없다 */
export type BarPreview = LatestChat | typeof TAB_EMPTY | null;

interface CaptureViewState {
    captureMode: boolean;
    selectedKeys: Set<string>;
}

/** 수집 목록(src/collect/)을 구독해 수집 창에 그릴 모양으로 만든다. 목록을 바꾸지 않는다. showCleanbot은 클린봇이 접은 원문을 펴서 그릴지. onLatest는 막대가 있는 표시 방식(팝오버)만 준다 */
export default function usePaneChats(list: CollectedList, adapter: PlatformAdapter, capture?: CaptureViewState, tabView?: TabView, showCleanbot = false, onLatest?: (latest: BarPreview) => void) {
    const savedChats = useSyncExternalStore(list.subscribe, list.chats);
    const firstTab = tabView?.first ?? '';
    /** 로그인한 시청자가 차단한 사용자. null = 아직 모름(접지도 펴지도 않는다). 저장된 채팅은 그대로 두고 그릴 때만 접는다 */
    const [blockedUids, setBlockedUids] = useState<Set<string> | null>(null);
    useEffect(() => {
        const onMessage = (e: MessageEvent) => {
            const msg = e.data as TbcSocketChatMessage | undefined;
            if (e.source !== window || msg?.action !== TBC_SOCKET_CHAT_ACTION || msg.kind !== 'block-list' || !contextAlive()) return;
            setBlockedUids(prev => prev && prev.size === msg.uids.length && msg.uids.every(u => prev.has(u)) ? prev : new Set(msg.uids));
        };
        window.addEventListener('message', onMessage);
        // 차단 목록은 페이지를 열 때 한 번만 온다. 창은 그 뒤에 뜨므로 기억해 둔 목록을 달라고 한다
        if (adapter.type === 'chzzk') window.postMessage({ action: TBC_PAGE_STATE_REQUEST }, '*');
        return () => window.removeEventListener('message', onMessage);
    }, []);
    /** 지금 설정대로 보일 HTML */
    const htmlOf = (c: SavedChat) => showCleanbot ? revealCleanbot(c.html) : c.html;
    const isBlocked = ({ key, allowed }: SavedChat) => {
        // 호스트가 그려 준 채팅은 시청자가 볼 권한이 있는 것이다(매니저, 스트리머)
        const id = blockedUids?.size && !allowed ? socketIdFromHostKey(key) : null;
        return !!id && blockedUids!.has(uidOfChatId(id));
    };

    // 막대 미리보기. 목록의 최신 채팅에서 만든다
    // 탭을 쓰면 보이는 탭의 채팅만 — 막대 미리보기도 수집 창과 같은 것을 보인다
    const activeTab = tabView?.active;
    const viewChats = useMemo(() => activeTab === undefined
        ? savedChats
        : savedChats.filter(c => tabsOf(c, firstTab).includes(activeTab)), [savedChats, activeTab, firstTab]);
    const tabIds = tabView?.ids;
    const hasChats = useMemo(() => tabIds ? savedChats.some(c => tabsOf(c, firstTab).some(id => tabIds.includes(id))) : savedChats.length > 0, [savedChats, tabIds, firstTab]);
    // 부르는 쪽이 새로 그릴 때마다 다시 보내지 않게, 의존성에 넣지 않고 최신 것을 부른다
    const onLatestRef = useRef(onLatest);
    onLatestRef.current = onLatest;
    const prevLatestKeyRef = useRef<string | null | undefined>(undefined);
    const latestTabRef = useRef(activeTab);
    useEffect(() => {
        const switched = latestTabRef.current !== activeTab;
        latestTabRef.current = activeTab;
        const latest = adapter.chatOrder === 'newest-top'
            ? viewChats[0]
            : viewChats[viewChats.length - 1];
        if (!latest) {
            // 앞서 보낸 채팅이 막대에 남지 않게 비운다
            if (hasChats) onLatestRef.current?.(TAB_EMPTY);
            else if (prevLatestKeyRef.current !== null) onLatestRef.current?.(null);
            // 보이는 탭만 비었으면 '모두 비움'을 아직 보내지 않은 것이다. 다음에 모두 비면 보낸다
            prevLatestKeyRef.current = hasChats ? undefined : null;
            return;
        }
        // 나중에 가려진 채팅은 막대에서도 본문을 지운다
        const covered = isBlocked(latest) || isCovered(htmlOf(latest));
        const text = covered ? '' : latest.text || cleanbotText(latest.html);
        const shown = `${latest.key}|${covered}|${text}`;
        if (prevLatestKeyRef.current === shown) return;
        // 같은 채팅을 가려진 모양으로 다시 보내는 것이다. 막대가 새 채팅으로 세지 않게 적는다
        // 탭을 바꿔 최신 채팅이 달라진 것도 새 채팅이 아니다
        const again = switched || !!prevLatestKeyRef.current?.startsWith(`${latest.key}|`);
        prevLatestKeyRef.current = shown;
        onLatestRef.current?.({ nickname: latest.nickname, text, badges: latest.badges ?? [], time: latest.time, ...(covered ? { covered } : {}), ...(again ? { again } : {}) });
    }, [viewChats, hasChats, adapter.chatOrder, blockedUids, showCleanbot]);

    // 수집 목록의 html은 걸러 내기 전의 것이다. 목록을 화면에 그리는 곳은 여기뿐이고, 다른 곳에서 그리려면 똑같이 DOMPurify를 거친다.
    // 렌더용 ReactElement 매핑. 다른 탭 채팅도 숨긴 채로 그린다 — 확장 업데이트 때 새 창은 화면의 옛 창에서
    // 채팅을 떠 오는데(salvage.ts), 채팅 유지를 끈 사용자는 그 밖에 넘길 길이 없다. 탭마다 한도가 있어
    // 그리는 양은 한도 × 탭 수를 넘지 않는다. SavedChat.html을 DOMPurify로 sanitize 후
    // DOM Element로 환원 → 캡쳐 클래스 부여 → convertToJSX.
    // 채팅 하나가 들어올 때마다 전부 다시 만들면 1000개 창에서 초당 수만 번 파싱한다 — 같은 SavedChat
    // (updateChat은 새 객체로 바꾼다)과 같은 캡쳐 상태면 지난번 결과를 그대로 쓴다.
    const renderCacheRef = useRef(new Map<string, { chat: SavedChat; mode: boolean; selected: boolean; hidden: boolean; blocked: boolean; known: boolean; show: boolean; el: React.ReactElement }>());
    const chats = useMemo(() => {
        const prevCache = renderCacheRef.current;
        const nextCache = new Map<string, { chat: SavedChat; mode: boolean; selected: boolean; hidden: boolean; blocked: boolean; known: boolean; show: boolean; el: React.ReactElement }>();
        const mode = !!capture?.captureMode;
        const known = blockedUids !== null;
        const out = savedChats.map(c => {
            const hidden = activeTab !== undefined && !tabsOf(c, firstTab).includes(activeTab);
            const selected = !hidden && !!capture?.selectedKeys.has(c.key);
            // 차단 목록을 아직 모르면 저장된 모양 그대로
            const blocked = isBlocked(c);
            const hit = prevCache.get(c.key);
            if (hit && hit.chat === c && hit.mode === mode && hit.selected === selected && hit.hidden === hidden && hit.blocked === blocked && hit.known === known && hit.show === showCleanbot) {
                nextCache.set(c.key, hit);
                return hit.el;
            }
            const sanitized = DOMPurify.sanitize(known ? coverBlocked(htmlOf(c), c.nickname, blocked) : htmlOf(c));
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
            nextCache.set(c.key, { chat: c, mode, selected, hidden, blocked, known, show: showCleanbot, el });
            return el;
        });
        renderCacheRef.current = nextCache;
        return out;
    }, [savedChats, blockedUids, showCleanbot, activeTab, firstTab, capture?.captureMode, capture?.selectedKeys]);

    // 밖(캡처 선택 등)에는 보이는 채팅만 준다. 다른 탭 채팅이 '전체 선택'에 끼지 않게
    return { chats, savedChats: viewChats };
}
