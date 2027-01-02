// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';

vi.mock('@/content-scripts/chzzk/socket-shadow', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/content-scripts/chzzk/socket-shadow')>()),
    isSocketShadowEnabled: () => false,
}));
vi.mock('@/telemetry/usage-mark', () => ({ markUsage: () => {} }));
const teardowns = vi.hoisted(() => [] as (() => void)[]);
vi.mock('@/content-scripts/base/lifecycle', () => ({ onTeardown: (fn: () => void) => { teardowns.push(fn); } }));
const leftovers = vi.hoisted(() => ({ chats: [] as { key: string; time: number; html: string; channel: string }[] }));
vi.mock('@/content-scripts/base/salvage', () => ({
    takeLeftoverChats: (ch: string) => {
        const mine = leftovers.chats.filter(c => c.channel === ch);
        leftovers.chats = [];
        return mine;
    },
}));

import { createSession, type Session } from './session';
import type { PlatformAdapter } from '@/platform';
import type { ChatInfo } from '@/interfaces/chat';
import type { ChzzkSocketChat } from '@/platform/chzzk-socket';
import { CHAT_HISTORY_PREFIX } from '@/utils/chat-history-store';
import { CHAT_ATTR, TBC_CHAT_PASSED_ACTION, TBC_SCREEN_CHATS_REQUEST, TBC_SOCKET_CHAT_ACTION, TBC_SOCKET_REPLAY_ACTION } from '@/interfaces/chat-attributes';

vi.stubGlobal('browser', fakeBrowser);

let page: { mode: 'live' | 'video'; id: string | null };
const adapter = {
    type: 'chzzk', chatOrder: 'newest-top', supportsChatPersistence: true,
    getCurrentChannelId: () => page.id, getPageMode: () => page.id ? page.mode : 'unknown', prepareChatClone: () => {},
    extract: (el: HTMLElement) => ({ badges: [], nickName: el.textContent, loginName: '', textContents: ['글'] }) as unknown as ChatInfo,
} as unknown as PlatformAdapter;

const filter = (name: string) => ({
    id: name, platform: 'chzzk', filterType: 'include', filters: [{ id: '1', category: 'name', type: 'include', value: name }],
});
const send = (data: object) => window.dispatchEvent(new MessageEvent('message', { data, source: window }));
/** 화면 경로의 채팅 */
const row = (n: number, nick = '가', channel = page.id) =>
    send({ action: TBC_CHAT_PASSED_ACTION, key: `u${n}_${n}_r`, time: n, prevKey: null, channel, html: `<div>${nick}</div>` });
const sock = (n: number, channelId = page.id) => send({
    action: TBC_SOCKET_CHAT_ACTION, kind: 'chats', channelId, chats: [{
        id: `u${n}_${n}`, uid: `u${n}`, time: n, type: 1, status: 'NORMAL', nickname: '가', anonymous: false, message: `m${n}`,
        emojis: {}, badges: [], verified: false, userRoleCode: 'common_user', extras: {},
    } satisfies ChzzkSocketChat],
});
/** happy-dom의 postMessage는 source가 window와 달라 버려진다. 실제 브라우저처럼 나중에, source를 채워 보낸다 */
const realPost = () => vi.spyOn(window, 'postMessage').mockImplementation(((data: object) => { setTimeout(() => send(data)); }) as typeof window.postMessage);
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

let session: Session;
const times = () => session.list.chats().map(c => c.time);
const open = (over: object = {}) => {
    session = createSession(adapter, 'video');
    session.start();
    return fakeBrowser.storage.local.set(over);
};

beforeEach(async () => {
    vi.useFakeTimers();
    fakeBrowser.reset();
    page = { mode: 'live', id: 'a' };
    await fakeBrowser.storage.local.set({ filter: [filter('가')], chatPersistence: 'off', maximumNumberChats: 100 });
});
afterEach(() => {
    teardowns.splice(0).forEach(f => f());
    vi.useRealTimers();
    localStorage.clear();
    document.body.innerHTML = '';
});

describe('수집 한 벌', () => {
    it('저장된 필터로 판정하고, 읽기 전에 온 채팅도 빠지지 않는다', async () => {
        void open();
        row(1);
        row(2, '나');
        await tick();
        row(3);
        expect(times()).toEqual([3, 1]);
    });
    it('필터를 바꾸면 새로 온 채팅부터 적용한다', async () => {
        await open();
        await tick();
        row(1, '나');
        await fakeBrowser.storage.local.set({ filter: [filter('나')] });
        row(1, '나');
        row(2, '나');
        expect(times()).toEqual([2]);
    });
    it('저장된 최대 개수를 읽기 전에는 옛 창의 채팅을 자르지 않고, 읽은 뒤 그 개수로 자른다', async () => {
        leftovers.chats = [3, 2, 1].map(n => ({ key: `u${n}_${n}`, time: n, html: '<div></div>', channel: 'a' }));
        await fakeBrowser.storage.local.set({ maximumNumberChats: 2 });
        void open();
        expect(times()).toEqual([3, 2, 1]);
        await tick();
        expect(times()).toEqual([3, 2]);
    });
});

describe('방송을 옮길 때', () => {
    it('알리는 이벤트가 오기 전에 온 새 방송의 채팅도 새 방송의 목록에 넣고, 앞 방송의 늦은 채팅은 넣지 않는다', async () => {
        await open();
        await tick();
        row(1);
        page.id = 'b';
        row(2);
        row(3, '가', 'a');
        window.dispatchEvent(new CustomEvent('tbc-channel-changed'));
        await tick(1000);
        expect(times()).toEqual([2]);
    });
    it('돌아오면 떠나기 전 채팅은 없고, 호스트가 다시 보내는 채팅은 받는다', async () => {
        await open();
        await tick();
        row(1);
        row(2);
        page.id = 'b';
        await tick(1000);
        expect(times()).toEqual([]);
        page.id = 'a';
        row(2);
        expect(times()).toEqual([2]);
    });
    it('주소가 새 영상으로 바뀐 뒤에 처음 그려진 앞 영상의 줄은 새 영상에 넣지 않는다', async () => {
        localStorage.setItem('tbc:socket-render', '1');
        page = { mode: 'video', id: '111' };
        await open();
        await tick();
        const vod = (n: number, videoNo: string) => send({ action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-chats', videoNo, chats: [{
            id: `u${n}_${n}`, uid: `u${n}`, time: n, type: 1, status: 'NORMAL', nickname: '가', anonymous: false, message: '글', emojis: {}, badges: [], verified: false, userRoleCode: 'common_user', extras: {},
        } satisfies ChzzkSocketChat] });
        // 줄에는 영상 번호가 없어 그려진 때의 주소가 적힌다
        const drawn = (n: number) => send({ action: TBC_CHAT_PASSED_ACTION, key: `u${n}_${n}`, time: n, prevKey: null, channel: page.id, html: `<div ${CHAT_ATTR.REPLAY_CHAT}="true">가</div>` });
        vod(1, '111');
        vod(2, '111');
        drawn(1);
        expect(times()).toEqual([1]);
        page.id = '222';
        vod(3, '222');
        drawn(2);
        drawn(3);
        expect(times()).toEqual([3]);
    });
    it('소켓이 연결됐다는 신호만 오고 채팅이 오지 않으면 화면의 줄로 수집한다', async () => {
        localStorage.setItem('tbc:socket-render', '1');
        await open();
        await tick();
        send({ action: TBC_SOCKET_REPLAY_ACTION, kind: 'connected', cid: 'CID', channelId: 'a' });
        send({ action: TBC_CHAT_PASSED_ACTION, key: 'u1_1_r', time: 1, prevKey: null, channel: 'a', html: '<div>가</div>' });
        expect(times()).toEqual([1]);
    });
    it('방송이 아닌 페이지에서 시작해 지난 채팅을 받은 뒤 방송을 열면 그 방송의 채팅만 있고, 다시 받으면 들어온다', async () => {
        localStorage.setItem('tbc:socket-render', '1');
        page.id = null;
        await open();
        await tick();
        sock(1, 'a');
        sock(2, 'b');
        await tick(1300);
        page.id = 'a';
        sock(1, 'a');
        await tick(1300);
        expect(times()).toEqual([1]);
    });
    it('방송을 떠나 홈에 있는 동안 온 다른 방송의 채팅은 돌아왔을 때 섞이지 않는다', async () => {
        localStorage.setItem('tbc:socket-render', '1');
        await open();
        await tick();
        sock(1, 'a');
        await tick(1300);
        page.id = null;
        sock(2, 'b');
        sock(3, 'a');
        await tick(1300);
        page.id = 'a';
        await tick(1300);
        expect(times()).toEqual([3, 1]);
    });
    it('어느 방송의 것인지 적히지 않은 지난 소켓 채팅은 넣지 않는다 (업데이트 전 버전이 기억한 채팅)', async () => {
        localStorage.setItem('tbc:socket-render', '1');
        await open();
        await tick();
        const replay = (n: number, over: object) => send({ action: TBC_SOCKET_REPLAY_ACTION, kind: 'chats', ...over, chats: [{
            id: `u${n}_${n}`, uid: `u${n}`, time: n, type: 1, status: 'NORMAL', nickname: '가', anonymous: false, message: '글', emojis: {}, badges: [], verified: false, userRoleCode: 'common_user', extras: {},
        } satisfies ChzzkSocketChat] });
        replay(1, {});
        replay(2, { channelId: 'b' });
        replay(3, { channelId: 'a' });
        await tick(1300);
        expect(times()).toEqual([3]);
    });
    it('원본을 기다리던 채팅까지 앞 방송 자리에 저장하고, 새 방송에는 넣지 않는다', async () => {
        localStorage.setItem('tbc:socket-render', '1');
        await fakeBrowser.storage.local.set({ chatPersistence: 'on' });
        await open();
        await tick();
        sock(1);
        page.id = 'b';
        window.dispatchEvent(new CustomEvent('tbc-channel-changed'));
        await tick(5000);
        expect(times()).toEqual([]);
        const saved = (await fakeBrowser.storage.local.get('chatHistory:chzzk:a:live'))['chatHistory:chzzk:a:live'] as { chats: { time: number }[] };
        expect(saved.chats.map(c => c.time)).toEqual([1]);
    });
});

describe('비우기, 끄기, 되감기', () => {
    const clear = () => fakeBrowser.runtime.onMessage.trigger({ type: 'tbc-clear-chats' } as never, {} as never);

    it('비운 채팅은 옛 창에서 떠 온 것이라도 다시 들어오지 않고, 새 채팅은 들어온다', async () => {
        leftovers.chats = [{ key: 'u1_1', time: 1, html: '<div></div>', channel: 'a' }];
        await open();
        await tick();
        row(2);
        await clear();
        expect(times()).toEqual([]);
        row(1);
        row(2);
        row(3);
        expect(times()).toEqual([3]);
    });
    it('이 채널에서 끄면 받지 않고 버리며, 다시 켜면 화면의 채팅부터 받는다', async () => {
        await open();
        await tick();
        row(1);
        session.stop();
        row(2);
        expect(times()).toEqual([]);
        session.start();
        row(1);
        expect(times()).toEqual([1]);
    });
    it('다시보기를 뒤로 감으면 비우고 지나간 채팅을 다시 받는다. 앞으로 감으면 그대로다', async () => {
        page = { mode: 'video', id: '77' };
        document.body.innerHTML = '<video></video>';
        const video = document.querySelector('video')!;
        let now = 0;
        Object.defineProperty(video, 'currentTime', { get: () => now });
        const fire = (type: string, at: number) => { now = at; video.dispatchEvent(new Event(type)); };
        await open();
        await tick();
        fire('timeupdate', 10);
        row(1);
        fire('seeking', 50);
        expect(times()).toEqual([1]);
        fire('seeking', 5);
        expect(times()).toEqual([]);
        row(1);
        expect(times()).toEqual([1]);
    });
});

describe('채팅 유지와 템플릿', () => {
    it('꺼져 있으면 저장된 채팅을 불러오지 않고, 도중에 꺼도 지운 자리에 다시 저장하지 않는다', async () => {
        const KEY = 'chatHistory:chzzk:a:live';
        await fakeBrowser.storage.local.set({ [KEY]: { version: 1, chats: [{ key: 'u1_1', time: 1, html: '<div></div>' }] } });
        await open();
        await tick();
        expect(times()).toEqual([]);
        await fakeBrowser.storage.local.set({ chatPersistence: 'on' });
        await tick();
        expect(times()).toEqual([1]);
        row(2);
        await fakeBrowser.storage.local.set({ chatPersistence: 'off' });
        await fakeBrowser.storage.local.remove(KEY);
        await tick(5000);
        expect((await fakeBrowser.storage.local.get(KEY))[KEY]).toBeUndefined();
        expect(times()).toEqual([2, 1]);
    });
    it('템플릿을 켜면 이미 수집한 채팅도 그 템플릿으로 다시 그린다', async () => {
        localStorage.setItem('tbc:socket-render', '1');
        await open();
        await tick();
        sock(1);
        await tick(1300);
        await fakeBrowser.storage.local.set({ chzzkTemplates: { chat: '<b class="mine">{{nickname}}</b>' }, chzzkCustomTemplate: 'on' });
        expect(session.list.chats()[0].html).toContain('class="mine"');
    });
});

describe('주소가 바뀐 것을 알기 전에 설정이 바뀔 때', () => {
    const saved = async () => Object.entries(await fakeBrowser.storage.local.get(null)).filter(([k]) => k.startsWith(CHAT_HISTORY_PREFIX)).map(([k, v]) => [k.slice(CHAT_HISTORY_PREFIX.length), JSON.stringify(v).includes('u1_1')]);

    it('라이브에서 다시보기로 옮긴 직후여도 떠난 방송의 채팅을 저장한다', async () => {
        await open({ chatPersistence: 'session' });
        await tick();
        row(1);
        page = { mode: 'video', id: '777' };
        await fakeBrowser.storage.local.set({ collectedChatMarker: 'off' });
        await tick(3000);
        expect(await saved()).toEqual([['chzzk:a:live', true]]);
    });
    it('다시보기에서 라이브로 옮긴 직후여도 영상의 채팅을 저장하지 않는다', async () => {
        page = { mode: 'video', id: '777' };
        await open({ chatPersistence: 'session' });
        await tick();
        row(1);
        page = { mode: 'live', id: 'a' };
        await fakeBrowser.storage.local.set({ collectedChatMarker: 'off' });
        await tick(3000);
        expect((await saved()).filter(([k]) => String(k).includes('777'))).toEqual([]);
    });
});

describe('판정과 채팅의 채널', () => {
    const scoped = (ch: string) => ({ ...filter('가'), filterChannelId: ch });
    beforeEach(() => localStorage.setItem('tbc:socket-render', '1'));
    it.each([['다른 방송', 'b'], ['홈', null]])('원본을 기다리는 사이 %s으로 옮겨도 받은 방송의 필터로 판정한다', async (_, to) => {
        await fakeBrowser.storage.local.set({ filter: [scoped('a')], chatPersistence: 'on' });
        await open();
        await tick(10);
        sock(1, 'a');
        await tick(100);
        page.id = to;
        await tick(1500);
        page.id = 'a';
        await tick(1500);
        expect(times()).toEqual([1]);
    });
    it('옮긴 방송의 필터를 떠난 방송의 채팅에 쓰지 않는다', async () => {
        await fakeBrowser.storage.local.set({ filter: [scoped('b')], chatPersistence: 'on' });
        await open();
        await tick(10);
        sock(1, 'a');
        await tick(100);
        page.id = 'b';
        await tick(1500);
        page.id = 'a';
        await tick(1500);
        expect(times()).toEqual([]);
    });
});

describe('업데이트한 페이지에 남은 옛 버전의 줄', () => {
    const old = (n: number, over: Record<string, string> = {}) => {
        const el = document.createElement('div');
        el.textContent = '가';
        for (const [k, v] of Object.entries({ [CHAT_ATTR.KEY]: `u${n}_${n}_r`, [CHAT_ATTR.TIME]: String(n), ...over })) el.setAttribute(k, v);
        return el;
    };
    it.each([['소켓', '1'], ['화면', '0']])('%s 경로에서 채널이 적히지 않은 줄을 직접 읽고, 적힌 줄은 맡기지 않는다', async (_, socket) => {
        localStorage.setItem('tbc:socket-render', socket);
        const room = document.createElement('div');
        const sel = vi.spyOn(await import('@/utils/utils-common'), 'selectElement').mockReturnValue(room);
        const post = realPost();
        room.append(old(2), old(1), old(3, { [CHAT_ATTR.FROM]: 'a' }));
        document.body.append(room);
        await open();
        await tick(1500);
        expect(times().sort()).toEqual([1, 2]);
        sel.mockRestore();
        post.mockRestore();
    });
});

describe('다시보기의 채널을 늦게 안 경우', () => {
    it('모른 채 판정해 걸리지 않은 채팅을 다시 판정한다', async () => {
        const { watchVodChannel } = await import('@/content-scripts/base/filter-channel');
        const stop = watchVodChannel();
        const post = realPost();
        page = { mode: 'video', id: '777' };
        await fakeBrowser.storage.local.set({ filter: [{ ...filter('가'), filterChannelId: 'ch' }] });
        await open();
        await tick(10);
        row(1);
        await tick(10);
        expect(times()).toEqual([]);
        let asked = 0;
        const again = (e: MessageEvent) => { if (e.data?.action === TBC_SCREEN_CHATS_REQUEST) { asked++; row(1); } };
        window.addEventListener('message', again);
        send({ action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-info', videoNo: '777', channelId: 'ch' });
        await tick(50);
        expect(asked).toBe(1);
        expect(times()).toEqual([1]);
        window.removeEventListener('message', again);
        post.mockRestore();
        stop();
    });
    it('이미 걸린 채팅도 채널용 탭에 넣고, 채널용 제외 필터에 걸리면 뺀다', async () => {
        const { watchVodChannel } = await import('@/content-scripts/base/filter-channel');
        const stop = watchVodChannel(), post = realPost();
        page = { mode: 'video', id: '999' };
        await fakeBrowser.storage.local.set({
            collectTabs: [{ id: 'd', name: '' }, { id: 'ch', name: '채널' }],
            filter: [filter('가'), filter('나'), { ...filter('가'), id: '채널용', tabId: 'ch', filterChannelId: 'ch' },
                { ...filter('나'), id: '제외', filterType: 'exclude', filterChannelId: 'ch' }],
        });
        await open();
        await tick(10);
        row(1, '가'); row(2, '나');
        await tick(10);
        expect(session.list.chats().map(c => [c.time, c.tabs])).toEqual([[2, ['d']], [1, ['d']]]);
        send({ action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-info', videoNo: '999', channelId: 'ch' });
        await tick(50);
        expect(session.list.chats().map(c => [c.time, c.tabs])).toEqual([[1, ['d', 'ch']]]);
        post.mockRestore();
        stop();
    });
    it('방송이 아닌 페이지에 있는 동안 판정했어도, 돌아와 채널을 알면 다시 판정한다', async () => {
        const { watchVodChannel } = await import('@/content-scripts/base/filter-channel');
        const stop = watchVodChannel(), post = realPost();
        page = { mode: 'video', id: '888' };
        await fakeBrowser.storage.local.set({ filter: [{ ...filter('가'), filterChannelId: 'ch' }] });
        await open();
        await tick(10);
        page = { mode: 'video', id: null };
        row(1, '가', '888');
        await tick(10);
        page = { mode: 'video', id: '888' };
        const again = (e: MessageEvent) => { if (e.data?.action === TBC_SCREEN_CHATS_REQUEST) row(1); };
        window.addEventListener('message', again);
        send({ action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-info', videoNo: '888', channelId: 'ch' });
        await tick(50);
        expect(times()).toEqual([1]);
        window.removeEventListener('message', again);
        post.mockRestore();
        stop();
    });
});

it('트위치도 켤 때 영상의 채널을 다시 묻는다. 꺼 둔 동안 알려 준 것은 오지 않았다', async () => {
    const asked = vi.spyOn(window, 'postMessage').mockImplementation((() => {}) as typeof window.postMessage);
    session = createSession({ ...adapter, type: 'twitch', supportsChatPersistence: false } as PlatformAdapter);
    session.start();
    expect(asked.mock.calls.map(([m]) => m.action)).toContain('tbc-block-list-request');
    asked.mockRestore();
});
