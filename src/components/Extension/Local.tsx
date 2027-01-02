import { whileConnected } from '@/utils/extension-api';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useGlobalSettingContext } from "@/context/GlobalSetting";
import useFilterGroup from "@/hooks/useFilterGroup";
import { ensureStyleFont, styleCss, useStoredStyleState } from "@/render/chzzk-style";
import usePaneChats, { type BarPreview } from "@/hooks/usePaneChats";
import type { CollectedList } from "@/collect/collected-list";
import { addStorageUpdateListener } from "@/utils/utils-browser";
import { SettingInterface } from "@/interfaces/setting";
import { PlatformAdapter } from "@/platform";
import { Logger } from "@/utils/logger";
import { captureChats } from "@/utils/captureChat";
import chzzkCss from "@/entrypoints/chzzk.content/style.css?inline";
import chatCss from "@/render/chzzk-chat.css?inline";
import twitchCss from "@/entrypoints/twitch.content/style.css?inline";
import { CHAT_ATTR, cloneListId } from "@/interfaces/chat-attributes";
import { markUsage } from "@/telemetry/usage-mark";

import useActiveTab from "@/hooks/useActiveTab";
import { activeTabOf, visibleTabs } from "@/filter/tabs";
import { CollectTabPicker } from "./CollectTabPicker";
import { PartBoundary } from "./PartBoundary";
import { CaptureBar, JumpToBottomButton } from "./PaneButtons";

import { jumpFrom, jumpRowOf } from "@/content-scripts/base/jump-to-original";
import { filterChannelOf, onFilterChannel } from "@/content-scripts/base/filter-channel";

import "./Local.css";

// 수집 창. 채팅을 받고 판정하는 일은 창 밖(src/collect/)에서 하고, 여기서는 수집 목록을 그린다.
export default function Local({
    type, adapter, list, onLatest,
}: {
    type: SettingInterface['platform'],
    adapter: PlatformAdapter,
    list: CollectedList,
    onLatest?: (latest: BarPreview) => void,
}) {
    const { globalSetting } = useGlobalSettingContext();
    const { filterGroup, tabs, loaded } = useFilterGroup(type);
    const { active, setActive } = useActiveTab();
    const containerRef = useRef<HTMLDivElement>(null);
    // 채널을 지정한 필터와 비교할 채널. 다시보기는 영상 정보가 와야 안다
    const filterChannel = useSyncExternalStore(onFilterChannel, () => filterChannelOf(adapter));

    // 캡쳐 모드: 사용자가 채팅을 클릭으로 선택 → 한 번에 PNG 다운로드.
    const [captureMode, setCaptureMode] = useState(false);
    const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
    const [capturing, setCapturing] = useState(false);
    // shift+click 범위 선택용 anchor — 마지막 단일 클릭한 채팅 key. 캡쳐 모드 OFF 시 reset.
    const anchorKeyRef = useRef<string | null>(null);
    // 직전 shift+클릭으로 만든 range — 새 shift+클릭 시 이 범위만 재계산(축소/확장).
    // 단일 클릭으로 추가한 항목은 보존 (Explorer의 ctrl+click 보존 동작과 동일).
    const lastRangeKeysRef = useRef<Set<string>>(new Set());
    const captureView = useMemo(() => ({ captureMode, selectedKeys }), [captureMode, selectedKeys]);

    // 수집 창 탭: 팝업에서 고른 탭의 채팅만 보인다. 이 채널에 쓰이지 않는 탭은 고를 수 없어 첫 탭으로.
    const shownTabs = useMemo(() => visibleTabs(tabs, filterGroup, type, filterChannel), [tabs, filterGroup, type, filterChannel]);
    const activeTab = useMemo(() => activeTabOf(shownTabs, active, tabs, filterGroup), [shownTabs, active, tabs, filterGroup]);
    // 탭이 하나여도 넘긴다. 넘기지 않으면 지운 탭의 채팅까지 보인다. 탭 목록을 읽기 전이거나 읽지 못했으면 모두 보인다
    const tabView = useMemo(() => loaded ? { active: activeTab.id, first: tabs[0].id, ids: tabs.map(tab => tab.id) } : undefined, [loaded, tabs, activeTab.id]);

    const { chats, savedChats } = usePaneChats(list, adapter, captureView, tabView, globalSetting.chzzkCleanbot === 'show', onLatest);
    // 고르는 동안에는 목록을 자르지 않는다. 창이 내려가면 고르기도 끝난다
    useEffect(() => {
        list.hold(captureMode);
        return () => list.hold(false);
    }, [list, captureMode]);

    // savedChats 트림으로 사라진 키를 selectedKeys에서 제거 — 카운트가 실제 선택된
    // 가시 채팅 수와 일치하도록.
    useEffect(() => {
        if (selectedKeys.size === 0) return;
        const aliveKeys = new Set(savedChats.map(c => c.key));
        let changed = false;
        const next = new Set<string>();
        selectedKeys.forEach(k => {
            if (aliveKeys.has(k)) next.add(k);
            else changed = true;
        });
        if (changed) setSelectedKeys(next);
    }, [savedChats]);

    // 스타일 설정 — 사용자 템플릿일 때만 채팅 목록에 건다 (원본 복제엔 tbc-chat-*가 없다).
    const { style: templateStyle } = useStoredStyleState();
    const styled = type === 'chzzk' && globalSetting.chzzkCustomTemplate === 'on';
    const styledCss = useMemo(() => styled ? styleCss(templateStyle) : null, [styled, templateStyle]);
    useEffect(() => { if (styled) ensureStyleFont(templateStyle); }, [styled, templateStyle]);
    useEffect(() => { markUsage(type); if (adapter.getPageMode() === 'video') markUsage('vod'); }, [type, adapter]);

    // 캡쳐 모드 OFF로 전환되면 선택 + anchor + range 초기화.
    useEffect(() => {
        if (!captureMode) {
            anchorKeyRef.current = null;
            lastRangeKeysRef.current = new Set();
            if (selectedKeys.size > 0) setSelectedKeys(new Set());
        }
    }, [captureMode]);

    // popup → content script 메시지: 캡쳐 시작. 비우기는 창 밖(src/collect/session.ts)에서 받는다.
    // FAB 제거하면서 외부 트리거 path 필요 (popup에서 sendMessage).
    useEffect(() => {
        const listener = (msg: any) => {
            if (msg?.type === 'tbc-start-capture') {
                setCaptureMode(true);
                return Promise.resolve({ ok: true });
            }
        };
        // 방송을 옮기면 다시 거는데, 업데이트의 빈틈에서 옮기면 여기서 예외가 나 수집 창이 내려갔다
        whileConnected(() => browser.runtime.onMessage.addListener(listener));
        return () => { whileConnected(() => browser.runtime.onMessage.removeListener(listener)); };
    }, []);

    // 1분 inactivity 시 capture 모드 자동 해제.
    // 활동 = 채팅 선택 변경 (selectedKeys ref 변화). 진입 직후에도 1분 카운트 시작.
    // 해제하면 수집 목록이 그동안 쌓인 초과분을 자른다.
    useEffect(() => {
        if (!captureMode) return;
        const timer = window.setTimeout(() => {
            setCaptureMode(false);
        }, 60_000);
        return () => window.clearTimeout(timer);
    }, [captureMode, selectedKeys]);

    // 채팅 클릭 → 선택 토글. 캡쳐 모드일 때만 활성, 그 외엔 host page link 동작 보존.
    // shift+클릭: anchor부터 현재까지 범위 add-select (해제 X). anchor 없으면 단일 클릭으로 처리.
    const onChatClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        const target = e.target as HTMLElement;
        if (!captureMode) {
            const row = globalSetting.jumpToOriginal === 'on' ? jumpRowOf(target) : null;
            if (row) void jumpFrom(type, row);
            return;
        }
        const node = target.closest(`[${CHAT_ATTR.KEY}]`) as HTMLElement | null;
        if (!node) return;
        const key = node.getAttribute(CHAT_ATTR.KEY);
        if (!key) return;
        e.preventDefault();
        e.stopPropagation();

        if (e.shiftKey && anchorKeyRef.current && anchorKeyRef.current !== key) {
            const allKeys = savedChats.map(c => c.key);
            const anchorIdx = allKeys.indexOf(anchorKeyRef.current);
            const currentIdx = allKeys.indexOf(key);
            if (anchorIdx === -1 || currentIdx === -1) {
                // anchor가 트림돼 사라진 경우 단일 클릭으로 fallback.
                anchorKeyRef.current = key;
                lastRangeKeysRef.current = new Set();
                setSelectedKeys(prev => {
                    const next = new Set(prev);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                });
                return;
            }
            const [from, to] = anchorIdx < currentIdx ? [anchorIdx, currentIdx] : [currentIdx, anchorIdx];
            const newRange = new Set(allKeys.slice(from, to + 1));
            const prevRange = lastRangeKeysRef.current;
            setSelectedKeys(prev => {
                const next = new Set(prev);
                // 이전 range 중 새 range에 없는 것 제거 (축소 처리)
                prevRange.forEach(k => { if (!newRange.has(k)) next.delete(k); });
                // 새 range 추가
                newRange.forEach(k => next.add(k));
                return next;
            });
            lastRangeKeysRef.current = newRange;
            // anchor는 갱신 X — 범위 재계산 반복 가능.
            return;
        }

        anchorKeyRef.current = key;
        lastRangeKeysRef.current = new Set();
        setSelectedKeys(prev => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    }, [captureMode, savedChats, globalSetting.jumpToOriginal, type]);

    const onSelectAllClick = useCallback(() => {
        const allKeys = savedChats.map(c => c.key);
        const allSelected = allKeys.length > 0 && allKeys.every(k => selectedKeys.has(k));
        setSelectedKeys(allSelected ? new Set() : new Set(allKeys));
    }, [savedChats, selectedKeys]);

    const onCaptureClick = useCallback(async () => {
        if (selectedKeys.size === 0 || capturing) return;
        const visibleContainer = containerRef.current?.querySelector<HTMLDivElement>(
            `#${cloneListId(type)}`
        );
        if (!visibleContainer) return;

        setCapturing(true);
        try {
            // host(chzzk)는 라이트/다크 테마 따라 배경색이 바뀜. 컨테이너 또는 조상
            // element의 첫 non-transparent bg를 캡쳐 배경으로 사용. 하드코딩된 dark
            // fallback은 라이트 테마에서 어색.
            let bgEl: HTMLElement | null = visibleContainer;
            let bg = '';
            while (bgEl) {
                const c = window.getComputedStyle(bgEl).backgroundColor;
                if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') {
                    bg = c;
                    break;
                }
                bgEl = bgEl.parentElement;
            }
            await captureChats({
                container: visibleContainer,
                selectedKeys,
                keyAttr: CHAT_ATTR.KEY,
                filename: `tbcv2-chats-${type}-${Date.now()}.png`,
                backgroundColor: bg || undefined,
                extraCss: type === 'chzzk' ? chzzkCss + chatCss : twitchCss,
            });
            setCaptureMode(false);
        } catch (err) {
            Logger('Local', `capture failed: ${err}`);
        } finally {
            setCapturing(false);
        }
    }, [selectedKeys, capturing, type]);

    /**
     * 자동 스크롤 — Sentinel + IntersectionObserver + ResizeObserver 패턴.
     *
     * 동작:
     *  1. 채팅 visual 바닥에 invisible sentinel <div>를 둠
     *     - 두 플랫폼 모두 chats 뒤에 → DOM 마지막 자식 = 시각 바닥
     *  2. IntersectionObserver: sentinel 보이면 followingRef=true (사용자가 바닥 근처 보고 있음)
     *  3. ResizeObserver: 채팅 영역 크기 변할 때마다 (chat 추가 + 이미지 늦게 로드 둘 다 catch)
     *     followingRef true면 수집 창을 다시 바닥으로 스크롤
     *
     * 이미지 lazy load + React commit/paint timing race 모두 한번에 해결.
     */
    const sentinelRef = useRef<HTMLDivElement>(null);
    const followingRef = useRef(true);
    // "맨 아래로"를 눌러 부드럽게 내려가는 중. 그사이 채팅이 오면 바닥이 멀어져 도중에 멈추므로 바로 바닥에 붙인다
    const jumpingRef = useRef(false);
    const [showJumpToBottom, setShowJumpToBottom] = useState(false);
    const [hovered, setHovered] = useState(false);
    // chzzk 라이트/다크 테마 자동 대응 — container 배경색 읽어 FAB 색 계산.
    // hover 시점에 한 번 읽으면 충분 (테마 자주 안 바뀜).
    const [jumpFabColors, setJumpFabColors] = useState({ bg: 'rgba(127,127,127,0.25)', fg: 'rgba(255,255,255,0.7)' });
    useEffect(() => {
        if (!hovered) return;
        let el: HTMLElement | null = containerRef.current;
        while (el) {
            const c = window.getComputedStyle(el).backgroundColor;
            const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            if (m && c !== 'rgba(0, 0, 0, 0)') {
                const r = +m[1], g = +m[2], b = +m[3];
                const lum = 0.299 * r + 0.587 * g + 0.114 * b; // perceived brightness
                const dark = lum < 128;
                // 다크 배경: 약간 밝게 (흰색 alpha 8%), 라이트 배경: 약간 어둡게 (검정 alpha 8%).
                setJumpFabColors({
                    bg: dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
                    fg: dark ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.6)',
                });
                break;
            }
            el = el.parentElement;
        }
    }, [hovered]);

    const updateFollowingFromScroll = useCallback((scrollEl: HTMLElement) => {
        // 스크롤 위치 기반 fallback. column-reverse(chzzk)는 scrollTop이 음수/0 근처가 바닥이라
        // Math.abs로 처리. tolerance 5px.
        const distFromBottom = adapter.chatOrder === 'newest-top'
            ? Math.abs(scrollEl.scrollTop)  // column-reverse: 0이 바닥
            : scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
        const atBottom = distFromBottom <= 5;
        followingRef.current = atBottom;
        if (atBottom) jumpingRef.current = false;
        setShowJumpToBottom(!atBottom);
    }, [adapter.chatOrder]);

    // 수집 창만 스크롤한다. scrollIntoView는 바깥 상자까지 스크롤해, 트위치 정보 탭처럼 채팅 열을
    // overflow: hidden 상자 밖에 숨겨 둔 페이지에서는 그 상자가 가로로 밀려 채팅 열이 드러난다.
    // newest-top(chzzk, column-reverse)은 scrollTop 0이 바닥.
    const scrollCloneToBottom = useCallback((el: HTMLElement, behavior: ScrollBehavior) => {
        el.scrollTo({ top: adapter.chatOrder === 'newest-top' ? 0 : el.scrollHeight, behavior });
    }, [adapter.chatOrder]);

    useEffect(() => {
        const sentinel = sentinelRef.current;
        if (!sentinel) return;
        const cloneEl = containerRef.current?.querySelector<HTMLElement>(`#${cloneListId(type)}`);
        if (!cloneEl) return;

        // 1차: IntersectionObserver — sentinel 가시성으로 follow 판정.
        const io = new IntersectionObserver(([entry]) => {
            followingRef.current = entry.isIntersecting;
            setShowJumpToBottom(!entry.isIntersecting);
        }, { root: cloneEl, threshold: 0 });
        io.observe(sentinel);

        // 2차 fallback: scroll listener — IO가 0px sentinel 등 edge case에서 못 잡을 때 보강.
        const onScroll = () => updateFollowingFromScroll(cloneEl);
        cloneEl.addEventListener('scroll', onScroll, { passive: true });

        // 채팅 영역 크기 변화 (chat 추가 / 이미지·폰트 늦은 로드 등) 감지.
        // 사용자가 바닥에 있었으면 다시 바닥으로 끌어당김.
        const ro = new ResizeObserver(() => {
            if (followingRef.current) scrollCloneToBottom(cloneEl, 'instant');
        });
        ro.observe(cloneEl);

        // newest-bottom(twitch)은 위 ResizeObserver만으론 못 따라간다 — cloneEl은 높이가 고정이라
        // 채팅이 쌓여도 자기 크기가 안 바뀐다. 내용 변화(채팅 추가·교체)와 이미지 로드를 직접 본다.
        // newest-top(chzzk)은 column-reverse라 브라우저가 바닥을 유지해 주므로 손대지 않는다.
        // MutationObserver 콜백은 렌더링(IntersectionObserver 판정) 전에 돌아서, 밀려난 sentinel 때문에
        // following이 꺼지기 전에 바닥으로 붙인다.
        // "맨 아래로" 내려가는 중엔 두 플랫폼 모두 붙인다.
        const stickToBottom = () => {
            const follow = followingRef.current && adapter.chatOrder !== 'newest-top';
            if (follow || jumpingRef.current) scrollCloneToBottom(cloneEl, 'instant');
        };
        const mo = new MutationObserver(stickToBottom);
        mo.observe(sentinel.parentElement ?? cloneEl, { childList: true });
        // 내려가는 중에 사용자가 직접 움직이면 그만둔다
        const cancelJump = () => { jumpingRef.current = false; };
        const cancelOn = ['wheel', 'touchstart', 'pointerdown', 'scrollend'] as const;
        for (const ev of cancelOn) cloneEl.addEventListener(ev, cancelJump, { passive: true });
        if (adapter.chatOrder !== 'newest-top') {
            // load는 버블링하지 않아 capture로 받는다 (배지·이모트 이미지).
            cloneEl.addEventListener('load', stickToBottom, true);
        }

        return () => {
            io.disconnect();
            ro.disconnect();
            mo.disconnect();
            for (const ev of cancelOn) cloneEl.removeEventListener(ev, cancelJump);
            cloneEl.removeEventListener('scroll', onScroll);
            cloneEl.removeEventListener('load', stickToBottom, true);
        };
    }, [type, updateFollowingFromScroll, scrollCloneToBottom]);

    // 탭을 바꾸면 맨 아래에서 시작한다. 탭 전환은 줄의 숨김 속성만 바꿔 위의 감시가 불리지 않고, 앞 탭의 스크롤 위치는
    // 새 탭에서 뜻이 없다. 그리기 전에 옮겨야 IntersectionObserver가 바닥을 벗어났다고 보지 않는다
    const shownTab = tabView?.active;
    useLayoutEffect(() => {
        const cloneEl = containerRef.current?.querySelector<HTMLElement>(`#${cloneListId(type)}`);
        if (!cloneEl || shownTab === undefined) return;
        followingRef.current = true;
        jumpingRef.current = false;
        setShowJumpToBottom(false);
        scrollCloneToBottom(cloneEl, 'instant');
    }, [shownTab, type, scrollCloneToBottom]);

    const jumpToBottom = useCallback(() => {
        markUsage('jumpBottom');
        const cloneEl = containerRef.current?.querySelector<HTMLElement>(`#${cloneListId(type)}`);
        if (!cloneEl) return;
        jumpingRef.current = true;
        scrollCloneToBottom(cloneEl, 'smooth');
    }, [type, scrollCloneToBottom]);

    // chatTime 설정 토글 시 CSS 클래스 swap (rerender 없이 직접 DOM mutate).
    useEffect(() => {
        addStorageUpdateListener((key, newValue) => {
            if (key !== 'chatTime' || !containerRef.current) return;
            if (newValue === 'on') {
                containerRef.current.classList.remove('tbcv2_chatTime_off');
                containerRef.current.classList.add('tbcv2_chatTime_on');
            } else if (newValue === 'off') {
                containerRef.current.classList.remove('tbcv2_chatTime_on');
                containerRef.current.classList.add('tbcv2_chatTime_off');
            }
        });
    }, []);

    return (
        <div
            ref={containerRef}
            className={`tbcv2-local ${globalSetting.chatTime === 'on' ? 'tbcv2_chatTime_on' : 'tbcv2_chatTime_off'}${globalSetting.jumpToOriginal === 'on' ? ' tbcv2-jumpable' : ''}`}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
        >
            {globalSetting.collectTabPicker === 'on' && shownTabs.length > 1 && (
                <PartBoundary name="tabs"><CollectTabPicker type={type} tabs={shownTabs} value={activeTab} onPick={setActive} /></PartBoundary>
            )}
            <style>{`
                .tbcv2-capture-mode { cursor: pointer; user-select: none; -webkit-user-select: none; }
                .tbcv2-capture-mode:hover { outline: 1px dashed rgba(255,193,7,0.6); outline-offset: -1px; }
                .tbcv2-capture-selected { background-color: rgba(255,193,7,0.18) !important; outline: 2px solid #FFC107; outline-offset: -2px; }
            `}</style>
            {styledCss !== null && <style>{styledCss}</style>}

            <div
                id={cloneListId(type)}
                className={styledCss !== null ? 'tbc-styled' : undefined}
                onClick={onChatClick}
                style={{
                    marginTop: 0,
                    paddingTop: 0,
                    // capture 모드의 하단 액션 바(약 52px)에 가려지지 않도록 채팅 영역 height 축소.
                    // ResizeObserver가 변화를 감지해서 sentinel을 다시 시각 바닥으로 snap.
                    height: captureMode ? 'calc(100% - 52px)' : '100%',
                }}
            >
                {/* 채팅은 화면 순서(오래된 것이 앞)로 담고, sentinel은 그 뒤(시각 바닥)에 둔다.
                    치지직은 바깥이 column-reverse라 안쪽 상자에 담는다. 글자 선택과 복사는 DOM 순서를 따르므로
                    바깥에 바로 담으면 끈 방향과 반대로 선택된다(notes #31).
                    치지직 CSS는 목록의 마지막 줄(원본에선 가장 오래된 채팅)에 위 여백을 넣는다. sentinel이
                    마지막 자식이어야 그 여백이 최신 채팅에 붙지 않는다.
                    explicit 1px 높이 — 0px면 일부 브라우저에서 IntersectionObserver가 잘못 판정. */}
                {adapter.chatOrder === 'newest-top' ? (
                    <div className="tbcv2-rows" {...{ [CHAT_ATTR.OLDEST_FIRST]: '' }}>
                        {[...chats].reverse()}
                        <div ref={sentinelRef} aria-hidden="true" style={{ height: 1, flexShrink: 0 }} />
                    </div>
                ) : (
                    <>
                        {chats}
                        <div ref={sentinelRef} aria-hidden="true" style={{ height: 1, flexShrink: 0 }} />
                    </>
                )}
            </div>

            {/* "맨 아래로" FAB — 위로 스크롤한 상태 + hover일 때만 표시.
                hover 없이 항상 떠 있던 게 거슬린다는 피드백. 스크롤 자체가 hover 동반이므로
                discoverability 손실 없음. */}
            {showJumpToBottom && globalSetting.jumpToBottomButton !== 'off' && (
                <PartBoundary name="jump">
                    <JumpToBottomButton onClick={jumpToBottom} visible={hovered} bottom={captureMode ? 64 : 12} colors={jumpFabColors} />
                </PartBoundary>
            )}

            {/* 캡쳐 진입은 popup 버튼 → runtime.sendMessage('tbc-start-capture')로 트리거.
                FAB는 작은 화면에서 채팅 가린다는 피드백으로 제거. */}

            {/* 캡쳐 모드 — 하단 full-width 액션 바. 채팅 layout 보존 (overlay). */}
            {captureMode && (
                <PartBoundary name="capture" onFail={() => setCaptureMode(false)}>
                    <CaptureBar total={savedChats.length} selected={selectedKeys.size} capturing={capturing}
                        onCancel={() => setCaptureMode(false)} onSelectAll={onSelectAllClick} onCapture={onCaptureClick} />
                </PartBoundary>
            )}
        </div>
    );
}
