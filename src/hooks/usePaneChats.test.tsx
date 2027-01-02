// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, renderHook } from '@testing-library/react';
import usePaneChats from './usePaneChats';
import { createCollectedList, type CollectedList } from '@/collect/collected-list';
import type { PassedChat } from '@/collect/collector';
import type { PlatformAdapter } from '@/platform';

vi.stubGlobal('browser', { runtime: { id: 'test' } });

const passed = (over: Partial<PassedChat> = {}): PassedChat => ({
    clone: document.createElement('div'), key: 'k', time: 0, prevKey: null, nickname: '', text: '', badges: [], ...over,
});
const adapter = { type: 'chzzk', chatOrder: 'newest-bottom' } as unknown as PlatformAdapter;
let list: CollectedList;
beforeEach(() => { list = createCollectedList({ order: 'newest-bottom', timed: false, channel: 'ch' }); });

describe('수집 창의 캡처 선택', () => {
    it('그린 채팅의 key 속성을 채팅 key로 맞춰 선택 표시가 붙는다', () => {
        // 소켓 채팅을 치지직 원본 모양으로 그리면 원본 key(UUID가 붙은)가 clone에 남아 있다
        const clone = document.createElement('div');
        clone.setAttribute('data-tbc-chat-key', 'uid_1_uuid');
        const capture = { captureMode: true, selectedKeys: new Set(['uid_1']) };
        const { result } = renderHook(() => usePaneChats(list, adapter, capture));
        act(() => { list.add(passed({ clone, key: 'uid_1', time: 1 })); });
        const props = (result.current.chats[0] as React.ReactElement<{ children: React.ReactElement<Record<string, string>> }>).props.children.props;
        expect(props['data-tbc-chat-key']).toBe('uid_1');
        expect(props.className).toContain('tbcv2-capture-selected');
    });
});

describe('수집 창 탭', () => {
    const hiddenOf = (el: React.ReactNode) => (el as React.ReactElement<{ children: React.ReactElement<Record<string, unknown>> }>).props.children.props['data-tbc-chat-tab-hidden'] !== undefined;
    const add = () => act(() => {
        list.add(passed({ key: 'basic', time: 1 }));                  // tabs 없음 = 첫 탭
        list.add(passed({ key: 'don', time: 2, tabs: ['don'] }));
        list.add(passed({ key: 'both', time: 3, tabs: ['d', 'don'] }));
    });

    it('고른 탭이 아닌 채팅은 숨겨 그린다(지우지 않아 업데이트 때 함께 넘어간다)', () => {
        const { result, rerender } = renderHook(({ active }) => usePaneChats(list, adapter, undefined, { active, first: 'd' }),
            { initialProps: { active: 'd' } });
        add();
        expect(result.current.chats.map(hiddenOf)).toEqual([false, true, false]);
        rerender({ active: 'don' });
        expect(result.current.chats.map(hiddenOf)).toEqual([true, false, false]);
    });

    it('채팅이 없는 탭으로 바꾸면 막대 미리보기를 비우고, 돌아오면 다시 보낸다', () => {
        const sent: string[] = [];
        const on = (e: Event) => sent.push(e.type === 'tbc-filtered-chat' ? (e as CustomEvent).detail.text : e.type);
        const types = ['tbc-filtered-chat', 'tbc-tab-empty', 'tbc-chats-cleared'];
        types.forEach(t => window.addEventListener(t, on));
        const { result, rerender } = renderHook(({ active }) => usePaneChats(list, adapter, undefined, { active, first: 'd' }),
            { initialProps: { active: 'd' } });
        sent.length = 0;   // 처음 뜰 때는 앞 창이 보낸 채팅을 지우는 신호를 보낸다
        act(() => list.add(passed({ key: 'a', time: 1, text: '안녕' })));
        rerender({ active: 'don' });
        rerender({ active: 'd' });
        expect(sent).toEqual(['안녕', 'tbc-tab-empty', '안녕']);
        types.forEach(t => window.removeEventListener(t, on));
    });

    it('탭을 쓰지 않으면 숨기지 않는다', () => {
        const { result } = renderHook(() => usePaneChats(list, adapter));
        add();
        expect(result.current.chats.map(hiddenOf)).toEqual([false, false, false]);
    });
});

describe('막대 미리보기', () => {
    it('창이 없는 동안 비운 채팅이 새로 뜬 창의 막대에 남지 않게, 빈 목록으로 떠도 비우는 신호를 보낸다', () => {
        const cleared = vi.fn();
        window.addEventListener('tbc-chats-cleared', cleared);
        renderHook(() => usePaneChats(list, adapter));
        expect(cleared).toHaveBeenCalledTimes(1);
        window.removeEventListener('tbc-chats-cleared', cleared);
    });
    it('차단 목록은 저장된 채팅을 바꾸지 않고, 막대 미리보기에서는 본문을 지운다', async () => {
        const previews: { text: string }[] = [];
        const onPreview = (e: Event) => previews.push((e as CustomEvent).detail);
        window.addEventListener('tbc-filtered-chat', onPreview);
        const { result } = renderHook(() => usePaneChats(list, adapter));
        act(() => list.add({ clone: document.createElement('div'), key: 'u9_900', time: 900, prevKey: null, nickname: '영희', text: '글', badges: [] }));
        const before = result.current.savedChats;
        expect(previews.at(-1)).toMatchObject({ nickname: '영희', text: '글' });
        const block = (uids: string[]) => act(async () => {
            window.dispatchEvent(new MessageEvent('message', { source: window, data: { action: 'tbc-socket-chat', kind: 'block-list', uids } } as MessageEventInit));
        });
        await block(['u9']);
        expect(previews.at(-1)).toMatchObject({ nickname: '영희', text: '' });
        expect(result.current.savedChats).toBe(before);
        await block([]);
        expect(previews.at(-1)).toMatchObject({ nickname: '영희', text: '글' });
        window.removeEventListener('tbc-filtered-chat', onPreview);
    });

    it('탭만 비었다가 목록이 모두 비면 비우는 신호도 보낸다', () => {
        const cleared = vi.fn();
        renderHook(() => usePaneChats(list, adapter, undefined, { active: 'd', first: 'd' }));
        act(() => list.add(passed({ key: 'don', time: 1, tabs: ['don'] })));
        window.addEventListener('tbc-chats-cleared', cleared);
        act(() => list.clear());
        expect(cleared).toHaveBeenCalledTimes(1);
        window.removeEventListener('tbc-chats-cleared', cleared);
    });
    it('차단한 사용자라도 원본이 그려 준 채팅은 접지 않고, 접은 채팅은 새 채팅이 아니라고 적는다', async () => {
        const previews: object[] = [];
        const onPreview = (e: Event) => previews.push((e as CustomEvent).detail);
        window.addEventListener('tbc-filtered-chat', onPreview);
        const { result } = renderHook(() => usePaneChats(list, adapter));
        act(() => list.add(passed({ key: 'u9_1', time: 1, text: '글', allowed: true })));
        const block = (uids: string[]) => act(async () => {
            window.dispatchEvent(new MessageEvent('message', { source: window, data: { action: 'tbc-socket-chat', kind: 'block-list', uids } } as MessageEventInit));
        });
        await block(['u9']);
        expect(previews.at(-1)).toMatchObject({ text: '글' });
        expect(previews.at(-1)).not.toHaveProperty('covered');
        expect(result.current.savedChats[0].allowed).toBe(true);
        act(() => list.add(passed({ key: 'u8_2', time: 2, text: '둘' })));
        expect(previews.at(-1)).not.toHaveProperty('again');
        await block(['u8']);
        expect(previews.at(-1)).toMatchObject({ text: '', covered: true, again: true });
        window.removeEventListener('tbc-filtered-chat', onPreview);
    });
});

describe('클린봇이 가린 채팅', () => {
    const FOLDED = '<div class="tbc-chat tbc-chat--cleanbot"><span class="tbc-chat-text"><details class="tbc-chat-cleanbot"><summary>가림</summary><i>원문</i></details></span></div>';
    const clone = (html: string) => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild as HTMLElement; };
    const shown = (el: React.ReactNode) => renderToStaticMarkup(el as React.ReactElement);
    const pane = (show = false) => renderHook(({ show }) => usePaneChats(list, adapter, undefined, undefined, show), { initialProps: { show } });

    it('설정을 바꾸면 이미 수집한 채팅도 펴지고, 되돌리면 접힌다. 목록은 그대로다', () => {
        const { result, rerender } = pane();
        act(() => { list.add(passed({ clone: clone(FOLDED), key: 'u_1', time: 1 })); });
        expect(shown(result.current.chats[0])).toContain('<details');
        rerender({ show: true });
        expect(shown(result.current.chats[0])).toContain('원문');
        expect(shown(result.current.chats[0])).not.toContain('<details');
        expect(list.chats()[0].html).toContain('<details');
        rerender({ show: false });
        expect(shown(result.current.chats[0])).toContain('<details');
    });
    it('원문 표시여도 운영자가 가린 채팅은 가린다', () => {
        const { result } = pane(true);
        act(() => { list.add(passed({ clone: clone(FOLDED), key: 'u_1', time: 1 })); });
        act(() => { list.update({ key: 'u_1', blind: { id: 'u_1', blindType: 'HIDDEN' } }); });
        expect(shown(result.current.chats[0])).not.toContain('원문');
    });
    it('막대 미리보기도 설정을 따른다', () => {
        const sent: string[] = [];
        const on = (e: Event) => sent.push((e as CustomEvent).detail.text);
        window.addEventListener('tbc-filtered-chat', on);
        const { rerender } = pane();
        act(() => { list.add(passed({ clone: clone(FOLDED), key: 'u_1', time: 1 })); });
        rerender({ show: true });
        window.removeEventListener('tbc-filtered-chat', on);
        expect(sent).toEqual(['', '원문']);
    });
});
