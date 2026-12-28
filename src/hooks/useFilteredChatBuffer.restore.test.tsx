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
        { key: 'u2_200_r2', time: 200, html: '<div>b</div>' },
        { key: 'u1_100_r1', time: 100, html: '<div>a</div>' },
    ],
}));
vi.mock('@/utils/chat-history-store', () => ({
    hasChatHistoryStore: () => true,
    loadChatHistory: async () => ({ version: 1, chats: [
        { key: 'u0_50', time: 50, html: '<div>z</div>' },
        { key: 'u1_100', time: 100, html: '<div>a</div>' },
        { key: 'u2_200', time: 200, html: '<div>b</div>' },
    ] }),
    saveChatHistory: async () => {},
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
