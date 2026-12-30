// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

vi.mock('@/content-scripts/chzzk/socket-shadow', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/content-scripts/chzzk/socket-shadow')>()),
    isSocketShadowEnabled: () => false,
}));

import useChatStream from './useChatStream';
import { beginHandoff, endHandoff, isHandingOff } from '@/content-scripts/base/handoff';
import type { PlatformAdapter } from '@/platform';
import type { ChzzkSocketChat } from '@/platform/chzzk-socket';
import { TBC_SOCKET_CHAT_ACTION } from '@/interfaces/chat-attributes';

const adapter = { type: 'chzzk', extract: () => undefined, prepareChatClone: () => {}, getCurrentChannelId: () => 'a' } as unknown as PlatformAdapter;
const chat = (n: number): ChzzkSocketChat => ({
    id: `u${n}_${n}`, uid: `u${n}`, time: n, type: 1, status: 'NORMAL', nickname: `n${n}`, anonymous: false, message: `m${n}`,
    emojis: {}, badges: [], verified: false, userRoleCode: 'common_user', extras: {},
});
const send = (data: object) => window.dispatchEvent(new MessageEvent('message', { data: { action: TBC_SOCKET_CHAT_ACTION, ...data }, source: window }));
const say = (n: number) => send({ kind: 'chats', chats: [chat(n)] });

/** 필터는 ready 전에는 비어 있어 모두 탈락시킨다(useFilterGroup) */
function pane(ready: boolean) {
    const passed = vi.fn(), updated = vi.fn();
    let loaded = ready;
    const h = renderHook(({ r }) => useChatStream(adapter, () => ({ pass: loaded }), passed, updated, undefined, r), { initialProps: { r: ready } });
    return { passed, updated, unmount: h.unmount, keys: () => passed.mock.calls.map(c => c[0].key), load: () => { loaded = true; h.rerender({ r: true }); } };
}

describe('표시 방식을 바꿀 때 채팅 이어받기', () => {
    beforeEach(() => { localStorage.setItem('tbc:socket-render', '1'); vi.useFakeTimers(); });
    afterEach(() => { endHandoff(); vi.useRealTimers(); localStorage.clear(); });

    it('원본을 기다리던 채팅, 창이 없던 동안의 채팅, 필터를 읽기 전의 채팅이 모두 한 번씩 들어온다', () => {
        const a = pane(true);
        say(1);
        beginHandoff();
        say(2);
        a.unmount();
        say(3);
        const b = pane(false);
        say(4);
        b.load();
        say(5);
        vi.advanceTimersByTime(1300);
        expect(a.keys()).toEqual([]);
        expect(b.keys()).toEqual(['u1_1', 'u2_2', 'u3_3', 'u4_4', 'u5_5']);
        b.unmount();
    });
    it('새 창이 필터를 늦게 읽어도 원본을 기다리던 채팅이 빠지지 않는다', () => {
        const a = pane(true);
        say(1);
        beginHandoff();
        a.unmount();
        const b = pane(false);
        vi.advanceTimersByTime(1300);
        expect(b.keys()).toEqual([]);
        b.load();
        vi.advanceTimersByTime(1300);
        expect(b.keys()).toEqual(['u1_1']);
        b.unmount();
    });
    it('처음 뜰 때도 필터와 설정을 읽기 전의 채팅은 읽은 뒤에 판정한다', () => {
        const a = pane(false);
        say(1);
        vi.advanceTimersByTime(1300);
        expect(a.keys()).toEqual([]);
        a.load();
        say(2);
        vi.advanceTimersByTime(1300);
        expect(a.keys()).toEqual(['u1_1', 'u2_2']);
        a.unmount();
    });
    it('옛 창이 넘긴 채팅이 전환 뒤에 블라인드되면 새 창에서도 가린다', () => {
        const a = pane(true);
        say(1);
        vi.advanceTimersByTime(1300);
        expect(a.keys()).toEqual(['u1_1']);
        beginHandoff();
        a.unmount();
        const b = pane(true);
        send({ kind: 'blind', event: { id: 'u1_1', uid: 'u1', time: 1, status: 'BLIND' } });
        expect(b.updated).toHaveBeenCalledOnce();
        expect(b.updated.mock.calls[0][0]).toMatchObject({ key: 'u1_1', text: '' });
        b.unmount();
    });
    it('옛 창이 아직 그리지 못한 최근 채팅을 다시 넘긴다. 비운 채팅은 넘기지 않는다', () => {
        const a = pane(true);
        say(1);
        vi.advanceTimersByTime(1300);
        window.dispatchEvent(new CustomEvent('tbc-chats-cleared'));
        say(2);
        vi.advanceTimersByTime(1300);
        expect(a.keys()).toEqual(['u1_1', 'u2_2']);
        beginHandoff();
        a.unmount();
        const b = pane(true);
        expect(b.keys()).toEqual(['u2_2']);
        b.unmount();
    });
    it('새 창이 뜨지 않으면 5초 뒤 그만둔다. 평소에 창을 걷으면 넘기지 않는다', () => {
        beginHandoff();
        vi.advanceTimersByTime(5100);
        expect(isHandingOff()).toBe(false);
        const a = pane(true);
        say(1);
        a.unmount();
        const b = pane(true);
        vi.advanceTimersByTime(1300);
        expect(b.keys()).toEqual([]);
        b.unmount();
    });
});
