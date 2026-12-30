// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useFilteredChatBuffer, { SavedChat, trimChats } from './useFilteredChatBuffer';
import { PlatformAdapter } from '@/platform';
import { PassedChat } from './useChatStream';

// 확장과 연결된 상태로 본다(lifecycle.contextAlive가 runtime.id를 본다). 끊긴 경우는 아래 테스트에서 따로.
vi.stubGlobal('browser', { runtime: { id: 'test' } });

// addChat이 받는 PassedChat 빌더. 실제 DOM clone은 빈 div로 충분 — buffer는
// 정렬/dedupe/트림 로직만 다루고 JSX 내용은 들여다보지 않음.
const passed = (over: Partial<PassedChat> = {}): PassedChat => ({
    clone: document.createElement('div'),
    key: 'k',
    time: 0,
    prevKey: null,
    nickname: '',
    text: '',
    badges: [],
    ...over,
});

// adapter는 chatOrder와 지금 보는 채널만 buffer가 사용. 그 외 메서드/필드는 mock.
let page: string | null = 'aaa';
function makeAdapter(chatOrder: 'newest-top' | 'newest-bottom'): PlatformAdapter {
    return { chatOrder, getCurrentChannelId: () => page } as unknown as PlatformAdapter;
}

describe('useFilteredChatBuffer', () => {
    it('starts empty', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100));
        expect(result.current.chats).toEqual([]);
    });

    it('addChat appends a new chat', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100));

        act(() => result.current.addChat(passed({ key: 'a', time: 1 })));

        expect(result.current.chats).toHaveLength(1);
        expect(result.current.chats[0].key).toBe('a');
    });

    it('redraw는 그릴 수 있는 채팅만 바꾸고 순서와 나머지는 그대로 둔다', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100));
        act(() => result.current.addChat(passed({ key: 'a', time: 1, nickname: '가' })));
        act(() => result.current.addChat(passed({ key: 'b', time: 2 })));
        const old = result.current.savedChats[1];
        act(() => result.current.redraw(key => {
            if (key !== 'a') return null;
            const el = document.createElement('b');
            el.textContent = '새 틀';
            return el;
        }));
        expect(result.current.savedChats[0]).toMatchObject({ key: 'a', nickname: '가', html: '<b>새 틀</b>' });
        expect(result.current.savedChats[1]).toBe(old);
    });

    it('dedupes by key — same key added twice produces one entry', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100));

        act(() => result.current.addChat(passed({ key: 'a', time: 1 })));
        act(() => result.current.addChat(passed({ key: 'a', time: 99 })));

        expect(result.current.chats).toHaveLength(1);
    });

    // 삽입 위치는 host DOM의 prevSibling 기준. time 안 봄.
    // newest-bottom(twitch, normal column): host가 DOM 끝에 append → prevKey = 직전 chat.
    it('newest-bottom: places by DOM prev sibling', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100));

        act(() => result.current.addChat(passed({ key: 'b', time: 200, prevKey: null })));
        act(() => result.current.addChat(passed({ key: 'a', time: 100, prevKey: 'b' })));
        act(() => result.current.addChat(passed({ key: 'c', time: 300, prevKey: 'a' })));

        // 'a'의 time이 더 작아도 DOM 순서대로 b, a, c.
        expect(result.current.chats.map(c => c.key)).toEqual(['b', 'a', 'c']);
    });

    // newest-top(chzzk, column-reverse): host가 DOM[0]에 prepend → prevKey = null.
    it('newest-top: prepends when prevKey is null (chzzk live pattern)', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-top'), 100));

        act(() => result.current.addChat(passed({ key: 'b', time: 200, prevKey: null })));
        act(() => result.current.addChat(passed({ key: 'a', time: 100, prevKey: null })));
        act(() => result.current.addChat(passed({ key: 'c', time: 300, prevKey: null })));

        // 마지막 도착 'c'가 맨 앞. time 무관.
        expect(result.current.chats.map(c => c.key)).toEqual(['c', 'a', 'b']);
    });

    it('newest-bottom: when maxChats is reached, trims from the start (oldest)', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 3));

        act(() => result.current.addChat(passed({ key: 'a', time: 1, prevKey: null })));
        act(() => result.current.addChat(passed({ key: 'b', time: 2, prevKey: 'a' })));
        act(() => result.current.addChat(passed({ key: 'c', time: 3, prevKey: 'b' })));
        act(() => result.current.addChat(passed({ key: 'd', time: 4, prevKey: 'c' })));

        // newest-bottom이라 정렬은 ascending. 트림은 시작(=오래된 것)부터.
        expect(result.current.chats.map(c => c.key)).toEqual(['b', 'c', 'd']);
    });

    it('newest-bottom: prevKey가 null인 새 채팅은 끝에 붙고, 꽉 찬 상태에서도 살아남는다', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 3));
        for (const key of ['a', 'b', 'c']) act(() => result.current.addChat(passed({ key, prevKey: `host-${key}` })));
        act(() => result.current.addChat(passed({ key: 'd', prevKey: null })));
        expect(result.current.savedChats.map(c => c.key)).toEqual(['b', 'c', 'd']);
    });

    it('newest-top: when maxChats is reached, trims from the end (oldest)', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-top'), 3));

        act(() => result.current.addChat(passed({ key: 'a', time: 1 })));
        act(() => result.current.addChat(passed({ key: 'b', time: 2 })));
        act(() => result.current.addChat(passed({ key: 'c', time: 3 })));
        act(() => result.current.addChat(passed({ key: 'd', time: 4 })));

        // newest-top이라 정렬은 descending. 트림은 끝(=오래된 것)부터.
        // 4개 추가됐으니 max 3을 넘는 1개를 끝에서 잘라낼 수 있어야 함. 다만 현재
        // 구현은 splice(length-1, overflow)라 *마지막 1개만* 잘라냄 (오래된 게
        // 가장 끝에 있으므로 의도 일치).
        expect(result.current.chats.map(c => c.key)).toEqual(['d', 'c', 'b']);
    });

    it('updateChat replaces html/text in place, keeping position', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-top'), 100));
        const blinded = document.createElement('div');
        blinded.textContent = 'blinded';

        act(() => result.current.addChat(passed({ key: 'a', time: 1, prevKey: null, text: '원문' })));
        act(() => result.current.addChat(passed({ key: 'b', time: 2, prevKey: null })));
        act(() => result.current.updateChat({ key: 'a', clone: blinded, text: '' }));

        expect(result.current.savedChats.map(c => c.key)).toEqual(['b', 'a']);
        expect(result.current.savedChats[1]).toMatchObject({ html: '<div>blinded</div>', text: '', time: 1 });
    });

    it('updateChat ignores unknown keys', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-top'), 100));
        act(() => result.current.addChat(passed({ key: 'a', time: 1 })));
        const before = result.current.savedChats;
        act(() => result.current.updateChat({ key: 'zzz', clone: document.createElement('div'), text: '' }));
        expect(result.current.savedChats).toBe(before);
    });

    it('clear empties the buffer', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100));

        act(() => result.current.addChat(passed({ key: 'a', time: 1 })));
        act(() => result.current.addChat(passed({ key: 'b', time: 2 })));
        expect(result.current.chats).toHaveLength(2);

        act(() => result.current.clear());
        expect(result.current.chats).toEqual([]);
    });
    // 채널 이동 시 옛 채널 채팅 잔류 회귀 방지. 이전 구현은 switch 감지를
    // persistenceKey로 했는데, 그 key는 chatPersistence off / non-live 페이지에서
    // undefined라 (a) 설정 off면 영영 안 비워지고 (b) live→non-live→live 경유 시
    // 직전 채널 기억이 날아가 감지 자체를 놓쳤다.
    describe('channel switch', () => {
        afterEach(() => { page = 'aaa'; });
        const renderWithChannel = (initial: string | null) => renderHook(
            ({ ch }: { ch: string | null }) => useFilteredChatBuffer(makeAdapter('newest-top'), 100, ch),
            { initialProps: { ch: initial } },
        );

        it('clears the buffer on channel switch even with persistence disabled', () => {
            const { result, rerender } = renderWithChannel('aaa');

            act(() => result.current.addChat(passed({ key: 'a', time: 1 })));
            act(() => result.current.addChat(passed({ key: 'b', time: 2 })));
            expect(result.current.chats).toHaveLength(2);

            rerender({ ch: 'bbb' });
            expect(result.current.chats).toEqual([]);
        });

        it('still detects the switch when a non-live page is passed through', () => {
            const { result, rerender } = renderWithChannel('aaa');

            act(() => result.current.addChat(passed({ key: 'a', time: 1 })));
            // 채널 홈/검색 등 channelId 미확정 구간 — 여기선 비우지 않고 기억만 유지.
            rerender({ ch: null });
            expect(result.current.chats).toHaveLength(1);

            rerender({ ch: 'bbb' });
            expect(result.current.chats).toEqual([]);
        });

        it('어느 길로 언제 들어왔든 다른 채널의 채팅은 보이지 않고, 그 채널로 돌아가면 보인다', () => {
            const { result, rerender } = renderWithChannel('aaa');
            const keys = () => result.current.savedChats.map(c => c.key);
            const add = (key: string, channel?: string) => act(() => result.current.addChat(passed({ key, time: 1, channel })));
            add('a1', 'aaa');
            // 주소는 바뀌었지만 창은 아직 모르는 사이에 온 새 채널의 채팅
            page = 'bbb';
            add('b1', 'bbb');
            expect(keys()).toEqual(['a1']);
            rerender({ ch: 'bbb' });
            expect(keys()).toEqual(['b1']);
            expect(result.current.chats).toHaveLength(1);
            // 옮긴 뒤 늦게 온 앞 채널의 채팅
            add('a2', 'aaa');
            expect(keys()).toEqual(['b1']);
            // 채널이 적히지 않았으면 지금 보는 채널로 본다
            add('b2');
            expect(keys().sort()).toEqual(['b1', 'b2']);
            page = 'aaa';
            rerender({ ch: 'aaa' });
            expect(keys()).toEqual(['a2']);
        });

        it('트위치 주소의 대소문자는 같은 채널로 본다', () => {
            const { result } = renderWithChannel('StreamerName');
            act(() => result.current.addChat(passed({ channel: 'streamername' })));
            expect(result.current.chats).toHaveLength(1);
        });

        it('keeps chats when the same channel id re-renders', () => {
            const { result, rerender } = renderWithChannel('aaa');

            act(() => result.current.addChat(passed({ key: 'a', time: 1 })));
            rerender({ ch: 'aaa' });

            expect(result.current.chats).toHaveLength(1);
        });

        it('keeps chats when the channel id resolves for the first time', () => {
            const { result, rerender } = renderWithChannel(null);

            // mount 직후 URL 파싱 전에 들어온 채팅 — 첫 확정은 이동이 아니므로 보존.
            act(() => result.current.addChat(passed({ key: 'a', time: 1 })));
            rerender({ ch: 'aaa' });

            expect(result.current.chats).toHaveLength(1);
        });
    });

    describe('확장과 끊긴 뒤', () => {
        afterEach(() => vi.stubGlobal('browser', { runtime: { id: 'test' } }));

        it('새 채팅을 받지 않는다 — 다시 그리다 창이 내려가지 않게, 새 스크립트가 그대로 넘겨받게', () => {
            const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100));
            act(() => result.current.addChat(passed({ key: 'a' })));
            vi.stubGlobal('browser', { runtime: {} });
            act(() => result.current.addChat(passed({ key: 'b' })));
            expect(result.current.savedChats.map(c => c.key)).toEqual(['a']);
        });
    });
});

describe('useFilteredChatBuffer 캡처 선택', () => {
    it('그린 채팅의 key 속성을 채팅 key로 맞춰 선택 표시가 붙는다', () => {
        // 소켓 채팅을 치지직 원본 모양으로 그리면 원본 key(UUID가 붙은)가 clone에 남아 있다
        const clone = document.createElement('div');
        clone.setAttribute('data-tbc-chat-key', 'uid_1_uuid');
        const capture = { captureMode: true, selectedKeys: new Set(['uid_1']) };
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-top'), 100, null, undefined, capture));
        act(() => { result.current.addChat(passed({ clone, key: 'uid_1', time: 1 })); });
        const props = (result.current.chats[0] as React.ReactElement<{ children: React.ReactElement<Record<string, string>> }>).props.children.props;
        expect(props['data-tbc-chat-key']).toBe('uid_1');
        expect(props.className).toContain('tbcv2-capture-selected');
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
    it('tabs가 없으면 첫 탭, 여러 탭이면 한 탭이라도 남을 자리가 있으면 남는다', () => {
        const list = [c('both', ['d', 'don']), c('1'), c('2')];
        expect(trimChats(list, 2, 'newest-bottom', 'd').map(x => x.key)).toEqual(['both', '1', '2']);
    });
});

describe('useFilteredChatBuffer 수집 창 탭', () => {
    const hiddenOf = (el: React.ReactNode) => (el as React.ReactElement<{ children: React.ReactElement<Record<string, unknown>> }>).props.children.props['data-tbc-chat-tab-hidden'] !== undefined;
    const add = (result: { current: ReturnType<typeof useFilteredChatBuffer> }) => act(() => {
        result.current.addChat(passed({ key: 'basic', time: 1 }));                  // tabs 없음 = 첫 탭
        result.current.addChat(passed({ key: 'don', time: 2, tabs: ['don'] }));
        result.current.addChat(passed({ key: 'both', time: 3, tabs: ['d', 'don'] }));
    });

    it('고른 탭이 아닌 채팅은 숨겨 그린다(지우지 않아 업데이트 때 함께 넘어간다)', () => {
        const { result, rerender } = renderHook(({ active }) => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100, null, undefined, undefined, { active, first: 'd' }),
            { initialProps: { active: 'd' } });
        add(result);
        expect(result.current.chats.map(hiddenOf)).toEqual([false, true, false]);
        rerender({ active: 'don' });
        expect(result.current.chats.map(hiddenOf)).toEqual([true, false, false]);
    });

    it('채팅이 없는 탭으로 바꾸면 막대 미리보기를 비우고, 돌아오면 다시 보낸다', () => {
        const sent: string[] = [];
        const on = (e: Event) => sent.push(e.type === 'tbc-filtered-chat' ? (e as CustomEvent).detail.text : e.type);
        const types = ['tbc-filtered-chat', 'tbc-tab-empty', 'tbc-chats-cleared'];
        types.forEach(t => window.addEventListener(t, on));
        const { result, rerender } = renderHook(({ active }) => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100, null, undefined, undefined, { active, first: 'd' }),
            { initialProps: { active: 'd' } });
        expect(sent).toEqual([]);
        act(() => result.current.addChat(passed({ key: 'a', time: 1, text: '안녕' })));
        rerender({ active: 'don' });
        rerender({ active: 'd' });
        expect(sent).toEqual(['안녕', 'tbc-tab-empty', '안녕']);
        types.forEach(t => window.removeEventListener(t, on));
    });

    it('탭을 쓰지 않으면 숨기지 않는다', () => {
        const { result } = renderHook(() => useFilteredChatBuffer(makeAdapter('newest-bottom'), 100, null));
        add(result);
        expect(result.current.chats.map(hiddenOf)).toEqual([false, false, false]);
    });
});
