import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useGlobalSettingContext } from "@/context/GlobalSetting";
import useFilterGroup from "@/hooks/useFilterGroup";
import useChatStream, { TBC_VOD_REWOUND_EVENT } from "@/hooks/useChatStream";
import { useStoredTemplates } from "@/render/template-store";
import { ensureStyleFont, styleCss, useStoredStyleState } from "@/render/chzzk-style";
import { createArchiveRecorder, type ArchiveRecorder } from "@/archive/archive-recorder";
import useFilteredChatBuffer from "@/hooks/useFilteredChatBuffer";
import { findElement } from "@/utils/utils-common";
import { addStorageUpdateListener } from "@/utils/utils-browser";
import { SettingInterface } from "@/interfaces/setting";
import { maxChatsOf } from "@/reducer/setting";
import { PlatformAdapter } from "@/platform";
import { Logger } from "@/utils/logger";
import { captureChats } from "@/utils/captureChat";
import { CHAT_ATTR, cloneListId } from "@/interfaces/chat-attributes";
import { markUsage } from "@/telemetry/usage-mark";

import useActiveTab from "@/hooks/useActiveTab";
import { activeTabOf, visibleTabs } from "@/filter/tabs";
import { CollectTabPicker } from "./CollectTabPicker";
import { StyleAsk } from "../style-ask/StyleAsk";
import { isSocketRenderEnabled } from "@/content-scripts/chzzk/socket-mode";

import { jumpFrom, jumpRowOf } from "@/content-scripts/base/jump-to-original";

import "./Local.css";

// Container 안의 채팅 흐름:
//   useChatStream         — host page DOM 감시 + Adapter extract + filter + clone prep
//   useFilteredChatBuffer — 통과한 채팅을 정렬·트림된 JSX 배열로 보유
//   Local 본체            — 두 hook 조립 + 자동 스크롤 + chatTime CSS 토글 + VOD seek 클리어
export default function Local({
    type, videoSelector, adapter,
}: {
    type: SettingInterface['platform'],
    videoSelector?: string,
    adapter: PlatformAdapter,
}) {
    const { globalSetting, settingLoaded } = useGlobalSettingContext();
    const { checkFilter, filterGroup, tabs, loaded: filterLoaded } = useFilterGroup(type);
    const { active, setActive } = useActiveTab();
    const containerRef = useRef<HTMLDivElement>(null);
    const currentTimeRef = useRef<number>(0);
    // 저장값을 읽기 전에는 자르지 않는다. 기본값 100으로 자르면 표시 방식 전환이나 확장 업데이트 때 이어받은 채팅이
    // 사라진다. 읽고 나면 버퍼가 그 개수로 자른다
    const maxNumChats = settingLoaded === false ? Infinity : maxChatsOf(globalSetting.maximumNumberChats);

    // channelId를 React state로 관리 — SPA 채널 이동은 URL만 바꾸고 우리 트리를
    // remount 안 함. content-script가 tbc-channel-changed 발화 → 여기서 state
    // 갱신 → persistenceKey 변경 → useFilteredChatBuffer 재초기화 유도.
    const [channelId, setChannelId] = useState(adapter.getCurrentChannelId());
    useEffect(() => {
        const sync = () => setChannelId(adapter.getCurrentChannelId());
        window.addEventListener('tbc-channel-changed', sync);
        // 이벤트 유실 대비 안전망. content script의 두 감지 경로(background webNavigation
        // 메시지 / Chromium Navigation API)가 모두 놓치면 channelId가 옛 값에 머물고
        // 채널 이동 시 버퍼 clear가 아예 안 돈다. 값이 같으면 React가 bail out하므로
        // 비용은 문자열 비교 1회/초.
        const timer = window.setInterval(sync, 1000);
        return () => {
            window.removeEventListener('tbc-channel-changed', sync);
            window.clearInterval(timer);
        };
    }, [adapter]);

    // 채팅 유지: Adapter가 지원하고 라이브 모드 + 사용자 설정 on일 때만. 채널 단위 scope.
    // 설정을 읽기 전엔 정하지 않는다. 기본값(on)으로 불러오면 꺼 둔 사용자에게도 저장된 채팅이 복원된다
    const persistenceKey = (
        settingLoaded !== false
        && adapter.supportsChatPersistence
        && channelId
        && adapter.getPageMode() === 'live'
        && globalSetting.chatPersistence !== 'off'
    )
        ? `chatHistory:${type}:${channelId}:live`
        : undefined;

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
    const shownTabs = useMemo(() => visibleTabs(tabs, filterGroup, type, channelId), [tabs, filterGroup, type, channelId]);
    const activeTab = useMemo(() => activeTabOf(shownTabs, active, tabs, filterGroup), [shownTabs, active, tabs, filterGroup]);
    const tabView = useMemo(() => tabs.length > 1 ? { active: activeTab.id, first: tabs[0].id } : undefined, [tabs, activeTab.id]);

    const { chats, addChat, updateChat, redraw, clear, savedChats } = useFilteredChatBuffer(
        adapter, maxNumChats, channelId, persistenceKey, captureView, tabView,
    );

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

    // 캡쳐 중엔 새 채팅 추가를 pause. 이유: 새 채팅 → savedChats 변경 → React 재렌더 →
    // inlineImages가 setattr한 img.src(data URL)이 새 DOM으로 교체되며 사라짐 →
    // html-to-image가 clone 시점에 원본 URL을 보고 페이지 컨텍스트에서 fetch 시도 → CORS.
    const capturingRef = useRef(false);
    const guardedAddChat = useCallback((chat: Parameters<typeof addChat>[0]) => {
        if (capturingRef.current) return;
        addChat(chat);
    }, [addChat]);

    // marker 설정은 ref로 — useChatStream이 [] deps라 closure 동결되는 문제 회피.
    const markerEnabledRef = useRef(globalSetting.collectedChatMarker !== 'off');
    useEffect(() => {
        markerEnabledRef.current = globalSetting.collectedChatMarker !== 'off';
    }, [globalSetting.collectedChatMarker]);
    // 사용자 템플릿 — 설정 토글과 본문 모두 ref로. useChatStream이 매 채팅 getter로 읽는다.
    const storedTemplates = useStoredTemplates();
    const templateModeRef = useRef({ custom: false, templates: storedTemplates });
    useEffect(() => {
        templateModeRef.current = { custom: globalSetting.chzzkCustomTemplate === 'on', templates: storedTemplates };
    }, [globalSetting.chzzkCustomTemplate, storedTemplates]);
    // 스타일 설정 — 사용자 템플릿일 때만 채팅 목록에 건다 (원본 복제엔 tbc-chat-*가 없다).
    const { style: templateStyle } = useStoredStyleState();
    const styled = type === 'chzzk' && globalSetting.chzzkCustomTemplate === 'on';
    const styledCss = useMemo(() => styled ? styleCss(templateStyle) : null, [styled, templateStyle]);
    useEffect(() => { if (styled) ensureStyleFont(templateStyle); }, [styled, templateStyle]);
    // 보관함 — 라이브만 보관한다(다시보기 채팅은 영상에서 언제든 다시 볼 수 있다). 소켓이 없는 트위치 라이브만
    // 여기서(필터 통과 지점) 기록하고, 수집 영역 버퍼(캡쳐 중 정지, 개수 제한, 초기화)와는 따로 돈다.
    // 치지직 라이브는 창과 무관하게 chzzk-archive-feed가 맡는다.
    const archiveRef = useRef<ArchiveRecorder | null>(null);
    useEffect(() => {
        const recorder = createArchiveRecorder(type, () => {
            const id = adapter.getCurrentChannelId();
            const mode = adapter.getPageMode();
            if (type !== 'twitch' || !id || mode !== 'live') return null;
            return { channelId: id, mode: 'live' };
        });
        archiveRef.current = recorder;
        return () => { void recorder.flush(); recorder.stop(); archiveRef.current = null; };
    }, [adapter, type]);
    useEffect(() => { markUsage(type); if (videoSelector) markUsage('vod'); }, [type, videoSelector]);
    const onChatPassed = useCallback((chat: Parameters<typeof addChat>[0]) => {
        // 자정을 넘겨 보는 동안에도 새 날 기록에 플랫폼이 남게 여기서도 표시한다 (페이지마다 하루 한 번만 보낸다)
        markUsage('collected');
        markUsage(type);
        if (videoSelector) markUsage('vod');
        // 트위치는 채팅 시각을 넘기지 않는다(0) — 받은 시각으로 남긴다
        if (chat.archive) archiveRef.current?.record({ key: chat.key, time: chat.time || Date.now(), nickname: chat.nickname, text: chat.text, ...chat.archive });
        guardedAddChat(chat);
    }, [guardedAddChat, type, videoSelector]);
    const onChatUpdated = useCallback((update: Parameters<typeof updateChat>[0]) => {
        // 나중에 블라인드되면 본문이 빈다 — 보관해 둔 본문도 지운다
        if (!update.text) archiveRef.current?.hide(update.key);
        updateChat(update);
    }, [updateChat]);
    // useChatStream은 처음 받은 판정 함수를 계속 쓴다 — 채널은 ref로 읽어야 SPA로 채널을 옮겨도 채널 지정 필터가 맞는다.
    const filterChannelRef = useRef(channelId);
    filterChannelRef.current = channelId;
    const drawAgain = useChatStream(adapter, chat => {
        const r = checkFilter(chat, filterChannelRef.current);
        return {
            pass: r.pass,
            tabIds: r.tabIds,
            // marker 꺼져 있으면 undefined → highlight 스킵. 켜져 있고 그룹별 색 없으면
            // CSS 변수 미설정으로 기본 #FFC107 발동 → 빈 문자열로 신호.
            markerColor: !r.pass || !markerEnabledRef.current
                ? undefined
                : (r.markerColor ?? '#FFC107'),
        };
    }, onChatPassed, onChatUpdated, () => templateModeRef.current, filterLoaded && settingLoaded !== false);
    // 템플릿이 바뀌면(설정, AI로 스타일 변경, 되돌리기) 이미 그려진 채팅도 새 템플릿으로 다시 그린다.
    // templateModeRef를 채우는 effect보다 뒤에 있어야 한다. 꺼진 채로 있을 때는 원본 복제를 건드리지 않는다.
    const templateKey = type === 'chzzk' && globalSetting.chzzkCustomTemplate === 'on' ? JSON.stringify(storedTemplates) : 'off';
    const drawnKeyRef = useRef(templateKey);
    useEffect(() => {
        if (drawnKeyRef.current === templateKey) return;
        drawnKeyRef.current = templateKey;
        redraw(drawAgain);
    }, [templateKey, redraw, drawAgain]);

    // 캡쳐 모드 OFF로 전환되면 선택 + anchor + range 초기화.
    useEffect(() => {
        if (!captureMode) {
            anchorKeyRef.current = null;
            lastRangeKeysRef.current = new Set();
            if (selectedKeys.size > 0) setSelectedKeys(new Set());
        }
    }, [captureMode]);

    // popup → content script 메시지: 캡쳐 시작 / 저장된 채팅 초기화.
    // FAB 제거하면서 외부 트리거 path 필요 (popup에서 sendMessage).
    useEffect(() => {
        const listener = (msg: any) => {
            if (msg?.type === 'tbc-start-capture') {
                setCaptureMode(true);
                return Promise.resolve({ ok: true });
            }
            if (msg?.type === 'tbc-clear-chats') {
                clear();
                return Promise.resolve({ ok: true });
            }
        };
        browser.runtime.onMessage.addListener(listener);
        return () => browser.runtime.onMessage.removeListener(listener);
    }, [clear]);

    // 1분 inactivity 시 capture 모드 자동 해제.
    // 활동 = 채팅 선택 변경 (selectedKeys ref 변화). 진입 직후에도 1분 카운트 시작.
    // 자동 해제와 동시에 useFilteredChatBuffer가 누적된 초과분을 trim하므로 메모리 누수 없음.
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
        capturingRef.current = true;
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
            });
            setCaptureMode(false);
        } catch (err) {
            Logger('Local', `capture failed: ${err}`);
        } finally {
            capturingRef.current = false;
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
    // 채팅 스타일은 치지직 라이브의 소켓 모드에서만 먹는다(다시보기는 원본을 복제한다)
    const canAskStyle = type === 'chzzk' && !videoSelector && isSocketRenderEnabled();
    const [styleOpen, setStyleOpen] = useState(false);
    // 입력창 높이와 위아래 8px만큼 채팅 목록을 줄인다. 예시 버튼과 안내가 줄바꿈되면 높이가 달라져 실제 크기를 잰다
    const askPanelRef = useRef<HTMLDivElement>(null);
    const [askHeight, setAskHeight] = useState(0);
    useLayoutEffect(() => {
        const panel = askPanelRef.current;
        if (!panel) { setAskHeight(0); return; }
        const measure = () => setAskHeight(Math.ceil(panel.getBoundingClientRect().height));
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(panel);
        return () => ro.disconnect();
    }, [styleOpen, captureMode]);
    const [panelBg, setPanelBg] = useState('#1f1f1f');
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
                setPanelBg(`rgb(${r}, ${g}, ${b})`);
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

    // VOD를 뒤로 감으면 누적 채팅을 비운다 (되감은 위치보다 뒤의 채팅을 표시하면 안 됨).
    // 지금 시각은 재생 중에도 따라간다(timeupdate). 탐색할 때만 갱신하면 쭉 재생하다 되감은 것을 놓친다.
    // 비우기는 탐색이 끝날 때(seeked)가 아니라 시작할 때(seeking) 한다. 끝날 때 비우면 그사이 호스트가 그린
    // 새 위치의 채팅까지 지워지고, 그 채팅은 다시 오지 않는다.
    useEffect(() => {
        if (!videoSelector) return;
        findElement(videoSelector, (elem) => {
            if (!elem) return;
            const video = elem as HTMLMediaElement;
            video.addEventListener('timeupdate', () => {
                if (!video.seeking) currentTimeRef.current = video.currentTime;
            });
            video.addEventListener('seeking', () => {
                if (currentTimeRef.current - video.currentTime > 0) {
                    clear();
                    window.dispatchEvent(new CustomEvent(TBC_VOD_REWOUND_EVENT));
                    Logger('Local', 'All clone chats removed');
                }
                currentTimeRef.current = video.currentTime;
            });
        });
    }, []);

    const allSelected = savedChats.length > 0 && selectedKeys.size === savedChats.length;

    return (
        <div
            ref={containerRef}
            className={`tbcv2-local ${globalSetting.chatTime === 'on' ? 'tbcv2_chatTime_on' : 'tbcv2_chatTime_off'}${globalSetting.jumpToOriginal === 'on' ? ' tbcv2-jumpable' : ''}`}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
        >
            {globalSetting.collectTabPicker === 'on' && shownTabs.length > 1 && (
                <CollectTabPicker type={type} tabs={shownTabs} value={activeTab} onPick={setActive} />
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
                    // AI로 스타일 변경 입력이 열린 동안도 최신 채팅이 그 위에 보이게 줄인다.
                    height: captureMode ? 'calc(100% - 52px)' : askHeight ? `calc(100% - ${askHeight + 16}px)` : '100%',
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
                <button
                    type="button"
                    className="tbcv2-jump"
                    onClick={jumpToBottom}
                    aria-label={browser.i18n.getMessage('scrollToBottom' as any)}
                    style={{
                        bottom: captureMode ? 64 : 12,
                        background: jumpFabColors.bg,
                        color: jumpFabColors.fg,
                        opacity: hovered ? 1 : 0,
                        pointerEvents: hovered ? 'auto' : 'none',
                    }}
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" fill="currentColor" /></svg>
                </button>
            )}

            {/* AI로 스타일 변경: hover일 때만 보이는 버튼을 누르면 창 아래에 입력이 열린다. 저절로 열리지 않는다 */}
            {canAskStyle && !captureMode && (styleOpen ? (
                <div ref={askPanelRef} className="tbcv2-ask-panel" style={{ background: panelBg }}>
                    <StyleAsk autoFocus onClose={() => setStyleOpen(false)} />
                </div>
            ) : (
                <button
                    type="button"
                    className="tbcv2-ask-open"
                    onClick={() => setStyleOpen(true)}
                    aria-label={browser.i18n.getMessage('styleAskTitle' as any)}
                    title={browser.i18n.getMessage('styleAskTitle' as any)}
                    style={{ background: jumpFabColors.bg, color: jumpFabColors.fg }}
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0 0 18c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.42-4.03-8-9-8zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z" fill="currentColor" /></svg>
                </button>
            ))}

            {/* 캡쳐 진입은 popup 버튼 → runtime.sendMessage('tbc-start-capture')로 트리거.
                FAB는 작은 화면에서 채팅 가린다는 피드백으로 제거. */}

            {/* 캡쳐 모드 — 하단 full-width 액션 바. 채팅 layout 보존 (overlay). */}
            {captureMode && (
                <div className="tbcv2-capture-bar">
                    <button type="button" className="tbcv2-capture-btn" onClick={() => setCaptureMode(false)} disabled={capturing}>{browser.i18n.getMessage('cancel' as any)}</button>
                    <button type="button" className="tbcv2-capture-btn" onClick={onSelectAllClick} disabled={capturing || savedChats.length === 0}>
                        {browser.i18n.getMessage((allSelected ? 'deselectAll' : 'selectAll') as any)}
                    </button>
                    <span className="tbcv2-capture-count">
                        {browser.i18n.getMessage('selectedCount' as any, [String(selectedKeys.size)])}
                    </span>
                    <button type="button" className="tbcv2-capture-btn primary" onClick={onCaptureClick} disabled={selectedKeys.size === 0 || capturing}>
                        {browser.i18n.getMessage((capturing ? 'capturing' : 'downloadPng') as any)}
                    </button>
                </div>
            )}
        </div>
    );
}
