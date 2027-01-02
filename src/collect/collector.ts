/**
 * 수집기. 페이지 쪽 스크립트가 보내는 채팅(소켓, 화면)을 받아 필터로 판정하고, 걸린 것을 수집 목록에 넣는다.
 * 수집 창(React) 밖에서 돈다(docs/adr/0004-collected-list-outside-pane.md).
 *
 * 채팅 하나는 한 번만 판정하고 결과를 verdicts에 적는다. 같은 채팅은 자주 다시 온다: 원본 채팅창을 위로 올리면 호스트가
 * 다시 그리고, 소켓은 재접속하면 최근 채팅을 다시 보내고, 소켓과 화면 두 길로 온다. 목록에 없는 채팅이 걸리지 않은
 * 것인지, 비운 것인지, 잘린 것인지는 목록만 봐서는 모르므로, 걸렸든 아니든 적는다.
 */
import { CappedMap } from '@/utils/capped';
import type { ChatInfo } from '@/interfaces/chat';
import type { PlatformAdapter } from '@/platform';
import {
    CHAT_ATTR, PROCESSED_CHAT_CLASS, TBC_PAGE_STATE_REQUEST, TBC_CHAT_PASSED_ACTION, TBC_SCREEN_CHATS_REQUEST,
    TBC_SOCKET_CHAT_ACTION, TBC_SOCKET_REPLAY_ACTION, TBC_SOCKET_REPLAY_REQUEST, cloneListId,
    type TbcChatPassedMessage, type TbcSocketChatMessage,
} from '@/interfaces/chat-attributes';
import { isSocketShadowEnabled, startChzzkSocketShadow } from '@/content-scripts/chzzk/socket-shadow';
import { isSocketRenderEnabled } from '@/content-scripts/chzzk/socket-mode';
import { applyBlindEvent, stripEmojiTokens, toChatInfo, type ChzzkBlindEvent, type ChzzkSocketChat } from '@/platform/chzzk-socket';
import { socketIdFromHostKey, uidOfChatId } from '@/platform/chzzk-chat-id';
import { VERIFIED_MARK_URL } from '@/platform/chzzk-verified';
import { renderChzzkChat, type ChzzkTemplates } from '@/render/chzzk-render';
import { coverCleanbot } from '@/render/chat-cover';
import { getPlatformConfig } from '@/platform/host-selectors';
import { selectElement } from '@/utils/utils-common';
import type { ArchiveKind } from '@/archive/chat-archive';

/**
 * 이미 넘긴 채팅의 내용이 바뀜. 소켓 원본이 있으면 다시 그려서, 없으면(새로고침 전에 수집한 채팅) 가림 신호 그대로
 * 넘긴다. 그런 채팅이 창에 있는지는 창만 안다.
 */
export type ChatUpdate = { key: string; clone: HTMLElement; text: string } | { key: string; blind: ChzzkBlindEvent }
    /** 다시 판정해 걸린 탭이 바뀜. 비었으면 더는 걸리지 않는다 */
    | { key: string; tabs: string[] };

export interface PassedChat {
    /** 후처리 완료된 복제 노드 (DOM 삽입 직전 상태) */
    clone: HTMLElement;
    /** 중복 제거용 안정 키 — inject가 박은 CHAT_ATTR.KEY */
    key: string;
    /** 채팅 발생 시각 (ms epoch 또는 replay 상대 시간) */
    time: number;
    /** 어느 채널의 채팅인지. 받는 순간 적는다. 모르면 넣는 때 보던 채널로 본다 */
    channel?: string | null;
    /** 실시간 소켓 채팅이 온 순서. 있으면 이 순서로 자리를 정한다. 최근 채팅 묶음처럼 지난 채팅이면 없다 */
    arrival?: number;
    /** 수집을 시작하기 전에 온 것을 나중에 넘겨받은 채팅 */
    replayed?: boolean;
    /** host DOM 안에서 이 chat 직전 chat의 key. null이면 host DOM 맨 앞. 목록에서의 삽입 위치 결정용. */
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
    /** 차단한 사용자지만 호스트가 그린 채팅(매니저, 스트리머). 수집 창도 접지 않는다 */
    allowed?: boolean;
}

export interface ChatPredicateResult {
    pass: boolean;
    /** marker on이면 highlight 색. 없으면 highlight 자체 안 함. */
    markerColor?: string;
    /** 통과한 수집 창 탭 id */
    tabIds?: string[];
    /** 채널을 모른 채 판정했다. 채널을 알면 retry()가 다시 판정한다 */
    provisional?: boolean;
}

/** 판정을 기억해 둘 채팅 수. 다시 오는 것은 최근 채팅이다. 상한이 없으면 방송을 켜 둔 동안 계속 쌓인다 */
export const VERDICT_LIMIT = 5000;

/** 걸린 채팅의 판정. 걸리지 않았으면 null */
interface Verdict { color?: string; tabs?: string[] }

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
type ReceivedChat = ChzzkSocketChat & { channel?: string | null; arrival?: number; replayed?: boolean };

/** 온 순서를 적지 않는 탭(확장을 2.37.1에서 업데이트한 페이지)의 채팅을 세는 값. 수집기를 다시 만들어도 목록은 남으므로 이어서 센다 */
let arrivals = 0;

/** 호스트가 그린 원본 줄 */
interface HostRow { key: string; html: string }

/** 원본을 기다리는 채팅. info는 받은 때의 원문이다. 기다리는 사이 가려지면 chat에는 본문이 없다 */
interface PendingChat { chat: ReceivedChat; blocked: boolean; info: ChatInfo }

export interface CollectorDeps {
    adapter: PlatformAdapter;
    /** 걸린 채팅을 넣을 곳. 수집 목록이다 */
    sink: { add(chat: PassedChat): void; update(update: ChatUpdate): void };
    /** 필터 판정. 부를 때의 필터와 설정을 쓴다. 채널은 채팅에 적힌 것이다. 옮긴 뒤에 판정해도 받은 방송의 필터를 쓴다 */
    predicate(chat: ChatInfo, channel: string | null | undefined): ChatPredicateResult;
    /** 사용자 템플릿. 켜져 있으면 원본을 기다리지 않고 바로 그 템플릿으로 그린다 */
    templateMode?(): { custom: boolean; templates: Partial<ChzzkTemplates> };
}

export type Collector = ReturnType<typeof createCollector>;

export function createCollector({ adapter, sink, predicate, templateMode = () => ({ custom: false, templates: {} }) }: CollectorDeps) {
    /** 필터와 설정을 읽기 전에 온 메시지. 바로 판정하면 필터가 비어 모두 탈락한다 */
    let waiting: MessageEvent[] | null = [];
    const verdicts = new CappedMap<string, Verdict | null>(VERDICT_LIMIT);

    /** 채널을 모른 채 걸린 채팅. 다시 판정할 때 쓸 원문과 표시할 원본 줄을 적는다 */
    const provisional = new CappedMap<string, { chat: ChatInfo; channel: string | null | undefined; hostKey?: string }>(VERDICT_LIMIT);

    /** 채팅 하나의 ID. 치지직은 소켓과 화면의 key가 달라 소켓 id로 맞춘다 */
    const idOf = (key: string) => (adapter.type === 'chzzk' && socketIdFromHostKey(key)) || key;

    function decide(key: string, chat: ChatInfo, channel: string | null | undefined): Verdict | null {
        const r = predicate(chat, channel);
        const verdict = r.pass ? { color: r.markerColor, tabs: r.tabIds } : null;
        verdicts.set(key, verdict);
        if (verdict && r.provisional) provisional.set(key, { chat, channel });
        return verdict;
    }

    /**
     * 걸린 채팅을 목록에 넣는다. 넣는 곳은 여기뿐이다. 탭, 차단한 사용자 허용, 원본 줄 표시는 어느 길로 왔든 같다.
     * 시각, 자리, 채널은 길마다 뜻이 달라 받은 때의 값을 넘겨받는다.
     * hostKey는 호스트가 그린 원본 줄의 key. 원본 없이 직접 그린 채팅이면 없다
     */
    function collect(id: string, chat: Omit<PassedChat, 'tabs' | 'allowed'>, hostKey?: string) {
        const verdict = verdicts.get(id);
        sink.add({ ...chat, tabs: verdict?.tabs, ...(hostKey && isBlockedKey(id) ? { allowed: true } : {}) });
        if (!hostKey) return;
        const unsure = provisional.get(id);
        if (unsure) unsure.hostKey = hostKey;
        applyHighlight(hostKey, verdict?.color);
    }

    // 호스트(React)가 줄을 다시 그리며 우리 표시를 떼어내면 다시 붙인다. 표시한 줄이 있는 목록을 감시한다
    let markedList: Element | null = null;
    const marks = new MutationObserver(records => {
        for (const { target } of records) {
            const hostKey = (target as HTMLElement).getAttribute?.(CHAT_ATTR.KEY);
            if (!hostKey || (target as HTMLElement).classList.contains(PROCESSED_CHAT_CLASS)) continue;
            const color = verdicts.get(idOf(hostKey))?.color;
            if (color) mark(target as HTMLElement, color);
        }
    });
    function mark(row: HTMLElement, color: string) {
        row.style.setProperty('--tbc-marker-color', color);
        row.classList.add(PROCESSED_CHAT_CLASS);
    }
    function applyHighlight(key: string, color: string | undefined) {
        if (!color) return;
        document.querySelectorAll<HTMLElement>(`[${CHAT_ATTR.KEY}="${CSS.escape(key)}"]`).forEach(row => {
            if (row.closest(`#${cloneListId(adapter.type)}`)) return;
            mark(row, color);
            if (!row.parentElement || row.parentElement === markedList) return;
            markedList = row.parentElement;
            marks.disconnect();
            marks.observe(markedList, { attributes: true, attributeFilter: ['class'], subtree: true });
        });
    }

    /** 화면 경로에서 가려진 채팅의 상태. 소켓 경로는 가림 신호(94008)를 쓴다 */
    const covered = new CappedMap<string, string>(VERDICT_LIMIT);
    /** 마지막으로 본 상태와 달라졌으면 가림 신호가 온 것처럼 목록에 알린다. 상태를 모르면 그대로 둔다 */
    function followStatus(id: string, status: string | undefined, original: TbcChatPassedMessage['original']) {
        if (!status || status === (covered.get(id) ?? 'NORMAL')) return;
        if (status !== 'NORMAL') {
            covered.set(id, status);
            sink.update({ key: id, blind: { id, blindType: status } });
            return;
        }
        covered.delete(id);
        sink.update({ key: id, blind: { id, blindType: 'CANCEL', ...(original ? { message: { content: original.message, emojis: original.emojis } } : {}) } });
    }

    /** 화면 경로. 원본 줄의 복제에서 읽어 판정한다 */
    function processElement(element: HTMLElement, { key, time, prevKey, channel, initial, status, original }: TbcChatPassedMessage) {
        const id = idOf(key);
        if (verdicts.has(id)) {
            // 가상 스크롤로 다시 나타났거나, 가려지거나 풀렸다. 표시를 다시 붙이고 상태를 따라간다
            followStatus(id, status, original);
            applyHighlight(key, verdicts.get(id)?.color);
            return;
        }
        const cleanbot = status === 'CBOTBLIND' ? original : undefined;
        // adapter.extract은 부모의 id를 본다
        const wrapper = document.createElement('div');
        wrapper.id = `tbc-${adapter.type}-chat-list-wrapper`;
        wrapper.append(element);
        const chat = adapter.extract(element);
        if (!chat) return; // 채팅으로 읽지 못했다. 다시 오면 다시 읽어 본다
        // 줄에는 안내 문구만 있다. 소켓 경로처럼 원문으로 판정한다
        if (cleanbot) chat.textContents = [stripEmojiTokens(cleanbot.message, cleanbot.emojis)];
        const from = channel ?? element.getAttribute(CHAT_ATTR.FROM);
        const verdict = decide(id, chat, from);
        if (!verdict) return;
        adapter.prepareChatClone(element);
        if (cleanbot) coverCleanbot(element, chat.nickName, cleanbot);
        const badges = archiveBadgesOf(adapter.type, element, chat);
        collect(id, {
            clone: element, key, time, prevKey, channel: from,
            nickname: chat.nickName, text: cleanbot ? '' : chat.textContents.filter(Boolean).join(' ').trim(), badges: previewBadgesOf(badges),
            // 처음부터 화면에 있던 채팅은 올라온 시각을 몰라(트위치) 보관하지 않는다
            ...(initial ? {} : { archive: { badges, kind: 'chat' as const, marker: verdict.color } }),
        }, key);
        if (cleanbot) covered.set(id, 'CBOTBLIND');
        else followStatus(id, status, original);
    }

    // 소켓 모드 (chzzk 라이브) — 채팅 소켓 탭이 살아 있으면 HTML 대신 소켓 채팅을 필터하고
    // 템플릿 렌더러로 그린다. 소켓 채팅이 한 번도 안 오면 socketActive가 false로 남아
    // 아래 HTML 경로가 그대로 동작한다 (자동 fallback).
    const socketMode = adapter.type === 'chzzk' && isSocketRenderEnabled();
    let socketActive = false;
    // 넘긴 채팅의 원본 — 나중에 블라인드 이벤트가 오면 상태만 바꿔 다시 그린다.
    // 오래된 것부터 버린다: 블라인드는 대개 올라온 직후에 오고, Container도 maxChats로 잘린다.
    // 걸린 채팅만 센다. 판정 기록(VERDICT_LIMIT)과 합치면 걸리지 않은 채팅이 이것을 밀어낸다.
    const PASSED_SOCKET_CHAT_LIMIT = 3000;
    const passedSocketChats = new CappedMap<string, ChzzkSocketChat>(PASSED_SOCKET_CHAT_LIMIT);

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
    const isBlockedKey = (id: string) => blockedUids.size > 0 && blockedUids.has(uidOfChatId(id));
    // 줄의 html을 통째로 들고 있어 적게 둔다
    const RECENT_HOST_HTML_LIMIT = 300;
    const builtAwaitingNative = new CappedMap<string, number>(RECENT_HOST_HTML_LIMIT);
    // 드물게 원본이 소켓보다 먼저 온다(shadow 실측 0ms 짝). 그때를 위해 최근 원본을 잠깐 기억.
    const recentHostHtml = new CappedMap<string, HostRow>(RECENT_HOST_HTML_LIMIT);

    /** hostKey는 호스트가 그린 원본 줄의 key. 원본이 오지 않았으면 없다 */
    function collectSocket(chat: ReceivedChat, clone: HTMLElement, hostKey?: string) {
        collect(chat.id, {
            clone,
            key: chat.id,
            time: chat.time,
            arrival: chat.arrival,
            replayed: chat.replayed,
            channel: chat.channel,
            // 소켓 채팅엔 host DOM 형제가 없다. arrival이 없는 지난 채팅은 목록에 없는 key를 주면
            // 시각 기준 위치 추정으로 들어간다.
            prevKey: '',
            nickname: toChatInfo(chat).nickName,
            text: previewText(chat),
            badges: chat.badges,
        }, hostKey);
    }

    // 번갈아 배경의 짝 — 그릴 때 정해 둔다. 새 채팅이 앞에 들어오는 목록이라 순번(nth-child)으로
    // 칠하면 채팅마다 전체 색이 뒤집힌다. 블라인드로 다시 그려도 같은 짝이 되게 id로 기억한다.
    const altById = new CappedMap<string, boolean>(PASSED_SOCKET_CHAT_LIMIT);
    let nextAlt = false;
    function altOf(id: string): boolean {
        let alt = altById.get(id);
        if (alt === undefined) {
            alt = nextAlt;
            nextAlt = !nextAlt;
            altById.set(id, alt);
        }
        return alt;
    }

    /**
     * 직접 그리기 — 사용자 템플릿이 켜져 있으면 그 템플릿, 아니면 기본 템플릿.
     * 스타일 설정(chzzk-style)이 쓰는 표시를 붙인다: 수집 표시 색, 번갈아 배경의 짝.
     */
    function renderBuilt(chat: ChzzkSocketChat): HTMLElement {
        const mode = templateMode();
        const el = renderChzzkChat(chat, mode.custom ? { templates: mode.templates } : {});
        const color = verdicts.get(chat.id)?.color;
        if (color) {
            el.classList.add('tbc-chat--marked');
            el.style.setProperty('--tbc-marker-color', color);
        }
        if (altOf(chat.id)) el.classList.add('tbc-chat--alt');
        return el;
    }

    /** 호스트가 그린 줄의 복제. html을 읽지 못하면 null */
    function rowOf(html: string): HTMLElement | null {
        const tmpl = document.createElement('template');
        tmpl.innerHTML = html;
        return tmpl.content.firstElementChild as HTMLElement | null;
    }
    /** 수집 창에 넣을 모양으로 고친 복제 */
    function nativeClone(html: string): HTMLElement | null {
        const el = rowOf(html);
        if (el) adapter.prepareChatClone(el);
        return el;
    }

    /**
     * 원본을 복제하지 않고 직접 그릴 채팅. 클린봇이 가린 채팅의 원본에는 안내 문구만 있거나(클린봇 켬) 원문만 있다(끔).
     * 원문이 접힌 모양으로 넣어야 눌러서 볼 수 있고, 펼지 접을지는 수집 창이 설정(chzzkCleanbot)대로 정한다.
     */
    const drawsOwn = (chat: ChzzkSocketChat) => templateMode().custom || chat.status === 'CBOTBLIND';

    /**
     * 원본을 기다리던 채팅의 결말. row가 있으면 host가 그린 것, 없으면 기다리다 끝난 것.
     */
    function settle(chat: ReceivedChat, blocked: boolean, row: HostRow | null) {
        if (row) {
            // 직접 그릴 채팅의 원본이 왔으면 우리 모양으로 넣는다 (기다린 차단 사용자, 소켓보다 먼저 온 줄)
            const clone = drawsOwn(chat) ? renderBuilt(chat) : nativeClone(row.html);
            if (clone) { collectSocket(chat, clone, row.key); return; }
        }
        // 차단한 사용자는 host가 안 그리면 우리도 안 넣는다.
        if (blocked) return;
        collectSocket(chat, renderBuilt(chat));
        builtAwaitingNative.set(chat.id, Date.now());
    }

    function resolvePending(id: string, row: HostRow | null) {
        const p = pendingNative.get(id);
        if (!p) return;
        if (takePending(p)) settle(p.chat, p.blocked, row);
    }

    /** 기다리던 채팅을 꺼내 판정한다 */
    function takePending(p: PendingChat & { timer: ReturnType<typeof setTimeout> }): boolean {
        clearTimeout(p.timer);
        pendingNative.delete(p.chat.id);
        return judge(p);
    }

    /** 필터 판정. 원본을 기다리는 사이 필터가 바뀔 수 있어, 받은 때가 아니라 창에 넣기 직전에 한 번만 한다 */
    function judge({ chat, info }: PendingChat): boolean {
        if (!decide(chat.id, info, chat.channel)) return false;
        passedSocketChats.set(chat.id, chat);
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
        if (templateMode().custom) return true;
        const chat = passedSocketChats.get(id);
        // 그사이 블라인드됐으면 원본(블라인드 전 모습일 수 있음)으로 바꾸지 않는다.
        if (!chat || chat.status !== 'NORMAL' || Date.now() - at > LATE_NATIVE_SWAP_MS) return true;
        const clone = nativeClone(html);
        if (clone) sink.update({ key: id, clone, text: previewText(chat) });
        return true;
    }

    // 다시보기: REST로 미리 받은 채팅. host가 재생에 맞춰 원본을 그리는 순간 이걸로 판정한다
    // (받은 시점과 표시 시점 사이에 필터가 바뀔 수 있어 판정을 미룬다). 시점·모양은 원본 그대로.
    const VOD_CHAT_LIMIT = 5000;
    const vodChats = new CappedMap<string, ReceivedChat>(VOD_CHAT_LIMIT);

    function rememberVodChats(chats: ChzzkSocketChat[], videoNo?: string) {
        for (const chat of chats) vodChats.set(chat.id, { ...chat, channel: videoNo ?? null });
    }

    function processVodChat(chat: ReceivedChat, msg: TbcChatPassedMessage) {
        if (verdicts.has(chat.id)) {
            // 가상 스크롤 재등장. 판정은 이미 끝났다. 표시만 다시 붙인다
            applyHighlight(msg.key, verdicts.get(chat.id)?.color);
            return;
        }
        const info = toChatInfo(chat);
        if (!decide(chat.id, info, chat.channel ?? msg.channel)) return;
        collect(chat.id, {
            clone: (drawsOwn(chat) ? null : nativeClone(msg.html)) ?? renderBuilt(chat),
            key: chat.id,
            time: msg.time,
            // 다시보기는 host DOM 순서를 그대로 따른다 (HTML 경로와 같다).
            prevKey: msg.prevKey,
            // 줄에 적힌 것은 그려진 때의 주소다. 옮긴 뒤 늦게 그려진 앞 영상의 줄이면 틀린다
            channel: chat.channel ?? msg.channel,
            nickname: info.nickName,
            text: previewText(chat),
            badges: chat.badges,
        }, msg.key);
    }

    function applyBlind(event: ChzzkBlindEvent) {
        const pending = pendingNative.get(event.id);
        if (pending) {
            // 기다리던 원본은 블라인드 전 모습일 수 있으니 바로 직접 그린다. 차단 사용자는 host가 그릴지(권한)
            // 아직 모른다. 상태만 바꾸고 계속 기다린다.
            pending.chat = { ...pending.chat, ...applyBlindEvent(pending.chat, event) };
            if (!pending.blocked && takePending(pending)) collectSocket(pending.chat, renderBuilt(pending.chat));
            return;
        }
        const prev = passedSocketChats.get(event.id);
        if (!prev) { sink.update({ key: event.id, blind: event }); return; }
        // 필터 판정은 원문 기준으로 정했으므로 다시 하지 않는다 — 표시만 바꾼다.
        const next = applyBlindEvent(prev, event);
        passedSocketChats.set(next.id, next);
        builtAwaitingNative.delete(next.id);
        // native로 넣었던 채팅도 블라인드되면 직접 그린 모양으로 바뀐다 (원본 복제본은 스냅샷이라).
        sink.update({ key: next.id, clone: renderBuilt(next), text: previewText(next) });
    }

    /**
     * 채널을 몰라 버린 지난 채팅의 id. 우리가 뜨기 직전에 소켓으로 온 채팅은 줄이 그 뒤에 그려진다. 소켓으로는 다시 오지
     * 않으므로 줄이 오면 그것으로 수집한다. 채팅방이 바뀌면 그 앞의 것은 떠난 방송의 채팅이라 잊는다
     */
    const unplaced = new Set<string>();
    let unplacedRoom: string | undefined;
    function rememberUnplaced(chats: ChzzkSocketChat[]) {
        for (const { id, chatChannelId } of chats) {
            if (chatChannelId !== unplacedRoom) unplaced.clear();
            unplacedRoom = chatChannelId;
            unplaced.add(id);
        }
    }

    function processSocketMessage(msg: TbcSocketChatMessage) {
        if (msg.kind === 'vod-chats') { rememberVodChats(msg.chats, msg.videoNo); return; }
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
        if (msg.kind === 'blind') { applyBlind(msg.event); return; }
        if (msg.kind !== 'chats') return;
        // 채널을 적지 않던 버전(2.37.1까지)이 기억한 지난 채팅. 앞 방송의 것이 섞여 있어도 알 수 없다
        if ((msg.action as string) === TBC_SOCKET_REPLAY_ACTION && !msg.channelId) { rememberUnplaced(msg.chats); return; }
        // 연결됐다는 신호만으로는 켜지 않는다. 채팅을 읽지 못하는데 켜면 화면의 줄까지 버려 아무것도 수집되지 않는다
        socketActive = true;
        // 확장 업데이트 전부터 열려 있던 페이지는 채널을 적지 않는다. 받은 때 보던 채널로 본다
        const channel = msg.channelId ?? adapter.getCurrentChannelId();
        const replayed = (msg.action as string) === TBC_SOCKET_REPLAY_ACTION;
        for (const [i, received] of msg.chats.entries()) {
            // 탭이 순서를 적지 않았으면 지금 온 것만 여기서 센다. 넘겨받은 것은 언제 왔는지 알 수 없어 시각으로 자리를 찾는다
            const arrival = msg.arrival !== undefined ? msg.arrival + i : msg.recent || replayed ? undefined : ++arrivals;
            const chat: ReceivedChat = { ...received, channel, arrival, replayed };
            // 새로고침하거나 끊긴 사이에 가려진 채팅은 신호 없이 가려진 상태로 온다. 클린봇은 처음부터 그 상태로 온다
            if (msg.recent && chat.status !== 'NORMAL' && chat.status !== 'CBOTBLIND'
                && passedSocketChats.get(chat.id)?.status !== chat.status) applyBlind({ id: chat.id, blindType: chat.status });
            if (verdicts.has(chat.id) || pendingNative.has(chat.id)) continue;
            const blocked = blockedUids.has(chat.uid);
            const p: PendingChat = { chat, blocked, info: toChatInfo(chat) };
            // 직접 그릴 채팅은 원본을 기다리지 않는다 (차단 사용자만 예외).
            if (drawsOwn(chat) && !blocked) {
                // 줄이 먼저 왔으면 그 줄에도 표시한다
                if (judge(p)) collectSocket(chat, renderBuilt(chat), recentHostHtml.get(chat.id)?.key);
                continue;
            }
            const id = chat.id;
            const early = recentHostHtml.get(id);
            if (early !== undefined) { if (judge(p)) settle(chat, blocked, early); continue; }
            // 차단 사용자는 직접 그리기로 넘어가지 않는다 — 기한까지 원본이 안 오면 조용히 버린다.
            waitForNative(p);
        }
    }

    /**
     * 확장을 업데이트한 페이지에는 위 요청을 모르는 옛 버전의 페이지 쪽 스크립트(2.37.1까지)가 남아 있다. 옛 스크립트는
     * 줄에 채널을 적지 않으므로, 채널이 없는 줄만 직접 읽어 보낸다. 안 읽으면 업데이트하는 동안 올라온 채팅이 빠진다.
     * 어느 방송의 줄인지는 알 수 없어 지금 보는 방송의 것으로 본다
     */
    function requestOldRows() {
        const { chatRoomLive, chatRoomVod } = getPlatformConfig(adapter.type).selectors;
        const room = selectElement(chatRoomLive) ?? selectElement(chatRoomVod);
        let prevKey: string | null = null;
        for (const row of room?.querySelectorAll<HTMLElement>(`[${CHAT_ATTR.KEY}]`) ?? []) {
            if (row.closest(`#${cloneListId(adapter.type)}`)) continue;
            const key = row.getAttribute(CHAT_ATTR.KEY)!;
            if (!row.hasAttribute(CHAT_ATTR.FROM)) window.postMessage({
                action: TBC_CHAT_PASSED_ACTION, key, time: Number(row.getAttribute(CHAT_ATTR.TIME)) || 0, prevKey, channel: null, html: row.outerHTML, initial: true,
            } satisfies TbcChatPassedMessage, '*');
            prevKey = key;
        }
    }

    function handleMessage(e: MessageEvent) {
        if (e.source !== window) return;
        if (waiting) {
            const action = e.data?.action;
            if (action !== TBC_SOCKET_CHAT_ACTION && action !== TBC_SOCKET_REPLAY_ACTION && action !== TBC_CHAT_PASSED_ACTION) return;
            waiting.push(e);
            if (waiting.length > VERDICT_LIMIT) waiting.shift();
            return;
        }
        if (socketMode && (e.data?.action === TBC_SOCKET_CHAT_ACTION || e.data?.action === TBC_SOCKET_REPLAY_ACTION)) {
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
                resolvePending(id, msg);
            } else if (swapToNative(id, msg.html)) {
                // 직접 그렸던 채팅을 원본으로 교체함
            } else if (!verdicts.has(id) && (msg.initial || unplaced.has(id))) {
                // 우리가 뜨기 전부터 화면에 있었거나 소켓으로 받은 것을 버린 줄. 기다려도 소켓으로는 오지 않는다
                const row = rowOf(msg.html);
                if (row) processElement(row, msg);
                return;
            } else if (!verdicts.has(id)) {
                recentHostHtml.set(id, { key: msg.key, html: msg.html });
            }
            applyHighlight(msg.key, verdicts.get(id)?.color);
            return;
        }

        // inject.ts가 보낸 outerHTML 파싱 (host DOM은 virtual window로 unmount 가능).
        const original = rowOf(msg.html);
        if (original) processElement(original, msg);
    }

    window.addEventListener('message', handleMessage);
    // 차단 목록과 영상의 채널은 페이지를 열 때 한 번만 오고 우리는 대개 그 뒤에 뜬다. 기억해 둔 것을 달라고 한다.
    // 껐다 켤 때도 여기서 묻는다. 답은 보관함과 filter-channel도 듣는다. 둘은 처음에 한 번만 묻는다
    window.postMessage({ action: TBC_PAGE_STATE_REQUEST }, '*');
    // 우리보다 먼저 온 채팅. 치지직은 소켓이 연결되면 최근 채팅을 한 번에 보내는데 우리는 대개 그 뒤에 뜬다.
    // 소켓이 이미 열린 뒤 설치됐거나 소켓이 없는 플랫폼은 화면에 있는 줄을 읽는다
    if (socketMode) window.postMessage({ action: TBC_SOCKET_REPLAY_REQUEST }, '*');
    window.postMessage({ action: TBC_SCREEN_CHATS_REQUEST }, '*');
    requestOldRows();

    // 소켓 경로 검증용. 화면에는 영향 없이 비교 로그만 남긴다
    const stopShadow = adapter.type === 'chzzk' && isSocketShadowEnabled()
        ? startChzzkSocketShadow(node => adapter.extract(node), chat => predicate(chat, adapter.getCurrentChannelId()))
        : undefined;

    return {
        /** 필터와 설정을 다 읽었다. 그동안 온 채팅을 순서대로 판정한다 */
        ready() {
            const queued = waiting ?? [];
            waiting = null;
            queued.forEach(handleMessage);
        },
        /** 원본을 기다리던 채팅을 지금 넣는다. 방송을 떠나기 직전에 부른다 */
        settle() {
            for (const id of [...pendingNative.keys()]) if (!pendingNative.get(id)!.blocked) resolvePending(id, null);
        },
        /** 이미 판정한 것으로 적는다. 저장소에서 불러온 채팅을 비울 때, 다시 나타나도 들어오지 않게 */
        know(keys: string[]) {
            for (const id of keys.map(idOf)) if (!verdicts.get(id)) verdicts.set(id, {});
        },
        /**
         * 다시보기의 채널을 뒤늦게 알았을 때 다시 판정한다. 비운 채팅은 그대로 둔다.
         * 걸린 채팅은 적어 둔 원문으로 탭만 고친다. 채널용 필터는 다른 탭에도 걸리게 하거나, 제외 필터라면 빼기도 한다.
         * 걸리지 않은 채팅은 원문이 없어 화면에 있는 줄을 다시 달라고 한다
         */
        retry() {
            const unsure = [...provisional];
            provisional.clear();
            for (const [id, { chat, channel, hostKey }] of unsure) {
                const before = verdicts.get(id)?.tabs ?? [];
                const verdict = decide(id, chat, channel);
                const tabs = verdict?.tabs ?? [];
                if (!verdict || tabs.join() !== before.join()) sink.update({ key: id, tabs });
                // 걸리지 않게 됐어도 판정한 것으로 남긴다. 아래에서 다시 달라고 할 것은 처음부터 걸리지 않은 채팅이다
                if (!verdict) verdicts.set(id, {});
                else if (hostKey) applyHighlight(hostKey, verdict.color);
            }
            const missed = [...verdicts].filter(([, v]) => !v);
            for (const [id] of missed) verdicts.delete(id);
            if (missed.length) window.postMessage({ action: TBC_SCREEN_CHATS_REQUEST }, '*');
        },
        /** 판정 기록을 지운다. 목록을 버릴 때(방송 이동, 되감기) 함께 부른다. 따로 지우면 창은 비었는데 채팅은 버려진다 */
        forget() {
            pendingNative.forEach(p => clearTimeout(p.timer));
            for (const m of [pendingNative, verdicts, provisional, covered, passedSocketChats, builtAwaitingNative, recentHostHtml, altById, unplaced]) m.clear();
        },
        /** 넘긴 채팅을 지금 템플릿으로 다시 그린다. 소켓 원본이 없으면(새로고침 전 채팅, 화면 경로) null */
        draw(key: string): HTMLElement | null {
            const chat = passedSocketChats.get(key) ?? vodChats.get(key);
            return chat ? renderBuilt(chat) : null;
        },
        stop() {
            window.removeEventListener('message', handleMessage);
            pendingNative.forEach(p => clearTimeout(p.timer));
            marks.disconnect();
            stopShadow?.();
        },
    };
}
