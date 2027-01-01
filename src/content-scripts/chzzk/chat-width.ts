/**
 * 치지직 전용. 채팅창의 영상 쪽 가장자리를 끌어 폭을 바꾼다.
 *
 * 라이브와 다시보기 모두 [영상, aside]가 flex row이고 aside만 폭이 고정(353px)이라, aside 폭만 바꾸면 영상이
 * 나머지를 채운다(2026-12-31 실측). 폭은 chat-side.ts와 같은 이유로 치지직 노드가 아니라 <html>의 속성과
 * CSS 변수로 건다. 적용하지 않는 화면(창으로 띄운 채팅, 세로 배치, 꺼진 채널)은 style.css가 거른다.
 *
 * 설정(CHAT_RESIZE_KEY)을 켠 사용자만. 끄면 손잡이를 걷고 치지직 기본 폭으로 두되, 저장한 폭은 남겨 다시 켜면 그대로 쓴다.
 * 저장한 값이 없거나 읽을 수 없는 값이면 치지직 기본 폭이다. 폭은 채널과 무관하게 하나라 방송을 옮겨도 그대로다.
 */
import { onStorageChange } from '@/utils/extension-api';
import { CHAT_SIDE_ATTR } from './chat-side';

export const CHAT_RESIZE_KEY = 'chzzkChatResize';
export const CHAT_WIDTH_KEY = 'chzzkChatWidth';
/** 스위치와 변수, 손잡이 id. `src/entrypoints/chzzk.content/style.css`와 짝. */
export const CHAT_WIDTH_ATTR = 'data-tbc-chzzk-chat-width';
export const CHAT_WIDTH_VAR = '--tbc-chat-w';
export const HANDLE_ID = 'tbc-chat-width-handle';

/** 치지직 기본 폭. 이보다 좁히지 않는다(입력창과 후원 카드가 이 폭에 맞춰져 있다) */
export const HOST_WIDTH = 353;
/** 기본 폭에 이만큼 가까우면 기본 폭으로 되돌린 것으로 본다 */
const SNAP = 8;
const ASIDE = 'aside#aside-chatting, aside#vod-aside';

/** 끌어 온 폭을 저장할 값으로. null은 치지직 기본 폭. 최대는 창의 절반(style.css의 50vw와 같다) */
export function clampChatWidth(width: number, viewport: number): number | null {
    const w = Math.round(Math.min(width, viewport / 2));
    return Number.isFinite(w) && w > HOST_WIDTH + SNAP ? w : null;
}

export function applyChatWidth(raw: unknown, root: HTMLElement = document.documentElement): void {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > HOST_WIDTH) {
        root.style.setProperty(CHAT_WIDTH_VAR, `${raw}px`);
        root.setAttribute(CHAT_WIDTH_ATTR, '');
    } else {
        root.style.removeProperty(CHAT_WIDTH_VAR);
        root.removeAttribute(CHAT_WIDTH_ATTR);
    }
}

function save(width: number | null) {
    // 연결이 끊긴 스크립트에서는 바로 던지고, 저장 공간 문제는 거절로 온다. 화면의 폭은 그대로 두고 기록만 남긴다
    try {
        (width === null ? browser.storage.local.remove(CHAT_WIDTH_KEY) : browser.storage.local.set({ [CHAT_WIDTH_KEY]: width }))
            .catch(e => console.warn('[tbcv2] chat width write rejected', e));
    } catch (e) {
        console.warn('[tbcv2] chat width write failed', e);
    }
}

/** 저장한 폭을 적용하고 손잡이를 붙인다. 돌려준 함수를 부르면 손잡이를 걷고, disconnected면 폭도 되돌린다 */
export function setupChatWidth(): (disconnected: boolean) => void {
    let drag: { x: number; width: number; sign: 1 | -1; pointer: number; next?: number | null } | null = null;
    let on = false;
    /** 저장되어 있거나 방금 끌어 놓은 폭 */
    let width: unknown = null;
    // 처음 읽는 사이에 바뀐 키는 읽은 값이 옛것이다
    const changed = new Set<string>();
    let stopped = false;

    // 확장이 다시 들어온 탭에 남은 손잡이
    document.getElementById(HANDLE_ID)?.remove();
    const handle = document.createElement('div');
    handle.id = HANDLE_ID;

    const finish = () => {
        const next = drag?.next;
        drag = null;
        handle.removeAttribute('data-dragging');
        if (next === undefined) return; // 누르기만 했으면 저장하지 않는다
        width = next;
        save(next);
    };
    handle.addEventListener('mousedown', e => e.preventDefault()); // 끄는 동안 글자가 선택되지 않게
    handle.addEventListener('pointerdown', e => {
        const aside = handle.parentElement;
        if (e.button !== 0 || drag || !aside) return;
        const left = document.documentElement.getAttribute(CHAT_SIDE_ATTR) === 'left';
        drag = { x: e.clientX, width: aside.getBoundingClientRect().width, sign: left ? 1 : -1, pointer: e.pointerId };
        handle.setAttribute('data-dragging', '');
        // 광고(iframe) 위로 가거나 창 밖에서 놓아도 신호를 받는다
        handle.setPointerCapture?.(e.pointerId);
    });
    handle.addEventListener('pointermove', e => {
        if (!drag || e.pointerId !== drag.pointer || e.clientX === drag.x && drag.next === undefined) return;
        drag.next = clampChatWidth(drag.width + drag.sign * (e.clientX - drag.x), window.innerWidth);
        applyChatWidth(drag.next);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        handle.addEventListener(type, e => { if (drag?.pointer === e.pointerId) finish(); });
    }
    handle.addEventListener('dblclick', () => { width = null; applyChatWidth(null); save(null); });

    // 채팅창은 늦게 뜨고, 방송을 옮기면 새로 만들어지기도 한다. 끄는 중에 사라졌으면 그때까지의 폭을 저장한다
    const attach = () => {
        if (!on) return;
        if (drag && !handle.isConnected) finish();
        const aside = document.querySelector(ASIDE);
        if (aside && handle.parentElement !== aside) aside.append(handle);
    };
    const timer = window.setInterval(attach, 1000);

    function update() {
        if (on) { attach(); if (!drag) applyChatWidth(width); return; }
        if (drag) finish();
        handle.remove();
        applyChatWidth(null);
    }
    function take(key: string, value: unknown) {
        if (key === CHAT_RESIZE_KEY) on = value === 'on';
        else width = value;
    }
    const KEYS = [CHAT_RESIZE_KEY, CHAT_WIDTH_KEY];
    const stopWatching = onStorageChange(changes => {
        const keys = KEYS.filter(k => k in changes);
        for (const k of keys) { changed.add(k); take(k, changes[k].newValue); }
        if (keys.length) update();
    });
    browser.storage.local.get(KEYS)
        .then(r => {
            if (stopped) return;
            for (const k of KEYS) if (!changed.has(k)) take(k, r[k]);
            update();
        })
        .catch(e => console.warn('[tbcv2] chat width read failed', e)); // 꺼진 것으로 둔다

    return disconnected => {
        stopped = true;
        window.clearInterval(timer);
        stopWatching();
        if (drag) finish();
        handle.remove();
        if (disconnected) applyChatWidth(null);
    };
}
