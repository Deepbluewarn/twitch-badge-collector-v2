// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import useFilteredChatBuffer from './useFilteredChatBuffer';
import type { PlatformAdapter } from '@/platform';

vi.stubGlobal('browser', { runtime: { id: 'test' } });

// 소켓 모드: 옛 창에 보이던 채팅(salvage)은 화면 key(uid_time_random), 저장소는 버퍼 key(uid_time)다.
vi.mock('@/content-scripts/base/salvage', () => ({
    leftoverChatsShown: () => {},
    takeLeftoverChats: () => [
        { key: 'u2_200_r2', time: 200, html: '<div>b</div>', channel: 'ch' },
        { key: 'u1_100_r1', time: 100, html: '<div>a</div>', channel: 'ch' },
    ],
}));
const save = vi.hoisted(() => vi.fn(async (..._: unknown[]) => {}));
vi.mock('@/utils/chat-history-store', () => ({
    hasChatHistoryStore: () => true,
    loadChatHistory: async () => ({ version: 1, chats: [
        { key: 'u0_50', time: 50, html: '<div>z</div>' },
        { key: 'u1_100', time: 100, html: '<div>a</div>' },
        { key: 'u2_200', time: 200, html: '<div>b</div>' },
    ] }),
    saveChatHistory: (...a: unknown[]) => save(...a),
    removeChatHistory: async () => {},
}));

describe('업데이트 직후 옛 창 채팅과 저장소 합치기', () => {
    it('key 모양이 달라도 같은 시각이면 한 번만 — 소켓 모드에서 업데이트 전 채팅이 두 번 들어가던 문제', async () => {
        const adapter = { chatOrder: 'newest-top', supportsChatPersistence: true, getCurrentChannelId: () => 'ch' } as unknown as PlatformAdapter;
        const { result } = renderHook(() => useFilteredChatBuffer(adapter, 100, 'ch', 'chatHistory:chzzk:ch:live'));
        await waitFor(() => expect(result.current.savedChats.map(c => c.time)).toContain(50));
        expect(result.current.savedChats.map(c => c.time).sort((a, b) => a - b)).toEqual([50, 100, 200]);
    });
});

describe('저장된 최대 개수를 읽기 전', () => {
    it('이어받은 채팅을 자르지 않고, 읽은 뒤 그 개수로 자른다', async () => {
        const adapter = { chatOrder: 'newest-top', supportsChatPersistence: true, getCurrentChannelId: () => 'ch' } as unknown as PlatformAdapter;
        // 채팅 유지를 끈 사용자: 이어받은 채팅 말고는 되살릴 곳이 없다
        const { result, rerender } = renderHook(({ max }) => useFilteredChatBuffer(adapter, max, 'ch'), { initialProps: { max: Infinity } });
        await waitFor(() => expect(result.current.savedChats.map(c => c.time)).toEqual([200, 100]));
        rerender({ max: 1 });
        await waitFor(() => expect(result.current.savedChats.map(c => c.time)).toEqual([200]));
    });
});

describe('같은 밀리초의 채팅', () => {
    const adapter = { chatOrder: 'newest-top', supportsChatPersistence: true, getCurrentChannelId: () => 'ch' } as unknown as PlatformAdapter;
    const chat = (key: string, time: number) => ({ clone: document.createElement('div'), key, time, prevKey: null, nickname: '', text: '', badges: [] });

    it('작성자가 다르면 둘 다 넣고, 끝부분만 다른 같은 채팅은 한 번만 넣는다', async () => {
        const { result } = renderHook(() => useFilteredChatBuffer(adapter, 100, 'ch'));
        act(() => result.current.addChat(chat('u8_900_r1', 900)));
        act(() => result.current.addChat(chat('u9_900_r2', 900)));
        act(() => result.current.addChat(chat('u8_900_r3', 900)));
        expect(result.current.savedChats.filter(c => c.time === 900).map(c => c.key).sort()).toEqual(['u8_900_r1', 'u9_900_r2']);
    });
    it('작성자를 읽을 수 없는 key는 시각으로 맞춘다', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(adapter, 100, 'ch'));
        act(() => result.current.addChat(chat('CUSTOM_900_a', 900)));
        act(() => result.current.addChat(chat('u9_900_r2', 900)));
        expect(result.current.savedChats.filter(c => c.time === 900)).toHaveLength(1);
    });
    it('불러오기 전에 온 채팅도 저장된 채팅과 시각만 같으면 남는다', async () => {
        const { result } = renderHook(() => useFilteredChatBuffer(adapter, 100, 'ch', 'chatHistory:chzzk:ch:live'));
        act(() => result.current.addChat(chat('u9_50_r1', 50)));
        await waitFor(() => expect(result.current.savedChats.map(c => c.key)).toContain('u0_50'));
        expect(result.current.savedChats.filter(c => c.time === 50).map(c => c.key).sort()).toEqual(['u0_50', 'u9_50_r1']);
    });
});

describe('저장된 채팅 가리기', () => {
    const adapter = { chatOrder: 'newest-top', supportsChatPersistence: true, getCurrentChannelId: () => 'ch' } as unknown as PlatformAdapter;
    const htmlOf = (chats: { key: string; html: string }[], id: string) => chats.find(c => c.key.startsWith(id))!.html;

    it('불러오기 전에 온 가림 신호도 불러온 채팅과 옛 창에서 떠 온 채팅에 적용한다', async () => {
        const { result } = renderHook(() => useFilteredChatBuffer(adapter, 100, 'ch', 'chatHistory:chzzk:ch:live'));
        act(() => {
            result.current.updateChat({ key: 'u0_50', blind: { id: 'u0_50', blindType: 'HIDDEN' } });
            result.current.updateChat({ key: 'u2_200', blind: { id: 'u2_200', blindType: 'HIDDEN' } });
        });
        await waitFor(() => expect(result.current.savedChats.map(c => c.time)).toContain(50));
        expect(htmlOf(result.current.savedChats, 'u0_50')).toContain('tbc-chat-blinded');
        expect(htmlOf(result.current.savedChats, 'u2_200')).toContain('tbc-chat-blinded');
        expect(htmlOf(result.current.savedChats, 'u1_100')).toBe('<div>a</div>');
    });

    it('차단 목록은 저장된 채팅을 바꾸지 않고, 막대 미리보기에서는 본문을 지운다', async () => {
        const previews: { text: string }[] = [];
        const onPreview = (e: Event) => previews.push((e as CustomEvent).detail);
        window.addEventListener('tbc-filtered-chat', onPreview);
        const { result } = renderHook(() => useFilteredChatBuffer(adapter, 100, 'ch'));
        act(() => result.current.addChat({ clone: document.createElement('div'), key: 'u9_900', time: 900, prevKey: null, nickname: '영희', text: '글', badges: [] }));
        const before = result.current.savedChats;
        expect(previews.at(-1)).toMatchObject({ nickname: '영희', text: '글' });
        const list = (uids: string[]) => act(async () => {
            window.dispatchEvent(new MessageEvent('message', { source: window, data: { action: 'tbc-socket-chat', kind: 'block-list', uids } } as MessageEventInit));
        });
        await list(['u9']);
        expect(previews.at(-1)).toMatchObject({ nickname: '영희', text: '' });
        expect(result.current.savedChats).toBe(before);
        await list([]);
        expect(previews.at(-1)).toMatchObject({ nickname: '영희', text: '글' });
        window.removeEventListener('tbc-filtered-chat', onPreview);
    });
});

describe('떠날 때 저장', () => {
    const adapter = { chatOrder: 'newest-top', supportsChatPersistence: true, getCurrentChannelId: () => 'ch' } as unknown as PlatformAdapter;
    const start = async () => {
        const hook = renderHook(({ ch, on }: { ch: string | null; on: boolean }) =>
            useFilteredChatBuffer(adapter, 100, ch, ch && on ? `chatHistory:chzzk:${ch}:live` : undefined), { initialProps: { ch: 'ch' as string | null, on: true } });
        await waitFor(() => expect(hook.result.current.savedChats.map(c => c.time)).toContain(50));
        act(() => hook.result.current.addChat({ clone: document.createElement('div'), key: 'u9_900', time: 900, prevKey: null, nickname: '', text: '', badges: [], channel: 'ch' }));
        save.mockClear();
        return hook;
    };
    const saved = () => save.mock.calls.map(([key, p]) => [key, (p as { chats: { key: string }[] }).chats.some(c => c.key === 'u9_900')]);

    it.each([['다른 채널로', 'other'], ['채널이 없는 페이지로', null]])('%s 옮기면 앞 채널 자리에 바로 한 번 저장한다', async (_, ch) => {
        const { rerender } = await start();
        rerender({ ch, on: true });
        expect(saved()).toEqual([['chatHistory:chzzk:ch:live', true]]);
    });
    it('창이 내려갈 때도 저장한다', async () => {
        const { unmount } = await start();
        unmount();
        expect(saved()).toEqual([['chatHistory:chzzk:ch:live', true]]);
    });
    it('채팅 유지를 끌 때는 저장하지 않는다. 지운 채팅이 되살아나지 않게, 그 뒤에 옮겨도 같다', async () => {
        const { rerender, unmount } = await start();
        rerender({ ch: 'ch', on: false });
        rerender({ ch: 'other', on: false });
        unmount();
        expect(save).not.toHaveBeenCalled();
    });
});
