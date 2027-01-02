// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { createCollectedList, mergeLoaded, saveWithEviction, trimChats, type SavedChat } from './collected-list';
import { CHAT_HISTORY_PREFIX, loadChatHistory } from '@/utils/chat-history-store';

vi.stubGlobal('browser', fakeBrowser);

const chat = (key: string, time: number, channel = 'ch') =>
    ({ clone: document.createElement('div'), key, time, prevKey: '', nickname: key, text: '', badges: [], channel });
const keys = (list: ReturnType<typeof createCollectedList>) => list.chats().map(c => c.key);

describe('수집 목록', () => {
    it('보는 창이 없어도 쌓이고, 창이 바뀌어도 그대로다', () => {
        const list = createCollectedList({ order: 'newest-top', timed: true, channel: 'ch' });
        list.add(chat('a_100', 100));
        const first = vi.fn();
        const leave = list.subscribe(first);
        list.add(chat('b_200', 200));
        expect(first).toHaveBeenCalledTimes(1);
        leave();
        list.add(chat('c_300', 300));
        expect(first).toHaveBeenCalledTimes(1);
        list.subscribe(vi.fn());
        expect(keys(list)).toEqual(['c_300', 'b_200', 'a_100']);
    });

    const make = (channel: string | null = 'ch') => createCollectedList({ order: 'newest-top', timed: true, channel });

    it('최대 개수를 정하기 전에는 자르지 않고, 정하면 오래된 것부터 자른다', () => {
        const list = make();
        for (let i = 1; i <= 150; i++) list.add(chat(`a_${i}`, i));
        expect(keys(list)).toHaveLength(150);
        list.setLimit(2, 'default');
        expect(keys(list)).toEqual(['a_150', 'a_149']);
        list.add(chat('a_151', 151));
        expect(keys(list)).toEqual(['a_151', 'a_150']);
    });
    it('캡처할 채팅을 고르는 동안에는 자르지 않고, 끝나면 한 번에 자른다', () => {
        const list = make();
        list.setLimit(1, 'default');
        list.add(chat('a_1', 1));
        list.hold(true);
        list.add(chat('b_2', 2));
        expect(keys(list)).toEqual(['b_2', 'a_1']);
        list.hold(false);
        expect(keys(list)).toEqual(['b_2']);
    });
    it('가려진 채팅은 자리를 지키고 내용만 바뀐다. 목록에 없는 채팅은 무시한다', () => {
        const list = make();
        list.add(chat('a_1', 1));
        list.add(chat('b_2', 2));
        const covered = document.createElement('i');
        list.update({ key: 'a_1', clone: covered, text: '' });
        expect(list.chats().map(c => [c.key, c.html])).toEqual([['b_2', '<div></div>'], ['a_1', '<i></i>']]);
        const before = list.chats();
        list.update({ key: 'zzz', clone: covered, text: '' });
        expect(list.chats()).toBe(before);
    });
    it('방송을 옮기면 버리고, 돌아와도 되살아나지 않는다. 채널이 없는 페이지를 거쳐도 같다', () => {
        const list = make();
        list.add(chat('a_1', 1));
        list.setChannel(null);
        list.setChannel('ch');
        expect(keys(list)).toEqual(['a_1']);
        list.setChannel(null);
        list.setChannel('other');
        expect(keys(list)).toEqual([]);
        list.add(chat('b_2', 2, 'other'));
        list.add(chat('late_3', 3, 'ch'));
        expect(keys(list)).toEqual(['b_2']);
        list.setChannel('ch');
        expect(keys(list)).not.toContain('a_1');
    });
});

describe('채팅 유지', () => {
    const KEY = 'chatHistory:chzzk:ch:live', OTHER = 'chatHistory:chzzk:other:live';
    const make = (channel = 'ch') => createCollectedList({ order: 'newest-top', timed: true, channel });
    const stored = async (key = KEY) => ((await fakeBrowser.storage.local.get(key))[key] as { chats: { key: string }[] } | undefined)?.chats.map(c => c.key);
    beforeEach(() => { fakeBrowser.reset(); vi.useFakeTimers(); });
    afterEach(() => vi.useRealTimers());
    const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

    it('저장한 채팅을 다음 목록이 불러오고, 그사이 온 채팅과 합친다', async () => {
        const a = make();
        a.persist(KEY);
        await tick();
        a.add(chat('a_1', 1));
        await tick(2000);
        expect(await stored()).toEqual(['a_1']);

        const b = make();
        b.persist(KEY);
        b.add(chat('a_1', 1));
        b.add(chat('b_2', 2));
        await tick();
        expect(keys(b)).toEqual(['b_2', 'a_1']);
    });
    it('불러오기 전에는 저장하지 않는다. 저장된 채팅을 덮지 않게', async () => {
        await fakeBrowser.storage.local.set({ [KEY]: { version: 1, chats: [{ key: 'old_1', time: 1, html: '<div></div>' }] } });
        const list = make();
        list.add(chat('b_2', 2));
        list.persist(KEY);
        list.flush();
        await tick();
        expect(keys(list)).toEqual(['b_2', 'old_1']);
        await tick(2000);
        expect(await stored()).toEqual(['b_2', 'old_1']);
    });
    it('방송을 옮기면 기다리지 않고 앞 채널 자리에 저장한다', async () => {
        const list = make();
        list.persist(KEY);
        await tick();
        list.add(chat('a_1', 1));
        list.setChannel('other');
        list.persist(OTHER);
        await tick(3000);
        expect(await stored()).toEqual(['a_1']);
        expect(await stored(OTHER) ?? []).toEqual([]);
    });
    it('늦게 불러온 앞 방송의 채팅이 새 방송에 들어가지 않는다', async () => {
        await fakeBrowser.storage.local.set({ [KEY]: { version: 1, chats: [{ key: 'old_1', time: 1, html: '<div></div>' }] } });
        const list = make();
        list.persist(KEY);
        list.setChannel('other');
        list.persist(OTHER);
        await tick();
        expect(keys(list)).toEqual([]);
    });
    it('채팅 유지를 끄면 더 저장하지 않고, 화면의 채팅은 그대로다', async () => {
        const list = make();
        list.persist(KEY);
        await tick();
        list.add(chat('a_1', 1));
        list.persist(undefined);
        await tick(3000);
        expect(await stored()).toBeUndefined();
        expect(keys(list)).toEqual(['a_1']);
    });
    it('비우면 저장한 것도 지우고, 비운 직후의 저장이 되살리지 않는다', async () => {
        const list = make();
        list.persist(KEY);
        await tick();
        list.add(chat('a_1', 1));
        await tick(2000);
        list.add(chat('b_2', 2));
        list.clear();
        await tick(3000);
        expect(keys(list)).toEqual([]);
        expect(await stored() ?? []).toEqual([]);
    });
    it('저장된 채팅을 읽지 못하면 덮어쓰지 않는다', async () => {
        await fakeBrowser.storage.local.set({ [KEY]: { version: 1, chats: [{ key: 'old_1', time: 1, html: '<div></div>' }] } });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const get = vi.spyOn(fakeBrowser.storage.local, 'get').mockRejectedValueOnce(new Error('읽기 실패'));
        const list = make();
        list.persist(KEY);
        await tick();
        list.add(chat('b_2', 2));
        await tick(5000);
        get.mockRestore();
        warn.mockRestore();
        expect(await stored()).toEqual(['old_1']);
        expect(keys(list)).toEqual(['b_2']);
    });
    it('불러오기 전에 가려진 채팅은 불러온 뒤에도 가려진다', async () => {
        await fakeBrowser.storage.local.set({ [KEY]: { version: 1, chats: [{ key: 'u1_1', time: 1, html: '<div>원문</div>', nickname: '가' }] } });
        const list = make();
        list.persist(KEY);
        list.update({ key: 'u1_1', blind: { id: 'u1_1', blindType: 'HIDDEN' } });
        await tick();
        expect(list.chats()[0].html).not.toContain('원문');
    });
});

describe('채팅을 넣는 자리와 중복', () => {
    describe('실시간 소켓 채팅은 온 순서대로', () => {
        const live = (key: string, time: number, arrival: number) => ({ ...chat(key, time), arrival });
        const list = (...cs: ReturnType<typeof chat>[]) => {
            const l = createCollectedList({ order: 'newest-top', timed: true, channel: 'ch' });
            cs.forEach(c => l.add(c));
            return keys(l);
        };
        it('시각이 앞선 채팅이 먼저 와도 맨 아래에 남지 않는다', () => {
            expect(list(live('a_900', 900, 1), live('b_100', 100, 2), live('c_200', 200, 3))).toEqual(['c_200', 'b_100', 'a_900']);
        });
        it('원본을 기다리느라 늦게 들어와도 온 자리로 간다', () => {
            expect(list(live('a_100', 100, 1), live('c_200', 200, 3), live('b_900', 900, 2))).toEqual(['c_200', 'b_900', 'a_100']);
        });
        it('나중에 넘겨받은 채팅도 온 자리로 가고, 온 순서가 없는 채팅과는 시각으로 견준다', () => {
            const replayed = (key: string, time: number, arrival: number) => ({ ...live(key, time, arrival), replayed: true });
            expect(list(live('c_300', 300, 3), replayed('a_900', 900, 1), replayed('b_100', 100, 2))).toEqual(['c_300', 'b_100', 'a_900']);
            expect(list(chat('s_500', 500), replayed('b_200', 200, 2), replayed('a_900', 900, 1))).toEqual(['s_500', 'b_200', 'a_900']);
            expect(list(chat('s_500', 500), replayed('a_100', 100, 1), replayed('b_900', 900, 2))).toEqual(['b_900', 's_500', 'a_100']);
        });
        it('지난 채팅은 시각으로 자리를 찾고, 실시간 채팅은 지난 채팅보다 새것이다', () => {
            expect(list(live('b_300', 300, 1), chat('a_100', 100), chat('z_350', 350), live('c_200', 200, 2))).toEqual(['c_200', 'z_350', 'b_300', 'a_100']);
        });
    });
    const at = (key: string, prevKey: string | null, time = 0) => ({ ...chat(key, time), prevKey });
    it('트위치는 원본의 바로 앞 채팅 뒤에 넣고, 앞 채팅을 모르면 끝에 붙인다', () => {
        const list = createCollectedList({ order: 'newest-bottom', timed: false, channel: 'ch' });
        list.add(at('b', null));
        list.add(at('a', 'b'));
        list.add(at('c', 'a'));
        list.add(at('d', 'b'));
        list.add(at('e', null));
        list.add(at('a', null));
        expect(keys(list)).toEqual(['b', 'd', 'a', 'c', 'e']);
    });
    it('트위치 주소의 대소문자는 같은 채널로 본다', () => {
        const list = createCollectedList({ order: 'newest-bottom', timed: false, channel: 'StreamerName' });
        list.add({ ...at('a', null), channel: 'streamername' });
        expect(keys(list)).toEqual(['a']);
    });
    it('같은 밀리초라도 작성자가 다르면 둘 다 넣고, 끝부분만 다른 같은 채팅은 한 번만 넣는다', () => {
        const list = createCollectedList({ order: 'newest-top', timed: true, channel: 'ch' });
        for (const k of ['u8_900_r1', 'u9_900_r2', 'u8_900_r3']) list.add(at(k, null, 900));
        expect(keys(list).sort()).toEqual(['u8_900_r1', 'u9_900_r2']);
    });
    it('작성자를 읽을 수 없는 key는 시각으로 맞춘다', () => {
        const list = createCollectedList({ order: 'newest-top', timed: true, channel: 'ch' });
        for (const k of ['CUSTOM_900_a', 'u9_900_r2']) list.add(at(k, null, 900));
        expect(keys(list)).toHaveLength(1);
    });
    it('옛 창에서 떠 온 채팅은 먼저 들어온 채팅과 합치고, 같은 채팅은 한 번만 넣는다', () => {
        const list = createCollectedList({ order: 'newest-top', timed: true, channel: 'ch' });
        const old = (key: string, time: number): SavedChat => ({ key, time, html: '<div></div>', restored: true, nickname: '', text: '', channel: 'ch' });
        list.add(at('u2_200', null, 200));
        list.add(at('u3_300', null, 300));
        list.adopt([old('u2_200_r2', 200), old('u1_100_r1', 100)]);
        expect(list.chats().map(c => c.time)).toEqual([300, 200, 100]);
    });
    it('다시 그리기는 그릴 수 있는 채팅만 바꾸고 나머지는 그대로 둔다', () => {
        const list = createCollectedList({ order: 'newest-bottom', timed: false, channel: 'ch' });
        list.add(at('a', null));
        list.add(at('b', 'a'));
        const old = list.chats()[1];
        const el = document.createElement('b');
        list.redraw(key => key === 'a' ? el : null);
        expect(list.chats()[0]).toMatchObject({ key: 'a', nickname: 'a', html: '<b></b>' });
        expect(list.chats()[1]).toBe(old);
    });
    it('확장과 끊긴 뒤에는 목록을 바꾸지 않는다. 새 스크립트가 옛 창을 그대로 넘겨받게', () => {
        const list = createCollectedList({ order: 'newest-bottom', timed: false, channel: 'ch' });
        list.add(at('a', null));
        vi.stubGlobal('browser', { runtime: {} });
        list.add(at('b', null));
        vi.stubGlobal('browser', fakeBrowser);
        expect(keys(list)).toEqual(['a']);
    });
});

describe('trimChats — 수집 창 탭마다 센다', () => {
    const c = (key: string, tabs?: string[]): SavedChat => ({ key, time: 0, html: '', restored: false, nickname: '', text: '', channel: null, ...(tabs ? { tabs } : {}) });
    it('탭이 하나면 전체에서 오래된 쪽부터', () => {
        const list = [c('1'), c('2'), c('3')];
        expect(trimChats(list, 2, 'newest-bottom', 'd').map(x => x.key)).toEqual(['2', '3']);
        expect(trimChats(list, 2, 'newest-top', 'd').map(x => x.key)).toEqual(['1', '2']);
        expect(trimChats(list, 3, 'newest-top', 'd')).toBe(list);
    });
    it('많은 탭이 적은 탭 채팅을 밀어내지 않는다', () => {
        const list = [c('don', ['don']), c('1', ['d']), c('2', ['d']), c('3', ['d'])];
        expect(trimChats(list, 2, 'newest-bottom', 'd').map(x => x.key)).toEqual(['don', '2', '3']);
    });
    it('tabs가 없으면 첫 탭, 여러 탭이면 개수를 넘긴 탭에서만 빠진다', () => {
        const list = [c('both', ['d', 'don']), c('1'), c('2')];
        const out = trimChats(list, 2, 'newest-bottom', 'd');
        expect(out.map(x => [x.key, x.tabs])).toEqual([['both', ['don']], ['1', undefined], ['2', undefined]]);
        expect(trimChats(out, 2, 'newest-bottom', 'd')).toBe(out);
    });
    // 2027-01-02: 두 탭에 걸린 구독 카드가 한산한 탭에 남을 자리가 있다는 이유로 채팅이 많은 탭의 맨 위에 계속 남았다
    it.each(['newest-top', 'newest-bottom'] as const)('채팅이 많은 탭에서 오래된 구독 카드만 남지 않는다 (%s)', order => {
        let list = [c('sub', ['busy', 'quiet'])];
        for (let i = 0; i < 10; i++) {
            const next = c(`${i}`, ['busy']);
            list = trimChats(order === 'newest-top' ? [next, ...list] : [...list, next], 3, order, 'busy');
        }
        const inTab = (tab: string) => list.filter(x => x.tabs!.includes(tab)).map(x => x.key).sort();
        expect(inTab('busy')).toEqual(['7', '8', '9']);
        expect(inTab('quiet')).toEqual(['sub']);
    });
});

describe('저장 용량을 넘을 때', () => {
    // 2027-01-02: 전체에서 오래된 쪽부터 덜어, 새로고침하면 한산한 탭의 채팅이 먼저 사라졌다
    it.each(['newest-top', 'newest-bottom'] as const)('채팅이 많은 탭부터 덜고 한산한 탭의 오래된 채팅은 남긴다 (%s)', async order => {
        const one = (key: string, tab: string) => ({ key, time: 1, html: 'x'.repeat(3000), nickname: '', text: '', tabs: [tab] });
        const oldFirst = [one('q1', 'quiet'), one('q2', 'quiet'), ...Array.from({ length: 600 }, (_, i) => one(`${i}`, 'busy'))];
        const key = `${CHAT_HISTORY_PREFIX}chzzk:evict-${order}:live`;
        expect(await saveWithEviction(key, { version: 1, chats: order === 'newest-top' ? [...oldFirst].reverse() : oldFirst }, order)).toBe(true);
        const saved = (await loadChatHistory<{ chats: { key: string }[] }>(key))!.chats.map(x => x.key);
        expect(saved).toEqual(expect.arrayContaining(['q1', 'q2', '599']));
        expect(saved).not.toContain('0');
        expect(saved.length).toBeGreaterThan(200);
    });
});

describe('mergeLoaded: 불러온 채팅과 그사이 들어온 채팅', () => {
    const c = (key: string, time: number, over: Partial<SavedChat> = {}): SavedChat => ({ key, time, html: '', restored: false, nickname: '', text: '', channel: 'ch', ...over });
    const merged = (loaded: SavedChat[], prev: SavedChat[]) => mergeLoaded(loaded, prev, { chatOrder: 'newest-top', supportsChatPersistence: true }).map(x => x.key);
    it('비웠거나 새 필터에 걸린 오래된 채팅은 시각에 맞는 자리로 간다', () => {
        expect(merged([c('s_20', 20)], [c('n_30', 30), c('o_10', 10)])).toEqual(['n_30', 's_20', 'o_10']);
        expect(merged([c('s_50', 50), c('s_40', 40), c('s_20', 20)], [c('s_50', 50), c('o_30', 30)])).toEqual(['s_50', 's_40', 'o_30', 's_20']);
    });
    it('저장할 때 용량 때문에 잘린 오래된 채팅은 아래에 남는다', () => {
        const all = [5, 4, 3, 2, 1].map(t => c(`k_${t}`, t));
        expect(merged(all.slice(0, 3), all)).toEqual(all.map(x => x.key));
    });
    it('실시간 채팅은 시각이 뒤처져도 불러온 것보다 새것이고, 저장된 순서는 바꾸지 않는다', () => {
        expect(merged([c('s_90', 90), c('s_95', 95)], [c('l_80', 80, { arrival: 1 })])).toEqual(['l_80', 's_90', 's_95']);
    });
    it('새로 합칠 것이 없으면 같은 배열이다', () => {
        const loaded = [c('s_2', 2), c('s_1', 1)];
        expect(mergeLoaded(loaded, [c('s_2', 2)], { chatOrder: 'newest-top', supportsChatPersistence: true })).toBe(loaded);
    });
});
