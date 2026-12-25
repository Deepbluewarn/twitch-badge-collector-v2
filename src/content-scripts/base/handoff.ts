/**
 * 표시 방식을 바꿀 때(chzzk/content-script.tsx) 옛 창이 하던 일을 새 창에 넘긴다.
 *
 * 화면에 보이던 채팅은 salvage.ts가 넘기지만, 그것만으로는 전환 중의 채팅이 빠진다.
 *  - 옛 창이 필터는 통과시켰지만 원본이 그려지기를 기다리던 채팅(소켓 모드, 최대 1.2초)
 *  - 옛 창을 걷고 새 창이 필터를 다 읽을 때까지 온 채팅
 * 이미 넘긴 채팅의 기록도 이어받아야, 전환 뒤에 블라인드된 채팅이 수집 창에서도 가려진다.
 */
import { TBC_CHAT_PASSED_ACTION, TBC_SOCKET_CHAT_ACTION } from '@/interfaces/chat-attributes';

/** 새 창이 끝내 뜨지 않으면 모으기를 그만둔다 */
const EXPIRE_MS = 5000;

let queue: MessageEvent[] | null = null;
let carried: unknown = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function collect(e: MessageEvent) {
    if (e.source !== window) return;
    const action = e.data?.action;
    if (action === TBC_CHAT_PASSED_ACTION || action === TBC_SOCKET_CHAT_ACTION) queue?.push(e);
}

/** 이때부터 채팅은 창이 아니라 여기에 모인다 */
export function beginHandoff() {
    clearTimeout(timer);
    timer = setTimeout(endHandoff, EXPIRE_MS);
    if (queue) return;
    queue = [];
    window.addEventListener('message', collect);
}

export function endHandoff() {
    clearTimeout(timer);
    window.removeEventListener('message', collect);
    queue = null;
    carried = null;
}

export const isHandingOff = () => queue !== null;

/** 옛 창이 물러나며 남기는 상태. 전환 중이 아니면 버린다 */
export function carryState(state: unknown) {
    if (queue) carried = state;
}

export function takeState<T>(): T | null {
    const s = carried as T | null;
    carried = null;
    return s;
}

/** 모아 둔 채팅을 온 순서대로 내주고 전환을 끝낸다 */
export function takeQueued(): MessageEvent[] {
    const q = queue ?? [];
    endHandoff();
    return q;
}
