import { CHAT_ATTR, cloneListId } from '@/interfaces/chat-attributes';
import { socketIdFromHostKey } from '../chzzk/socket-shadow';

/**
 * 수집 창의 채팅을 누르면 원본 채팅창을 그 채팅으로 옮긴다(일반 설정 jumpToOriginal, 기본 꺼짐).
 * 원본이 남아 있지 않으면 누른 줄만 살짝 흔든다(알림은 띄우지 않는다). 방금 올라온 채팅을 바로 찾는 용도다.
 *
 * 맨 아래에서 조금이라도 올라가 있어야 새 채팅에 밀리지 않는다(2026-12 실측).
 *  - 치지직: 맨 아래를 보는 동안은 화면에 보이는 만큼만 그리고, 올리면 0.1초쯤 뒤 남은 채팅(최대 200개)을 한꺼번에 그린다.
 *    한 번에 크게 올리면 되돌리므로 나눠 올린다(STEP_PX).
 *  - 트위치: 코드로 올린 것은 무시하고 맨 아래로 돌아간다. 휠 이벤트를 받는 순간
 *    맨 아래에서 10px(일부 화면은 24px)보다 더 올라가 있어야 멈춘다(페이지 코드의 handleScrollEvent).
 */
const PAUSE_PX: Record<string, number> = { chzzk: 10, twitch: 30 };
/** 펼쳐지기를 기다리는 한도. 보통 0.1초면 되고, 느린 컴퓨터에서 1초쯤 걸린다 */
const WAIT_MS = 2000;
/** 한 번에 이만큼 줄이 늘면 펼쳐진 것. 새 채팅은 이렇게 한꺼번에 오지 않는다 */
const EXPANDED_ROWS = 10;
/**
 * 한 번에 올리는 거리. 치지직은 스크롤이 한 번에 500px 넘게 위로 움직이면 이전 자리로 되돌린다(페이지 코드 `t-n>500`).
 * 스크롤 이벤트 뒤 다음 프레임에 자리를 기억하므로 몇 프레임 간격으로 나눠 올린다.
 */
const STEP_PX = 400;
const STEP_FRAMES = 3;
/** 이만큼 잇달아 봐도 옮길 것이 없으면 끝낸다. 느린 컴퓨터는 프레임 간격이 길어 시간으로 재지 않는다 */
const STILL_CHECKS = 5;
/** 나눠 올리는 것까지 모두 합친 한도 */
const LIMIT_MS = 5000;
const FLASH_MS = 1500;

/** 원본 줄을 찾는다. 소켓으로 수집한 채팅의 key는 host key의 앞부분(uid_time)이다 */
export function findOriginal(type: string, key: string): HTMLElement | null {
    const list = document.getElementById(`tbc-${type}-chat-list-wrapper`);
    if (!list || !key) return null;
    for (const el of list.querySelectorAll<HTMLElement>(`[${CHAT_ATTR.KEY}]`)) {
        const hostKey = el.getAttribute(CHAT_ATTR.KEY)!;
        if (hostKey === key || (type === 'chzzk' && socketIdFromHostKey(hostKey) === key)) return el;
    }
    return null;
}

function scrollerOf(type: string): HTMLElement | null {
    let el = document.getElementById(`tbc-${type}-chat-list-wrapper`);
    for (; el; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    }
    return null;
}

const nextFrame = () => new Promise<void>(r => requestAnimationFrame(() => r()));

/** 마지막에 누른 것만 유효하다. 기다리는 사이 다른 채팅을 누르면 앞의 것은 그만둔다 */
let latest = 0;

/** cancelled: 찾는 사이 다른 채팅을 눌렀거나 사용자가 직접 스크롤했다 */
export type JumpResult = 'moved' | 'missing' | 'cancelled';

export async function jumpToOriginal(type: string, key: string): Promise<JumpResult> {
    const mine = ++latest;
    const scroller = scrollerOf(type);
    if (!scroller) {
        // 스크롤할 만큼 차지 않았다. 있으면 이미 보인다
        const el = findOriginal(type, key);
        if (el) flash(el);
        return el ? 'moved' : 'missing';
    }
    const list = document.getElementById(`tbc-${type}-chat-list-wrapper`)!;
    if (!findOriginal(type, key)) {
        if (fromBottom(scroller) > 1) {
            // 올려 둔 동안 온 채팅은 받기만 하고 그리지 않는다. 그 채팅이면 맨 아래로 내려 그리게 한다
            if (!isNewer(type, key, list)) return 'missing';
            if (!(await resume(type, scroller, list, key, () => mine === latest))) return 'cancelled';
        }
        // 맨 아래를 볼 때 안 그려진 채팅이 있는 것은 치지직뿐이다. 트위치는 지워진 것이다
        if (type !== 'chzzk' && !findOriginal(type, key)) return 'missing';
    }

    const start = performance.now();
    const rows = list.childElementCount;
    const following = fromBottom(scroller) <= 1;
    // 치지직에서 맨 아래를 따라가던 중일 때만 펼쳐지기를 기다린다
    let ready = type === 'chzzk' && following ? null : start;
    if (following) pause(type, scroller);

    // 사용자가 스크롤하기 시작하면 바로 놓는다
    let released = false;
    const release = (e: Event) => { if (e.isTrusted) released = true; };
    const events = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;
    events.forEach(t => window.addEventListener(t, release, { capture: true, passive: true }));

    let el: HTMLElement | null = null;
    let frame = 0, still = 0;
    while (!released && mine === latest) {
        const found = findOriginal(type, key);
        // host가 줄을 새로 그리면 강조도 옮긴다
        if (found && found !== el) flash(found);
        el = found ?? el;
        const now = performance.now();
        if (ready === null && list.childElementCount - rows >= EXPANDED_ROWS) { ready = now; still = 0; }
        if (frame++ % STEP_FRAMES === 0) still = found && center(type, scroller, found) ? 0 : still + 1;
        if (ready === null ? now - start > WAIT_MS : still >= STILL_CHECKS || now - start > LIMIT_MS) break;
        await nextFrame();
    }
    events.forEach(t => window.removeEventListener(t, release, { capture: true }));
    // 멀리 옮기는 동안 흐려진 강조를 도착한 뒤 다시
    if (el && !released && mine === latest) flash(el);
    if (el) return 'moved';
    if (released || mine !== latest) return 'cancelled';
    if (following) toBottom(scroller);
    return 'missing';
}

const reversed = (scroller: HTMLElement) => getComputedStyle(scroller).flexDirection === 'column-reverse';

/** 맨 아래(최신 채팅)에서 올라온 거리. 치지직은 column-reverse라 맨 아래가 0이고 위로 갈수록 음수다 */
const fromBottom = (scroller: HTMLElement) =>
    reversed(scroller) ? Math.abs(scroller.scrollTop) : scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;

const toBottom = (scroller: HTMLElement) => { scroller.scrollTop = reversed(scroller) ? 0 : scroller.scrollHeight; };

const timeOf = (key: string) => Number(/_(\d+)(?:_|$)/.exec(key)?.[1] ?? NaN);

/** 그려진 원본 어느 것보다도 새 채팅인지. 아니면 오래되어 지워진 것이라 보던 자리를 옮기지 않는다 */
function isNewer(type: string, key: string, list: HTMLElement): boolean {
    const drawn = [...list.querySelectorAll(`[${CHAT_ATTR.KEY}]`)].map(el => el.getAttribute(CHAT_ATTR.KEY)!);
    if (type === 'chzzk') return drawn.every(k => !(timeOf(k) > timeOf(key)));
    // 트위치 key에는 시각이 없다. 수집 창에서 이 채팅 뒤에 온 것이 그려져 있으면 오래된 채팅이다
    const collected = [...document.querySelectorAll(`#${cloneListId(type)} [${CHAT_ATTR.KEY}]`)].map(el => el.getAttribute(CHAT_ATTR.KEY)!);
    const shown = new Set(drawn);
    return !collected.slice(collected.indexOf(key) + 1).some(k => shown.has(k));
}

/** 맨 아래로 내려 밀린 채팅을 그리게 하고 기다린다. 그사이 다른 채팅을 눌렀으면 false */
async function resume(type: string, scroller: HTMLElement, list: HTMLElement, key: string, alive: () => boolean): Promise<boolean> {
    const newest = () => type === 'chzzk' ? list.querySelector(`[${CHAT_ATTR.KEY}]`)?.getAttribute(CHAT_ATTR.KEY) : null;
    const before = newest();
    const start = performance.now();
    do {
        toBottom(scroller);
        if (type === 'twitch') scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: PAUSE_PX[type], bubbles: true }));
        await nextFrame();
        if (!alive()) return false;
        // 치지직은 새 채팅이 하나라도 그려지면 다시 따라가기 시작한 것이다. 나머지는 올려서 펼친다
    } while (!findOriginal(type, key) && (type !== 'chzzk' || newest() === before) && performance.now() - start < WAIT_MS);
    return true;
}

/** 맨 아래를 따라가던 것을 멈춘다 */
function pause(type: string, scroller: HTMLElement) {
    scroller.scrollTop -= PAUSE_PX[type] - fromBottom(scroller);
    if (type === 'twitch') scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -PAUSE_PX[type], bubbles: true }));
}

/**
 * 채팅을 가운데로 한 걸음. 방금 올라온 채팅은 아래에 내용이 없어 맨 아래에 닿는데, 그러면 다시 따라가므로 조금 올려 둔다.
 * scrollIntoView는 바깥 상자까지 스크롤해 호스트 페이지를 밀 수 있어 채팅 목록만 옮긴다.
 * 옮겼으면 true.
 */
function center(type: string, scroller: HTMLElement, el: HTMLElement): boolean {
    const before = scroller.scrollTop;
    const s = scroller.getBoundingClientRect(), r = el.getBoundingClientRect();
    const delta = Math.round((r.top + r.height / 2) - (s.top + s.height / 2));
    const room = Math.max(0, fromBottom(scroller) - PAUSE_PX[type]);
    const move = Math.max(-STEP_PX, Math.min(delta, room));
    if (Math.abs(move) > 1) scroller.scrollTop += move;
    if (fromBottom(scroller) < PAUSE_PX[type] - 1) pause(type, scroller);
    return Math.abs(scroller.scrollTop - before) > 1;
}

/** class나 style을 남기지 않아 host가 다시 그려도 흔적이 없다 */
function flash(el: HTMLElement) {
    el.animate?.([
        { outline: '2px solid rgba(255, 193, 7, 1)', outlineOffset: '-2px', backgroundColor: 'rgba(255, 193, 7, 0.35)' },
        { outline: '2px solid rgba(255, 193, 7, 1)', outlineOffset: '-2px', backgroundColor: 'rgba(255, 193, 7, 0.35)', offset: 0.5 },
        { outline: '2px solid rgba(255, 193, 7, 0)', outlineOffset: '-2px', backgroundColor: 'rgba(255, 193, 7, 0)' },
    ], { duration: FLASH_MS, easing: 'ease-out' });
}

/** 수집 창에서 채팅을 눌렀을 때. 누른 줄이 바로 밝아지고, 원본이 없으면 살짝 흔들린다 */
export async function jumpFrom(type: string, row: HTMLElement): Promise<void> {
    row.animate?.([{ backgroundColor: 'rgba(255, 193, 7, 0.35)' }, { backgroundColor: 'rgba(255, 193, 7, 0)' }], { duration: 500, easing: 'ease-out' });
    if (await jumpToOriginal(type, row.getAttribute(CHAT_ATTR.KEY)!) !== 'missing') return;
    // 움직임 줄이기를 켠 사람에게는 흔드는 대신 잠깐 흐리게
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    row.animate?.(still ? { opacity: [1, 0.4, 1] } : { transform: [0, -4, 4, -3, 3, 0].map(x => `translateX(${x}px)`) }, { duration: 300 });
}

/** 누른 곳이 원본으로 옮길 채팅이면 그 줄. 링크를 눌렀거나 글자를 선택했으면 null */
export function jumpRowOf(target: Element): HTMLElement | null {
    if (target.closest('a[href]')) return null;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return null;
    const row = target.closest<HTMLElement>(`[${CHAT_ATTR.KEY}]`);
    return row?.getAttribute(CHAT_ATTR.KEY) ? row : null;
}
