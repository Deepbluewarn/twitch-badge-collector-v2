// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/content-scripts/chzzk/socket-shadow', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/content-scripts/chzzk/socket-shadow')>()),
    isSocketShadowEnabled: () => false,
}));

import { createCollector, type Collector, type PassedChat } from './collector';
import { createCollectedList } from './collected-list';
import type { PlatformAdapter } from '@/platform';
import type { ChatInfo } from '@/interfaces/chat';
import type { ChzzkSocketChat } from '@/platform/chzzk-socket';
import { TBC_CHAT_PASSED_ACTION, TBC_SCREEN_CHATS_REQUEST, TBC_SOCKET_CHAT_ACTION, TBC_SOCKET_REPLAY_ACTION, TBC_SOCKET_REPLAY_REQUEST } from '@/interfaces/chat-attributes';

vi.stubGlobal('browser', { runtime: { id: 'test' } });

const adapter = {
    type: 'chzzk', getCurrentChannelId: () => 'a', prepareChatClone: () => {},
    extract: (el: HTMLElement) => ({ badges: [], nickName: '가', textContents: [el.textContent] }) as unknown as ChatInfo,
} as unknown as PlatformAdapter;

const chat = (n: number): ChzzkSocketChat => ({
    id: `u${n}_${n}`, uid: `u${n}`, time: n, type: 1, status: 'NORMAL', nickname: `n${n}`, anonymous: false, message: `m${n}`,
    emojis: {}, badges: [], verified: false, userRoleCode: 'common_user', extras: {},
});
const send = (data: object) => window.dispatchEvent(new MessageEvent('message', { data, source: window }));
const say = (n: number, action = TBC_SOCKET_CHAT_ACTION) => send({ action, kind: 'chats', channelId: 'a', chats: [chat(n)] });
const row = (key: string, time: number, over: object = {}) =>
    send({ action: TBC_CHAT_PASSED_ACTION, key, time, prevKey: null, channel: 'a', html: `<div>${key}</div>`, ...over });

let collector: Collector;
let pass: (c: ChatInfo) => boolean;
let passed: PassedChat[];
function start() {
    const list = createCollectedList({ order: 'newest-top', timed: true, channel: 'a' });
    passed = [];
    collector = createCollector({
        adapter, predicate: c => ({ pass: pass(c) }),
        sink: { add: c => { passed.push(c); list.add(c); }, update: list.update },
    });
    return { list, keys: () => list.chats().map(c => c.key) };
}
const wait = () => vi.advanceTimersByTime(1300);

beforeEach(() => { pass = () => true; vi.useFakeTimers(); });
afterEach(() => { collector.stop(); vi.useRealTimers(); localStorage.clear(); });

describe('수집기(화면 경로)', () => {
    it('필터를 읽기 전에 온 채팅은 읽은 뒤에 판정한다', () => {
        pass = () => false;
        const { keys } = start();
        row('k1', 1);
        pass = () => true;
        expect(keys()).toEqual([]);
        collector.ready();
        expect(keys()).toEqual(['k1']);
    });
    it('걸리지 않은 채팅은 필터를 바꾼 뒤 다시 나타나도 넣지 않는다', () => {
        pass = () => false;
        const { keys } = start();
        collector.ready();
        row('k1', 1);
        pass = () => true;
        row('k1', 1);
        row('k2', 2);
        expect(keys()).toEqual(['k2']);
    });
    it('비운 채팅은 다시 나타나도 들어오지 않고, 기록까지 지우면 다시 들어온다', () => {
        const { list, keys } = start();
        collector.ready();
        row('k1', 1);
        list.clear();
        row('k1', 1);
        expect(keys()).toEqual([]);
        collector.forget();
        row('k1', 1);
        expect(keys()).toEqual(['k1']);
    });
    it('처음부터 화면에 있던 채팅은 수집하되 보관함에는 넣지 않는다', () => {
        start();
        collector.ready();
        row('k1', 1, { initial: true });
        row('k2', 2);
        expect(passed.map(c => [c.key, !!c.archive])).toEqual([['k1', false], ['k2', true]]);
    });
});

describe('수집기(소켓 경로)', () => {
    beforeEach(() => localStorage.setItem('tbc:socket-render', '1'));

    it('뜨면 지난 소켓 채팅과 화면의 채팅을 달라고 하고, 다시 받은 채팅도 한 번만 넣는다', () => {
        const asked = vi.spyOn(window, 'postMessage');
        const { keys } = start();
        expect(asked.mock.calls.map(c => c[0].action)).toEqual(expect.arrayContaining([TBC_SOCKET_REPLAY_REQUEST, TBC_SCREEN_CHATS_REQUEST]));
        asked.mockRestore();
        say(1, TBC_SOCKET_REPLAY_ACTION);
        say(1);
        collector.ready();
        say(2);
        wait();
        expect(keys()).toEqual(['u2_2', 'u1_1']);
    });
    it('걸리지 않은 채팅은 필터를 바꾼 뒤 소켓이 다시 보내도 넣지 않는다', () => {
        pass = () => false;
        const { keys } = start();
        collector.ready();
        say(1);
        wait();
        pass = () => true;
        say(1);
        wait();
        expect(keys()).toEqual([]);
    });
    it('원본을 기다리는 중에 기록을 지우면 늦게 들어오지 않는다', () => {
        const { keys } = start();
        collector.ready();
        say(1);
        collector.forget();
        wait();
        expect(keys()).toEqual([]);
    });
    it('방송을 떠나기 직전에는 기다리던 채팅을 바로 넣는다', () => {
        const { keys } = start();
        collector.ready();
        say(1);
        collector.settle();
        expect(keys()).toEqual(['u1_1']);
        wait();
        expect(keys()).toEqual(['u1_1']);
    });
});
