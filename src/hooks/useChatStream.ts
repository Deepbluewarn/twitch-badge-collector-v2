import { carryState, isHandingOff, takeQueued, takeState } from '@/content-scripts/base/handoff';
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { CappedMap, CappedSet } from "@/utils/capped";
import { ChatInfo } from "@/interfaces/chat";
import { PlatformAdapter } from "@/platform";
import {
    CHAT_ATTR,
    PROCESSED_CHAT_CLASS,
    cloneListId,
    TBC_CHAT_PASSED_ACTION,
    TbcChatPassedMessage,
} from "@/interfaces/chat-attributes";
import { isSocketShadowEnabled, socketIdFromHostKey, startChzzkSocketShadow } from "@/content-scripts/chzzk/socket-shadow";
import { isSocketRenderEnabled } from "@/content-scripts/chzzk/socket-mode";
import { TBC_BLOCK_LIST_REQUEST, TBC_SOCKET_CHAT_ACTION, TbcSocketChatMessage } from "@/interfaces/chat-attributes";
import { applyBlindEvent, toChatInfo, type ChzzkBlindEvent, type ChzzkSocketChat } from "@/platform/chzzk-socket";
import { VERIFIED_MARK_URL } from "@/platform/chzzk-verified";
import { renderChzzkChat, type ChzzkTemplates } from "@/render/chzzk-render";
import { getPlatformConfig } from "@/platform/host-selectors";
import type { ArchiveKind } from "@/archive/chat-archive";

/**
 * 다시보기를 뒤로 감아 수집 창을 비웠을 때 Local이 보낸다. 처리 기록도 같이 지워야
 * 되감은 구간의 채팅이 다시 지나갈 때 창에 다시 들어간다(안 지우면 수집 표시만 붙고 창은 빈다).
 * 사용자가 창을 비운 경우엔 보내지 않는다 — 원본 채팅창을 위로 스크롤할 때 옛 채팅이 다시 들어오면 안 된다.
 */
export const TBC_VOD_REWOUND_EVENT = 'tbc-vod-rewound';

/**
 * 이미 넘긴 채팅의 내용이 바뀜. 소켓 원본이 있으면 다시 그려서, 없으면(새로고침 전에 수집한 채팅) 가림 신호 그대로
 * 넘긴다. 그런 채팅이 창에 있는지는 창만 안다.
 */
export type ChatUpdate = { key: string; clone: HTMLElement; text: string } | { key: string; blind: ChzzkBlindEvent };

export interface PassedChat {
    /** 후처리 완료된 복제 노드 (DOM 삽입 직전 상태) */
    clone: HTMLElement;
    /** 중복 제거용 안정 키 — inject가 박은 CHAT_ATTR.KEY */
    key: string;
    /** 채팅 발생 시각 (ms epoch 또는 replay 상대 시간) */
    time: number;
    /** 어느 채널의 채팅인지. 받는 순간 적는다. 모르면 넣는 때 보던 채널로 본다 */
    channel?: string | null;
    /** host DOM 안에서 이 chat 직전 chat의 key. null이면 host DOM 맨 앞. buffer 삽입 위치 결정용. */
    prevKey: string | null;
    /** bar preview 등 파생 뷰용 — buffer 안에서 latest 재emit 위해 함께 전달. */
    nickname: string;
    text: string;
    /** bar preview에서 닉네임 앞에 그릴 배지 그림 주소. 인증 마크는 빼고. */
    badges: string[];
    /** 보관함(src/archive)에 넣을 나머지 값 — 화면용 clone과 별개로 데이터에서 바로 뽑는다. 보관함엔 트위치 라이브만 쓴다(치지직 라이브는 chzzk-archive-feed가 따로 기록, 다시보기는 보관하지 않는다). */
    archive?: { badges: string[]; kind: ArchiveKind; amount?: number; marker?: string; hidden?: boolean };
    /** 걸린 수집 창 탭 id(src/filter/tabs.ts). 수집 창은 고른 탭이 든 채팅만 보인다 */
    tabs?: string[];
}

/**
 * Host page 채팅 스트림 → Filter Group 통과한 항목만 emit.
 *
 * 동작:
 *  - 직접 MO를 돌리지 않음 (MAIN/ISOLATED race를 피하기 위해).
 *  - inject.ts(MAIN)가 host DOM mutation을 처리한 뒤 key/time/prevKey/html을
 *    window.postMessage로 송신. 우리는 그 메시지를 listen.
 *  - 메시지의 html을 파싱해서 detached element 생성 (host DOM은 chzzk의 virtual
 *    window로 unmount될 수 있어 신뢰 불가). 임시 wrapper에 attach해 extract 통과 →
 *    predicate → 통과 시 prepareChatClone → onChatPassed.
 *
 * Container 삽입(상태 관리 + JSX)은 호출자(useFilteredChatBuffer)가 담당.
 */
export interface ChatPredicateResult {
    pass: boolean;
    /** marker on이면 highlight 색. 없으면 highlight 자체 안 함. */
    markerColor?: string;
    /** 통과한 수집 창 탭 id */
    tabIds?: string[];
}

/** 처리한 채팅을 기억해 둘 개수. 중복은 최근 채팅에서만 나온다. 상한이 없으면 방송을 켜 둔 동안 계속 쌓인다 */
export const SEEN_LIMIT = 5000;

/** 넘긴 채팅이 화면에 그려지기까지 넉넉한 시간 */
const RECENT_MS = 3000;

/** 표시 방식을 바꿀 때 새 창이 이어받는 상태 (content-scripts/base/handoff.ts) */
interface StreamState {
    seenKeys: Set<string>;
    processedColors: Map<string, string | undefined>;
    processedTabs: Map<string, string[] | undefined>;
    passedSocketChats: Map<string, ChzzkSocketChat>;
    builtAwaitingNative: Map<string, number>;
    recentHostHtml: Map<string, string>;
    altById: Map<string, boolean>;
    nextAlt: boolean;
    blockedUids: Set<string>;
    socketActive: boolean;
    /** 원본을 기다리던 채팅 */
    pending: PendingChat[];
    /** 방금 창에 넘긴 채팅. 창이 바쁘면 아직 화면에 없어 salvage.ts가 떠 가지 못한다 */
    recent: { at: number; chat: PassedChat }[];
}

/**
 * 보관함에 넣을 배지 이미지 주소. 트위치의 ChatInfo.badges는 필터용 식별자(`subscriber/12`, UUID)라
 * 그대로 넣으면 이미지가 깨진다. 화면에 그려진 배지 이미지 주소를 쓴다.
 */
function archiveBadgesOf(platform: PlatformAdapter['type'], element: HTMLElement, chat: ChatInfo): string[] {
    if (platform !== 'twitch') return chat.badges;
    const sel = getPlatformConfig('twitch').selectors.badge;
    return Array.from(element.querySelectorAll(sel))
        .map(el => (el instanceof HTMLImageElement ? el : el.querySelector('img'))?.src ?? '')
        .filter(src => src.startsWith('https://'));
}

const VERIFIED_MARK_URLS = new Set<string>(Object.values(VERIFIED_MARK_URL));
const previewBadgesOf = (badges: string[]) => badges.filter(url => !VERIFIED_MARK_URLS.has(url));

/** 받은 채널을 적은 소켓 채팅 */
type ReceivedChat = ChzzkSocketChat & { channel?: string | null };

/** 원본을 기다리는 채팅. info는 받은 때의 원문이다. 기다리는 사이 가려지면 chat에는 본문이 없다 */
interface PendingChat { chat: ReceivedChat; blocked: boolean; info: ChatInfo }

export default function useChatStream(
    adapter: PlatformAdapter,
    predicate: (chat: ChatInfo) => ChatPredicateResult,
    passToPane: (chat: PassedChat) => void,
    /** 소켓 모드 전용 — 이미 넘긴 채팅의 내용이 바뀜 (나중에 블라인드/해제). */
    onChatUpdated?: (update: ChatUpdate) => void,
    /**
     * 소켓 모드 전용 — 사용자 템플릿 설정. 켜져 있으면 원본을 기다리지 않고 바로 그 템플릿으로
     * 그린다. 매 채팅 다시 읽으므로 설정·템플릿 변경이 다음 채팅부터 반영된다.
     */
    getTemplateMode: () => { custom: boolean; templates: Partial<ChzzkTemplates> } = () => ({ custom: false, templates: {} }),
    /** 필터와 설정을 다 읽었나. 그 전에 온 채팅과 표시 방식을 바꾸는 동안 모아 둔 채팅(handoff.ts)은 이때 처리한다 */
    ready = true,
) {
    const drainRef = useRef<() => void>(() => {});
    const redrawRef = useRef<(key: string) => HTMLElement | null>(() => null);
    // useEffect면 창이 페이지에 붙은 뒤 듣기 시작할 때까지 틈이 있어 그사이 온 채팅이 빠진다
    useLayoutEffect(() => {
        // 필터와 설정을 다 읽기 전에 온 메시지. 바로 판정하면 필터가 비어 탈락하거나 설정이 기본값으로 적용된다
        let waiting: MessageEvent[] | null = ready ? null : [];
        // 같은 key는 한 번만 처리 (extract/predicate/addChat).
        const seenKeys = new CappedSet<string>(SEEN_LIMIT);
        let recent: StreamState['recent'] = [];
        function onChatPassed(chat: PassedChat) {
            const now = Date.now();
            recent = recent.filter(r => now - r.at < RECENT_MS);
            recent.push({ at: now, chat });
            passToPane(chat);
        }
        // 사용자가 비운 채팅이 전환 뒤에 되살아나지 않게
        const onCleared = () => { recent = []; };
        window.addEventListener('tbc-chats-cleared', onCleared);
        // 처리 시점에 결정된 marker 색을 key별 캐시.
        // chzzk가 virtual scroll로 chat element를 destroy/recreate하면 우리 class가
        // 사라지므로 재출현 시 캐시된 색으로 다시 부여 — 추출/필터는 재실행 X.
        const processedColors = new CappedMap<string, string | undefined>(SEEN_LIMIT);
        // 판정 때 걸린 탭. 소켓 채팅은 판정과 넘기기 사이에 원본을 기다려서 id로 기억해 둔다.
        const processedTabs = new CappedMap<string, string[] | undefined>(SEEN_LIMIT);

        function applyHighlight(key: string, color: string | undefined) {
            if (!color) return;
            try {
                const all = document.querySelectorAll(`[${CHAT_ATTR.KEY}="${CSS.escape(key)}"]`);
                all.forEach(orig => {
                    if (orig.closest(`#${cloneListId(adapter.type)}`)) return;
                    (orig as HTMLElement).style.setProperty('--tbc-marker-color', color);
                    orig.classList.add(PROCESSED_CHAT_CLASS);
                });
            } catch { /* CSS.escape 미지원 등 */ }
        }

        // 공통 처리 — element 받아서 adapter 통과 + onChatPassed 호출.
        // detached element도 OK (extract의 parent check를 위해 임시 wrapper에 attach).
        function processElement(element: HTMLElement, key: string, time: number, prevKey: string | null) {
            if (seenKeys.has(key)) {
                // virtual scroll 재출현 케이스 — adapter/filter 재실행 없이 highlight만 재적용.
                applyHighlight(key, processedColors.get(key));
                return;
            }

            // adapter.extract이 parentElement.id 체크 — detached element면 임시 wrapper attach.
            if (element.parentElement?.id !== `tbc-${adapter.type}-chat-list-wrapper`) {
                const tempWrapper = document.createElement('div');
                tempWrapper.id = `tbc-${adapter.type}-chat-list-wrapper`;
                tempWrapper.appendChild(element);
            }

            const chat = adapter.extract(element);
            if (!chat) return;
            const result = predicate(chat);
            if (!result.pass) return;

            adapter.prepareChatClone(element);
            seenKeys.add(key);
            processedColors.set(key, result.markerColor);
            processedTabs.set(key, result.tabIds);

            // 원본 호스트 DOM에 highlight 클래스 부여 — 사용자가 채팅창에서 "수집됐구나"
            // 시각 확인. CSS는 content style.css의 `.tbcv2-highlight`, 색은 CSS 변수 override.
            applyHighlight(key, result.markerColor);

            // bar preview event는 useFilteredChatBuffer.addChat/loadPersisted에서 emit —
            // 팝오버 목록과 완전 같은 진입점 = 두 뷰 어긋날 여지 없음 (persistence 복원 포함).
            const nickname = chat.nickName;
            const text = chat.textContents.filter(Boolean).join(' ').trim();
            const badges = archiveBadgesOf(adapter.type, element, chat);
            onChatPassed({ clone: element, key, time, prevKey, channel: element.getAttribute(CHAT_ATTR.FROM), nickname, text, badges: previewBadgesOf(badges), archive: { badges, kind: 'chat', marker: result.markerColor }, tabs: result.tabIds });
        }

        // Phase 1: mount 시점에 이미 chzzk DOM에 있는 chats를 retroactive 스캔.
        // inject.ts(MAIN, document_start)는 우리 component(ISOLATED, mount 시점)보다 먼저 실행됨.
        // mount 전에 발행된 postMessage는 listener 부재로 유실. chzzk가 mount 시점에 chat을
        // DOM에 가지고 있다면 직접 스캔해서 buffer에 채움. 이때 inject.ts가 박아둔 CHAT_ATTR.KEY와
        // 직전 sibling의 KEY로 prevKey도 추출 가능.
        const wrapper = document.getElementById(`tbc-${adapter.type}-chat-list-wrapper`);
        if (wrapper) {
            const chatNodes = Array.from(wrapper.querySelectorAll<HTMLElement>(`[${CHAT_ATTR.KEY}]`))
                .filter(el => el.parentElement === wrapper); // 직접 자식만
            chatNodes.forEach((el) => {
                const key = el.getAttribute(CHAT_ATTR.KEY) ?? '';
                if (!key) return;
                const time = parseInt(el.getAttribute(CHAT_ATTR.TIME) ?? '0', 10);
                let prev = el.previousElementSibling;
                while (prev && !prev.getAttribute(CHAT_ATTR.KEY)) {
                    prev = prev.previousElementSibling;
                }
                const prevKey = prev?.getAttribute(CHAT_ATTR.KEY) ?? null;
                // host DOM의 element를 clone — 원본은 그대로 두고 처리.
                const clone = el.cloneNode(true) as HTMLElement;
                processElement(clone, key, time, prevKey);
            });
        }

        // Phase 1b: chzzk(React)가 chat element를 reconcile하면서 우리 PROCESSED_CHAT_CLASS를
        // 떼어내는 경우 대응. 가상 스크롤로 가려졌던 채팅이 다시 보일 때 자주 발생.
        // wrapper subtree의 class 속성 변경을 감시 → 우리 class 빠진 key 매칭 element엔
        // 캐시 색으로 재부여. classList.contains 체크로 무한 루프 차단.
        let attrMo: MutationObserver | null = null;
        if (wrapper) {
            attrMo = new MutationObserver((records) => {
                for (const r of records) {
                    if (r.attributeName !== 'class') continue;
                    const target = r.target as HTMLElement;
                    if (!target.getAttribute) continue;
                    const hostKey = target.getAttribute(CHAT_ATTR.KEY);
                    if (!hostKey) continue;
                    // 소켓 모드에선 색이 소켓 id(uid_time)로 저장돼 있다 — host key 앞부분.
                    const key = processedColors.has(hostKey) ? hostKey : socketIdFromHostKey(hostKey);
                    if (!key || !processedColors.has(key)) continue;
                    if (target.classList.contains(PROCESSED_CHAT_CLASS)) continue;
                    const color = processedColors.get(key);
                    if (!color) continue;
                    target.style.setProperty('--tbc-marker-color', color);
                    target.classList.add(PROCESSED_CHAT_CLASS);
                }
            });
            attrMo.observe(wrapper, { attributes: true, attributeFilter: ['class'], subtree: true });
        }

        // Phase 2: 향후 inject.ts가 발행할 메시지 listen.
        // seenKeys 체크는 processElement 내부에서 — virtual scroll로 재출현한 chat은
        // 거기서 applyHighlight만 재호출함. handleMessage에서 short-circuit하면 그 경로 dead.
        // 소켓 모드 (chzzk 라이브) — 채팅 소켓 탭이 살아 있으면 HTML 대신 소켓 채팅을 필터하고
        // 템플릿 렌더러로 그린다. 탭 신호가 한 번도 안 오면 socketActive가 false로 남아
        // 아래 HTML 경로가 그대로 동작한다 (자동 fallback).
        const socketMode = adapter.type === 'chzzk' && isSocketRenderEnabled();
        let socketActive = false;
        // 넘긴 채팅의 원본 — 나중에 블라인드 이벤트가 오면 상태만 바꿔 다시 그린다.
        // 오래된 것부터 버린다: 블라인드는 대개 올라온 직후에 오고, Container도 maxChats로 잘린다.
        const passedSocketChats = new Map<string, ChzzkSocketChat>();
        const PASSED_SOCKET_CHAT_LIMIT = 3000;

        const previewText = (chat: ChzzkSocketChat) =>
            chat.status === 'NORMAL' ? toChatInfo(chat).textContents.join(' ').trim() : '';

        // 표시: 필터를 통과한 소켓 채팅의 host 원본을 기다렸다가 복제한다 (원본 우선).
        // 원본은 소켓보다 늦게 그려진다(실측 p50 ~0.4초, p95 ~1.1초, max ~2.1초) — 이건 기존
        // HTML 경로도 똑같이 겪던 지연이다. NATIVE_WAIT_MS 안에 안 오면 일단 직접 그리고,
        // 원본이 그 뒤에 오면 원본으로 교체한다(원본 우선). 대기를 p95 근처로 잡아 교체되는
        // 채팅은 ~5%. 원본이 끝내 안 그려지는 경우(채팅창 접힘 등)는 직접 그린 그대로 남는다.
        const NATIVE_WAIT_MS = 1200;
        // 직접 그린 뒤 원본이 오면 교체해 주는 기한. 이보다 늦은 원본은 무시한다 — 한참 지난
        // 채팅의 모양이 갑자기 바뀌는 건 교체 이득보다 어색함이 크다.
        const LATE_NATIVE_SWAP_MS = 10000;
        const pendingNative = new Map<string, PendingChat & { timer: ReturnType<typeof setTimeout> }>();
        // 로그인 시청자의 차단 목록(REST 탭). host는 권한 없는 시청자에게 차단한 사용자의 채팅을
        // 그리지 않는다. 우리가 "원본이 안 오니 직접 그리기"를 하면 차단한 사람의 채팅이 모아보기에
        // 나타나므로, 차단한 사용자는 원본이 올 때만 넣는다. 매니저·스트리머처럼 host가 그래도
        // 보여주는 경우엔 원본이 오니 권한을 따로 알 필요가 없다.
        let blockedUids = new Set<string>();
        const builtAwaitingNative = new Map<string, number>();
        // 드물게 원본이 소켓보다 먼저 온다(shadow 실측 0ms 짝). 그때를 위해 최근 원본을 잠깐 기억.
        const recentHostHtml = new Map<string, string>();
        const RECENT_HOST_HTML_LIMIT = 300;

        function passedChatOf(chat: ReceivedChat, clone: HTMLElement): PassedChat {
            return {
                clone,
                key: chat.id,
                time: chat.time,
                channel: chat.channel,
                // 소켓 채팅엔 host DOM 형제가 없다. buffer에 없는 key를 주면 시각 기준
                // 위치 추정으로 들어간다 — 소켓 시각은 서버 시각이라 정확하다.
                prevKey: '',
                nickname: toChatInfo(chat).nickName,
                text: previewText(chat),
                badges: chat.badges,
                tabs: processedTabs.get(chat.id),
            };
        }

        // 번갈아 배경의 짝 — 그릴 때 정해 둔다. 새 채팅이 앞에 들어오는 목록이라 순번(nth-child)으로
        // 칠하면 채팅마다 전체 색이 뒤집힌다. 블라인드로 다시 그려도 같은 짝이 되게 id로 기억한다.
        const altById = new Map<string, boolean>();
        let nextAlt = false;
        function altOf(id: string): boolean {
            let alt = altById.get(id);
            if (alt === undefined) {
                alt = nextAlt;
                nextAlt = !nextAlt;
                altById.set(id, alt);
                if (altById.size > PASSED_SOCKET_CHAT_LIMIT) altById.delete(altById.keys().next().value!);
            }
            return alt;
        }

        /**
         * 직접 그리기 — 사용자 템플릿이 켜져 있으면 그 템플릿, 아니면 기본 템플릿.
         * 스타일 설정(chzzk-style)이 쓰는 표시를 붙인다: 수집 표시 색, 번갈아 배경의 짝.
         */
        function renderBuilt(chat: ChzzkSocketChat): HTMLElement {
            const mode = getTemplateMode();
            const el = renderChzzkChat(chat, mode.custom ? { templates: mode.templates } : {});
            const color = processedColors.get(chat.id);
            if (color) {
                el.classList.add('tbc-chat--marked');
                el.style.setProperty('--tbc-marker-color', color);
            }
            if (altOf(chat.id)) el.classList.add('tbc-chat--alt');
            return el;
        }

        function emitBuilt(chat: ReceivedChat) {
            onChatPassed(passedChatOf(chat, renderBuilt(chat)));
        }

        /** host 원본 html을 복제해 넘긴다. 파싱에 실패하면 false — 호출자가 직접 그린다. */
        function emitNative(chat: ReceivedChat, html: string): boolean {
            const tmpl = document.createElement('template');
            tmpl.innerHTML = html;
            const el = tmpl.content.firstElementChild as HTMLElement | null;
            if (!el) return false;
            adapter.prepareChatClone(el);
            onChatPassed(passedChatOf(chat, el));
            return true;
        }

        /**
         * 원본을 기다리던 채팅의 결말. html이 있으면 host가 그린 것, 없으면 기다리다 끝난 것.
         */
        function settle(chat: ReceivedChat, blocked: boolean, html: string | null) {
            if (html) {
                // 사용자 템플릿이 켜진 상태에서 기다린 건 차단 사용자뿐 — host가 그렸으니 템플릿으로 넣는다.
                if (getTemplateMode().custom) { emitBuilt(chat); return; }
                if (emitNative(chat, html)) return;
            }
            // 차단한 사용자는 host가 안 그리면 우리도 안 넣는다.
            if (blocked) return;
            emitBuilt(chat);
            builtAwaitingNative.set(chat.id, Date.now());
            if (builtAwaitingNative.size > RECENT_HOST_HTML_LIMIT) {
                builtAwaitingNative.delete(builtAwaitingNative.keys().next().value!);
            }
        }

        function resolvePending(id: string, html: string | null) {
            const p = pendingNative.get(id);
            if (!p) return;
            // 표시 방식 전환 직후라 필터를 아직 읽지 못했다. 지금 판정하면 모두 탈락하므로 더 기다린다
            if (waiting) { clearTimeout(p.timer); waitForNative(p); return; }
            if (takePending(p)) settle(p.chat, p.blocked, html);
        }

        /** 기다리던 채팅을 꺼내 판정한다 */
        function takePending(p: PendingChat & { timer: ReturnType<typeof setTimeout> }): boolean {
            clearTimeout(p.timer);
            pendingNative.delete(p.chat.id);
            return judge(p);
        }

        /** 필터 판정. 원본을 기다리는 사이 필터가 바뀔 수 있어, 받은 때가 아니라 창에 넣기 직전에 한 번만 한다 */
        function judge({ chat, info }: PendingChat): boolean {
            const result = predicate(info);
            if (!result.pass) return false;
            processedColors.set(chat.id, result.markerColor);
            processedTabs.set(chat.id, result.tabIds);
            passedSocketChats.set(chat.id, chat);
            if (passedSocketChats.size > PASSED_SOCKET_CHAT_LIMIT) {
                passedSocketChats.delete(passedSocketChats.keys().next().value!);
            }
            return true;
        }

        function waitForNative({ chat, blocked, info }: PendingChat) {
            pendingNative.set(chat.id, {
                chat,
                blocked,
                info,
                timer: setTimeout(() => resolvePending(chat.id, null), blocked ? LATE_NATIVE_SWAP_MS : NATIVE_WAIT_MS),
            });
        }

        /** 직접 그려 넣은 채팅의 원본이 늦게 왔으면 원본으로 교체. 교체했으면 true. */
        function swapToNative(id: string, html: string): boolean {
            const at = builtAwaitingNative.get(id);
            if (at === undefined) return false;
            builtAwaitingNative.delete(id);
            // 기다리는 사이 사용자 템플릿을 켰으면 이미 그 템플릿으로 다시 그렸다
            if (getTemplateMode().custom) return true;
            const chat = passedSocketChats.get(id);
            // 그사이 블라인드됐으면 원본(블라인드 전 모습일 수 있음)으로 바꾸지 않는다.
            if (!chat || chat.status !== 'NORMAL' || Date.now() - at > LATE_NATIVE_SWAP_MS) return true;
            const tmpl = document.createElement('template');
            tmpl.innerHTML = html;
            const el = tmpl.content.firstElementChild as HTMLElement | null;
            if (!el) return true;
            adapter.prepareChatClone(el);
            onChatUpdated?.({ key: id, clone: el, text: previewText(chat) });
            return true;
        }

        // 다시보기: REST로 미리 받은 채팅. host가 재생에 맞춰 원본을 그리는 순간 이걸로 판정한다
        // (받은 시점과 표시 시점 사이에 필터가 바뀔 수 있어 판정을 미룬다). 시점·모양은 원본 그대로.
        const vodChats = new Map<string, ChzzkSocketChat>();
        const VOD_CHAT_LIMIT = 5000;

        function rememberVodChats(chats: ChzzkSocketChat[]) {
            for (const chat of chats) {
                vodChats.set(chat.id, chat);
                if (vodChats.size > VOD_CHAT_LIMIT) vodChats.delete(vodChats.keys().next().value!);
            }
        }

        function processVodChat(chat: ChzzkSocketChat, msg: TbcChatPassedMessage) {
            if (seenKeys.has(chat.id)) {
                // 가상 스크롤 재등장 — 판정은 이미 끝났다. highlight만 다시.
                applyHighlight(msg.key, processedColors.get(chat.id));
                return;
            }
            const info = toChatInfo(chat);
            const result = predicate(info);
            if (!result.pass) return;
            seenKeys.add(chat.id);
            processedColors.set(chat.id, result.markerColor);
            processedTabs.set(chat.id, result.tabIds);

            let clone: HTMLElement | null = null;
            if (!getTemplateMode().custom) {
                const tmpl = document.createElement('template');
                tmpl.innerHTML = msg.html;
                clone = tmpl.content.firstElementChild as HTMLElement | null;
                if (clone) adapter.prepareChatClone(clone);
            }
            onChatPassed({
                clone: clone ?? renderBuilt(chat),
                key: chat.id,
                time: msg.time,
                // 다시보기는 host DOM 순서를 그대로 따른다 (HTML 경로와 같다).
                prevKey: msg.prevKey,
                channel: msg.channel,
                nickname: info.nickName,
                text: previewText(chat),
                badges: chat.badges,
                tabs: result.tabIds,
            });
            applyHighlight(msg.key, result.markerColor);
        }

        function applyBlind(event: ChzzkBlindEvent) {
            const pending = pendingNative.get(event.id);
            if (pending) {
                // 기다리던 원본은 블라인드 전 모습일 수 있으니 바로 직접 그린다. 차단 사용자는 host가 그릴지(권한)
                // 아직 모르고, 필터를 읽기 전에는 판정할 수 없다. 둘 다 상태만 바꾸고 계속 기다린다.
                pending.chat = { ...pending.chat, ...applyBlindEvent(pending.chat, event) };
                if (!pending.blocked && !waiting && takePending(pending)) emitBuilt(pending.chat);
                return;
            }
            const prev = passedSocketChats.get(event.id);
            if (!prev) { onChatUpdated?.({ key: event.id, blind: event }); return; }
            // 필터 판정은 원문 기준으로 정했으므로 다시 하지 않는다 — 표시만 바꾼다.
            const next = applyBlindEvent(prev, event);
            passedSocketChats.set(next.id, next);
            builtAwaitingNative.delete(next.id);
            // native로 넣었던 채팅도 블라인드되면 직접 그린 모양으로 바뀐다 (원본 복제본은 스냅샷이라).
            onChatUpdated?.({ key: next.id, clone: renderBuilt(next), text: previewText(next) });
        }

        function processSocketMessage(msg: TbcSocketChatMessage) {
            if (msg.kind === 'vod-chats') { rememberVodChats(msg.chats); return; }
            if (msg.kind === 'block-list') {
                blockedUids = new Set(msg.uids);
                // 목록보다 먼저 와서 원본을 기다리던 채팅. 차단한 사용자면 직접 그리지 않고 원본이 올 때만 넣는다
                for (const p of [...pendingNative.values()]) {
                    if (p.blocked || !blockedUids.has(p.chat.uid)) continue;
                    clearTimeout(p.timer);
                    waitForNative({ ...p, blocked: true });
                }
                return;
            }
            if (msg.kind === 'user-status' || msg.kind === 'vod-info') return;
            socketActive = true;
            if (msg.kind === 'blind') { applyBlind(msg.event); return; }
            if (msg.kind !== 'chats') return;
            // 확장 업데이트 전부터 열려 있던 페이지는 채널을 적지 않는다. 받은 때 보던 채널로 본다
            const channel = msg.channelId ?? adapter.getCurrentChannelId();
            for (const received of msg.chats) {
                const chat: ReceivedChat = { ...received, channel };
                // 새로고침하거나 끊긴 사이에 가려진 채팅은 신호 없이 가려진 상태로 온다. 클린봇은 처음부터 그 상태로 온다
                if (msg.recent && chat.status !== 'NORMAL' && chat.status !== 'CBOTBLIND'
                    && passedSocketChats.get(chat.id)?.status !== chat.status) applyBlind({ id: chat.id, blindType: chat.status });
                if (seenKeys.has(chat.id)) continue;
                seenKeys.add(chat.id);
                const blocked = blockedUids.has(chat.uid);
                const p: PendingChat = { chat, blocked, info: toChatInfo(chat) };
                // 사용자 템플릿이 켜져 있으면 원본을 기다리지 않는다 (차단 사용자만 예외).
                if (getTemplateMode().custom && !blocked) { if (judge(p)) emitBuilt(chat); continue; }
                const id = chat.id;
                const early = recentHostHtml.get(id);
                if (early !== undefined) { if (judge(p)) settle(chat, blocked, early); continue; }
                // 차단 사용자는 직접 그리기로 넘어가지 않는다 — 기한까지 원본이 안 오면 조용히 버린다.
                waitForNative(p);
            }
        }

        function handleMessage(e: MessageEvent) {
            if (e.source !== window) return;
            // 전환 중에는 handoff가 모은다. 필터를 읽기 전에 판정하면 모두 탈락한다
            if (isHandingOff()) return;
            if (waiting) {
                const action = e.data?.action;
                if (action !== TBC_SOCKET_CHAT_ACTION && action !== TBC_CHAT_PASSED_ACTION) return;
                waiting.push(e);
                if (waiting.length > SEEN_LIMIT) waiting.shift();
                return;
            }
            if (socketMode && e.data?.action === TBC_SOCKET_CHAT_ACTION) {
                processSocketMessage(e.data as TbcSocketChatMessage);
                return;
            }
            const msg = e.data as TbcChatPassedMessage | undefined;
            if (msg?.action !== TBC_CHAT_PASSED_ACTION) return;
            if (!msg.key) return;

            // 다시보기: REST로 받아 둔 채팅이면 그걸로 판정. 없으면(탭이 못 본 채팅) 아래 HTML 경로.
            // 다시보기는 어차피 원본이 그려질 때 처리하므로 HTML로 대신해도 늦어지지 않는다.
            if (msg.html.includes(CHAT_ATTR.REPLAY_CHAT)) {
                const id = socketIdFromHostKey(msg.key);
                const vodChat = id ? vodChats.get(id) : undefined;
                if (vodChat) { processVodChat(vodChat, msg); return; }
            }

            // 소켓 모드가 동작 중이면 라이브 HTML 채팅은 수집하지 않는다 — 원본 채팅창
            // highlight만 붙인다 (소켓 채팅이 host DOM보다 먼저 와서 그때는 요소가 없다).
            if (socketActive && !msg.html.includes(CHAT_ATTR.REPLAY_CHAT)) {
                const id = socketIdFromHostKey(msg.key);
                if (!id) return;
                if (pendingNative.has(id)) {
                    resolvePending(id, msg.html);
                } else if (swapToNative(id, msg.html)) {
                    // 직접 그렸던 채팅을 원본으로 교체함
                } else if (!seenKeys.has(id)) {
                    recentHostHtml.set(id, msg.html);
                    if (recentHostHtml.size > RECENT_HOST_HTML_LIMIT) {
                        recentHostHtml.delete(recentHostHtml.keys().next().value!);
                    }
                }
                applyHighlight(msg.key, processedColors.get(id));
                return;
            }

            // inject.ts가 보낸 outerHTML 파싱 (host DOM은 virtual window로 unmount 가능).
            const tmpl = document.createElement('template');
            tmpl.innerHTML = msg.html;
            const original = tmpl.content.firstElementChild as HTMLElement | null;
            if (!original) return;

            processElement(original, msg.key, msg.time, msg.prevKey);
        }

        const from = takeState<StreamState>();
        if (from) {
            from.seenKeys.forEach(k => seenKeys.add(k));
            from.processedColors.forEach((v, k) => processedColors.set(k, v));
            from.processedTabs.forEach((v, k) => processedTabs.set(k, v));
            from.passedSocketChats.forEach((v, k) => passedSocketChats.set(k, v));
            from.builtAwaitingNative.forEach((v, k) => builtAwaitingNative.set(k, v));
            from.recentHostHtml.forEach((v, k) => recentHostHtml.set(k, v));
            from.altById.forEach((v, k) => altById.set(k, v));
            nextAlt = from.nextAlt;
            blockedUids = from.blockedUids;
            socketActive = from.socketActive;
            // 이미 떠 온 채팅이면 버퍼가 key로 거른다
            from.recent.forEach(r => onChatPassed(r.chat));
            from.pending.forEach(waitForNative);
        }
        redrawRef.current = key => {
            const chat = passedSocketChats.get(key) ?? vodChats.get(key);
            return chat ? renderBuilt(chat) : null;
        };
        drainRef.current = () => {
            const queued = [...(isHandingOff() ? takeQueued() : []), ...(waiting ?? [])];
            waiting = null;
            queued.forEach(handleMessage);
        };

        window.addEventListener('message', handleMessage);
        const onRewound = () => {
            seenKeys.clear();
            processedColors.clear();
            processedTabs.clear();
        };
        window.addEventListener(TBC_VOD_REWOUND_EVENT, onRewound);
        // 차단 목록은 페이지를 열 때 한 번만 오고 우리는 대개 그 뒤에 뜬다 — 기억해 둔 목록을 달라고 한다
        if (adapter.type === 'chzzk') window.postMessage({ action: TBC_BLOCK_LIST_REQUEST }, '*');

        // 소켓 경로 검증용 — 화면에는 영향 없이 같은 채팅을 소켓으로도 처리해 비교 로그만 남긴다.
        const stopShadow = adapter.type === 'chzzk' && isSocketShadowEnabled()
            ? startChzzkSocketShadow(
                node => adapter.extract(node),
                chat => predicate(chat),
            )
            : undefined;

        return () => {
            window.removeEventListener('message', handleMessage);
            window.removeEventListener(TBC_VOD_REWOUND_EVENT, onRewound);
            window.removeEventListener('tbc-chats-cleared', onCleared);
            attrMo?.disconnect();
            stopShadow?.();
            pendingNative.forEach(p => clearTimeout(p.timer));
            carryState({
                seenKeys, processedColors, processedTabs, passedSocketChats, builtAwaitingNative, recentHostHtml,
                altById, nextAlt, blockedUids, socketActive, pending: [...pendingNative.values()], recent,
            } satisfies StreamState);
        };
    }, []);

    // 위 effect보다 뒤에 둔다. 처음부터 ready여도 이어받을 준비가 끝난 뒤에 돈다
    useEffect(() => { if (ready) drainRef.current(); }, [ready]);

    /**
     * 이미 넘긴 채팅을 지금 템플릿으로 다시 그린다. 소켓 데이터가 없는 채팅(새로고침 전 채팅, HTML 경로)은 null.
     * 소켓 원본은 PASSED_SOCKET_CHAT_LIMIT개까지만 들고 있다.
     */
    return useCallback((key: string) => redrawRef.current(key), []);
}
