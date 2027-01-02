// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// shadow 비교는 dev(테스트 포함)에서 자동으로 켜지고 비교용으로 extract를 부른다 — 여기선 끈다.
vi.mock('@/content-scripts/chzzk/socket-shadow', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/content-scripts/chzzk/socket-shadow')>()),
    isSocketShadowEnabled: () => false,
}));

import { createCollector, VERDICT_LIMIT, type CollectorDeps } from './collector';
import type { PlatformAdapter } from '@/platform';
import type { ChatInfo } from '@/interfaces/chat';
import { CHAT_ATTR, PROCESSED_CHAT_CLASS, TBC_CHAT_PASSED_ACTION, TBC_SOCKET_CHAT_ACTION, TBC_SOCKET_REPLAY_ACTION, TbcSocketChatMessage } from '@/interfaces/chat-attributes';
import type { ChzzkSocketChat } from '@/platform/chzzk-socket';

// 소켓 렌더 모드의 끝단 흐름: 탭 메시지 → 필터 → 렌더 → Container, 그리고 블라인드 이벤트 → 교체.

const adapter = {
    type: 'chzzk',
    extract: vi.fn(() => undefined),
    prepareChatClone: vi.fn((el: HTMLElement) => el.setAttribute('data-prepared', '1')),
    getCurrentChannelId: vi.fn(() => 'a'),
} as unknown as PlatformAdapter;

function chat(over: Partial<ChzzkSocketChat> = {}): ChzzkSocketChat {
    return {
        id: 'u1_1000', uid: 'u1', time: 1000, type: 1, status: 'NORMAL',
        nickname: '시청자', anonymous: false, message: '원문', emojis: {},
        badges: ['b1'], verified: false, userRoleCode: 'common_user', extras: {},
        ...over,
    };
}

// window.postMessage는 비동기라 바로 dispatch — 핸들러는 e.source === window만 본다.
function send(data: unknown) {
    window.dispatchEvent(new MessageEvent('message', { data, source: window }));
}
// union의 각 갈래에서 action만 뺀다 (Omit을 union에 바로 쓰면 공통 필드만 남는다).
type WithoutAction<T> = T extends unknown ? Omit<T, 'action'> : never;
const sock = (msg: WithoutAction<TbcSocketChatMessage>) => send({ action: TBC_SOCKET_CHAT_ACTION, ...msg });

const unmounts: (() => void)[] = [];
function start(predicate: CollectorDeps['predicate'], add: CollectorDeps['sink']['add'], update: CollectorDeps['sink']['update'], templateMode?: CollectorDeps['templateMode']) {
    const collector = createCollector({ adapter, predicate, sink: { add, update }, templateMode });
    collector.ready();
    return { result: { current: collector }, unmount: () => collector.stop() };
}

function setup(predicate = (c: ChatInfo) => ({ pass: c.badges.includes('b1') })) {
    const passed = vi.fn();
    const updated = vi.fn();
    const { unmount } = start(predicate, passed, updated);
    unmounts.push(unmount);
    return { passed, updated };
}

/** 원본(host html)이 끝내 안 오는 경우 — 대기 시간이 지나 직접 그린다. */
const noOriginal = () => vi.advanceTimersByTime(1200);

describe('수집기 — 소켓 렌더 모드 (원본이 안 와서 직접 그리는 경로)', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
    });
    afterEach(() => {
        // 이전 테스트의 hook이 남아 있으면 그 listener도 메시지를 받는다.
        unmounts.splice(0).forEach(u => u());
        vi.mocked(adapter.extract).mockClear();
        vi.mocked(adapter.prepareChatClone).mockClear();
        vi.useRealTimers();
        localStorage.clear();
    });

    it('필터를 통과한 소켓 채팅만 렌더해서 넘긴다', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat(), chat({ id: 'u2_1000', uid: 'u2', badges: [] })] });
        noOriginal();
        expect(passed).toHaveBeenCalledTimes(1);
        const p = passed.mock.calls[0][0];
        expect(p).toMatchObject({ key: 'u1_1000', time: 1000, prevKey: '', nickname: '시청자', text: '원문' });
        expect(p.clone.querySelector('.tbc-chat-text').textContent).toBe('원문');
    });

    it('라이브 채팅엔 보관함 값을 싣지 않는다 — 보관은 chzzk-archive-feed가 소켓에서 바로 한다', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        noOriginal();
        expect(passed.mock.calls[0][0].archive).toBeUndefined();
    });

    it('실시간 채팅에만 온 순서를 적는다. 최근 채팅 묶음은 시각으로 자리를 찾는다', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: true, chats: [chat()] });
        sock({ kind: 'chats', recent: false, chats: [chat({ id: 'u1_3000', time: 3000 }), chat({ id: 'u1_2000', time: 2000 })] });
        noOriginal();
        const [past, first, second] = passed.mock.calls.map((c: any) => c[0].arrival);
        expect(past).toBeUndefined();
        expect(second).toBeGreaterThan(first);
    });

    it('소켓 탭이 적은 순서를 그대로 쓴다. 넘겨받은 채팅도 같다', () => {
        const { passed } = setup();
        const chats = [chat({ id: 'u1_3000', time: 3000 }), chat({ id: 'u1_2000', time: 2000 })];
        send({ action: TBC_SOCKET_REPLAY_ACTION, kind: 'chats', recent: false, channelId: 'a', arrival: 7, chats });
        noOriginal();
        expect(passed.mock.calls.map((c: any) => [c[0].arrival, c[0].replayed])).toEqual([[7, true], [8, true]]);
    });
    it('순서를 적지 않던 버전의 탭에서 넘겨받은 채팅에는 순서를 지어내지 않는다', () => {
        const { passed } = setup();
        send({ action: TBC_SOCKET_REPLAY_ACTION, kind: 'chats', recent: false, channelId: 'a', chats: [chat()] });
        noOriginal();
        expect(passed.mock.calls[0][0].arrival).toBeUndefined();
    });

    it('같은 채팅은 한 번만 (recent와 live 중복)', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: true, chats: [chat()] });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        noOriginal();
        expect(passed).toHaveBeenCalledTimes(1);
    });

    it('처리한 채팅은 최근 VERDICT_LIMIT개만 기억한다 (오래 켜 두어도 메모리가 계속 늘지 않게)', () => {
        const { passed } = setup();
        const others = Array.from({ length: VERDICT_LIMIT }, (_, i) => chat({ id: `x_${i}`, uid: 'x', badges: [] }));
        const first = chat(), last = chat({ id: 'u2_2000', uid: 'u2', time: 2000 });
        // 나눠 넣는다. 한꺼번에 기다리는 채팅이 많으면 가짜 타이머가 몇 초씩 걸린다(실제 타이머는 그렇지 않다)
        const all = [first, ...others, last];
        for (let i = 0; i < all.length; i += 250) {
            sock({ kind: 'chats', recent: false, chats: all.slice(i, i + 250) });
            noOriginal();
        }
        expect(passed).toHaveBeenCalledTimes(2);
        // 최근 채팅은 다시 와도 거르고, 상한 밖으로 밀려난 채팅은 기억에 없다
        sock({ kind: 'chats', recent: true, chats: [last] });
        noOriginal();
        expect(passed).toHaveBeenCalledTimes(2);
        sock({ kind: 'chats', recent: true, chats: [first] });
        noOriginal();
        expect(passed).toHaveBeenCalledTimes(3);
    });

    it('나중에 블라인드되면 같은 key로 교체 — 원문이 사라지고 미리보기 텍스트도 비운다', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        noOriginal();
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'HIDDEN' } });
        expect(updated).toHaveBeenCalledTimes(1);
        const u = updated.mock.calls[0][0];
        expect(u.key).toBe('u1_1000');
        expect(u.text).toBe('');
        expect(u.clone.textContent).not.toContain('원문');
        expect(u.clone.querySelector('.tbc-chat-blinded')).not.toBeNull();
    });

    it('클린봇 블라인드는 클릭해서 볼 수 있는 형태로', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        noOriginal();
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'CBOTBLIND' } });
        expect(updated.mock.calls[0][0].clone.querySelector('details.tbc-chat-cleanbot > i').textContent).toBe('원문');
    });

    it('해제(CANCEL)되면 원문으로 되돌린다', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat({ status: 'BLIND' })] });
        noOriginal();
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'CANCEL', message: { content: '돌아온 원문', emojis: {} } } });
        const u = updated.mock.calls[0][0];
        expect(u.text).toBe('돌아온 원문');
        expect(u.clone.querySelector('.tbc-chat-text').textContent).toBe('돌아온 원문');
    });

    it('소켓 원본이 없는 채팅의 블라인드는 신호 그대로 창에 넘긴다', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat({ badges: [] })] });
        noOriginal();
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'HIDDEN' } });
        expect(updated.mock.calls).toEqual([[{ key: 'u1_1000', blind: { id: 'u1_1000', blindType: 'HIDDEN' } }]]);
    });

    it('최근 채팅이 가려진 상태로 오면 이미 수집한 채팅에도 알린다. 클린봇과 라이브 채팅은 아니다', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat({ status: 'HIDDEN' })] });
        sock({ kind: 'chats', recent: true, chats: [chat({ id: 'u2_1', status: 'CBOTBLIND' })] });
        expect(updated).not.toHaveBeenCalled();
        sock({ kind: 'chats', recent: true, chats: [chat({ id: 'u3_1', status: 'HIDDEN' })] });
        expect(updated.mock.calls).toEqual([[{ key: 'u3_1', blind: { id: 'u3_1', blindType: 'HIDDEN' } }]]);
    });

    it('소켓이 동작하면 라이브 HTML 채팅은 수집하지 않는다', () => {
        const { passed } = setup(c => ({ pass: c.nickName !== '안 걸림' }));
        sock({ kind: 'chats', recent: false, chats: [chat({ id: 'u8_1', nickname: '안 걸림' })] });
        send({ action: TBC_CHAT_PASSED_ACTION, key: 'u9_5_r', time: 5, prevKey: null, html: '<div>html</div>' });
        noOriginal();
        expect(adapter.extract).not.toHaveBeenCalled();
        expect(passed).not.toHaveBeenCalled();
    });

    it('로컬 플래그로 끄면 소켓 메시지를 무시한다', () => {
        localStorage.setItem('tbc:socket-render', '0');
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        noOriginal();
        expect(passed).not.toHaveBeenCalled();
    });
});

describe('수집기: 채널을 옮긴 뒤 앞 채널의 채팅', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
    });
    afterEach(() => {
        unmounts.splice(0).forEach(u => u());
        vi.mocked(adapter.getCurrentChannelId).mockReturnValue('a');
        vi.useRealTimers();
        localStorage.clear();
    });
    const from = (channelId: string | undefined, over: Partial<ChzzkSocketChat> = {}) =>
        sock({ kind: 'chats', recent: false, channelId, chats: [chat(over)] });
    const move = (id: string) => vi.mocked(adapter.getCurrentChannelId).mockReturnValue(id);

    // 다른 채널의 것을 보이지 않게 하는 일은 버퍼(onlyChannel)가 한다. 여기서는 받은 채널이 끝까지 적혀 가는지 본다
    const channels = (passed: ReturnType<typeof setup>['passed']) => passed.mock.calls.map(c => [c[0].key, c[0].channel]);

    it.each([['채널이 적힌', 'a'], ['채널이 적히지 않은', undefined]])('원본을 기다리는 사이 옮겨도 받은 채널로 적는다 (%s 메시지)', (_, id) => {
        const { passed } = setup();
        from(id);
        move('b');
        noOriginal();
        expect(channels(passed)).toEqual([['u1_1000', 'a']]);
    });

    it('기다리는 중 블라인드돼도 받은 채널로 적는다', () => {
        const { passed } = setup();
        from('a');
        move('b');
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'HIDDEN' } });
        expect(channels(passed)).toEqual([['u1_1000', 'a']]);
    });

    it('옮긴 뒤 늦게 온 앞 채널의 채팅은 앞 채널로 적는다', () => {
        const { passed } = setup();
        move('b');
        from('a');
        from('b', { id: 'u2_2000', uid: 'u2', time: 2000 });
        noOriginal();
        expect(channels(passed)).toEqual([['u1_1000', 'a'], ['u2_2000', 'b']]);
    });
});

describe('수집기 — 원본 우선 표시', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
    });
    afterEach(() => {
        unmounts.splice(0).forEach(u => u());
        vi.mocked(adapter.prepareChatClone).mockClear();
        vi.useRealTimers();
        localStorage.clear();
    });

    const hostHtml = (key: string, text = '원본') => send({
        action: TBC_CHAT_PASSED_ACTION, key, time: 1000, prevKey: null,
        html: `<div data-tbc-chat-key="${key}"><span class="host">${text}</span></div>`,
    });

    it('원본이 그려지면 그 복제본을 넘긴다 (기존 HTML 경로와 같은 결과)', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        expect(passed).not.toHaveBeenCalled();
        hostHtml('u1_1000_rand');
        expect(passed).toHaveBeenCalledTimes(1);
        const p = passed.mock.calls[0][0];
        expect(p.key).toBe('u1_1000');
        expect(p.clone.querySelector('.host').textContent).toBe('원본');
        expect(p.clone.getAttribute('data-prepared')).toBe('1');
    });

    it('1.2초 안에 원본이 없으면 일단 직접 그린다', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(1199);
        expect(passed).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(passed).toHaveBeenCalledTimes(1);
        expect(passed.mock.calls[0][0].clone.classList.contains('tbc-chat')).toBe(true);
    });

    it('직접 그린 뒤 원본이 오면 원본으로 교체한다 (원본 우선)', () => {
        const { passed, updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(1200);
        hostHtml('u1_1000_rand', '늦은 원본');
        expect(passed).toHaveBeenCalledTimes(1);
        expect(updated).toHaveBeenCalledTimes(1);
        const u = updated.mock.calls[0][0];
        expect(u).toMatchObject({ key: 'u1_1000', text: '원문' });
        expect(u.clone.querySelector('.host').textContent).toBe('늦은 원본');
        expect(u.clone.getAttribute('data-prepared')).toBe('1');
    });

    it('교체는 한 번만 (가상 스크롤로 원본이 다시 와도)', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(1200);
        hostHtml('u1_1000_r1');
        hostHtml('u1_1000_r2');
        expect(updated).toHaveBeenCalledTimes(1);
    });

    it('10초가 넘게 늦은 원본으로는 교체하지 않는다', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(1200);
        vi.setSystemTime(Date.now() + 10_001);
        hostHtml('u1_1000_rand');
        expect(updated).not.toHaveBeenCalled();
    });

    it('직접 그린 뒤 블라인드됐으면 늦게 온 원본으로 바꾸지 않는다', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(1200);
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'HIDDEN' } });
        hostHtml('u1_1000_rand');
        expect(updated).toHaveBeenCalledTimes(1);
        expect(updated.mock.calls[0][0].clone.querySelector('.tbc-chat-blinded')).not.toBeNull();
    });

    it('원본이 소켓보다 먼저 와도 원본을 쓴다', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat({ id: 'u8_1', badges: [] })] });
        hostHtml('u1_1000_rand', '먼저 온 원본');
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        expect(passed).toHaveBeenCalledTimes(1);
        expect(passed.mock.calls[0][0].clone.querySelector('.host').textContent).toBe('먼저 온 원본');
    });

    it('필터에 걸리지 않은 채팅은 원본이 와도 넘기지 않는다', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat({ badges: [] })] });
        hostHtml('u1_1000_rand');
        vi.advanceTimersByTime(5000);
        expect(passed).not.toHaveBeenCalled();
    });

    it('기다리는 중 블라인드되면 바로 직접 그린 (가려진) 모양으로', () => {
        const { passed, updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'HIDDEN' } });
        expect(passed).toHaveBeenCalledTimes(1);
        expect(passed.mock.calls[0][0].clone.querySelector('.tbc-chat-blinded')).not.toBeNull();
        expect(updated).not.toHaveBeenCalled();
        hostHtml('u1_1000_rand');
        vi.advanceTimersByTime(5000);
        expect(passed).toHaveBeenCalledTimes(1);
    });

    it('원본으로 넣은 뒤 블라인드되면 직접 그린 모양으로 교체', () => {
        const { updated } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        hostHtml('u1_1000_rand');
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'BLIND' } });
        expect(updated.mock.calls[0][0].clone.querySelector('.tbc-chat-blinded')).not.toBeNull();
    });

    it('unmount하면 대기 타이머도 정리', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        unmounts.splice(0).forEach(u => u());
        vi.advanceTimersByTime(5000);
        expect(passed).not.toHaveBeenCalled();
    });
});

describe('수집기 — 사용자 템플릿 켜짐', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
    });
    afterEach(() => {
        unmounts.splice(0).forEach(u => u());
        vi.useRealTimers();
        localStorage.clear();
    });

    function setupCustom(templates: Record<string, string>) {
        const passed = vi.fn();
        const updated = vi.fn();
        const { unmount } = start(
            c => ({ pass: c.badges.includes('b1') }), passed, updated,
            () => ({ custom: true, templates }),
        );
        unmounts.push(unmount);
        return { passed, updated };
    }

    it('원본을 기다리지 않고 바로 사용자 템플릿으로 그린다', () => {
        const { passed } = setupCustom({ chat: '<b class="mine">{{nickname}}: {{message}}</b>' });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        expect(passed).toHaveBeenCalledTimes(1);
        expect(passed.mock.calls[0][0].clone.querySelector('.mine').textContent).toBe('시청자: 원문');
    });

    it('블라인드 표시도 사용자 템플릿으로 (가리기는 messageHtml에 들어 있다)', () => {
        const { updated } = setupCustom({ chat: '<b class="mine">{{{messageHtml}}}</b>' });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'HIDDEN' } });
        const clone = updated.mock.calls[0][0].clone;
        expect(clone.querySelector('.mine .tbc-chat-blinded')).not.toBeNull();
        expect(clone.textContent).not.toContain('원문');
    });

    it('고치지 않은 종류는 기본 템플릿', () => {
        const { passed } = setupCustom({ donation: '<i>후원</i>' });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        expect(passed.mock.calls[0][0].clone.querySelector('.tbc-chat-nick').textContent).toBe('시청자');
    });
});

describe('수집기 — 다시보기 (REST로 미리 받은 채팅)', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
    });
    afterEach(() => {
        unmounts.splice(0).forEach(u => u());
        vi.mocked(adapter.extract).mockClear();
        vi.mocked(adapter.prepareChatClone).mockClear();
        vi.useRealTimers();
        localStorage.clear();
    });

    const vodChat = (over: Partial<ChzzkSocketChat> = {}) => chat({ playerTime: 61_000, ...over });
    // 다시보기 host key는 랜덤 꼬리 없이 `${uid}_${time}`, inject가 REPLAY 속성을 단다.
    const replayHtml = (key: string, prevKey: string | null = null) => send({
        action: TBC_CHAT_PASSED_ACTION, key, time: 61_000, prevKey,
        html: `<div data-tbc-chat-key="${key}" data-tbc-chat-replay-chat="true"><span class="host">원본</span></div>`,
    });

    it('받아 둔 채팅은 원본이 그려질 때 판정해서 원본 복제본으로 넘긴다', () => {
        const { passed } = setup();
        sock({ kind: 'vod-chats', chats: [vodChat()] });
        expect(passed).not.toHaveBeenCalled();
        replayHtml('u1_1000', 'u0_900');
        expect(passed).toHaveBeenCalledTimes(1);
        const p = passed.mock.calls[0][0];
        expect(p).toMatchObject({ key: 'u1_1000', time: 61_000, prevKey: 'u0_900', text: '원문' });
        expect(p.clone.querySelector('.host').textContent).toBe('원본');
        expect(adapter.extract).not.toHaveBeenCalled();   // HTML 추출을 거치지 않는다
    });

    it('판정은 REST 데이터로 — 필터에 안 걸리면 원본이 와도 넘기지 않는다', () => {
        const { passed } = setup();
        sock({ kind: 'vod-chats', chats: [vodChat({ badges: [] })] });
        replayHtml('u1_1000');
        expect(passed).not.toHaveBeenCalled();
        expect(adapter.extract).not.toHaveBeenCalled();
    });

    it('받아 두지 못한 채팅은 기존 HTML 경로로', () => {
        setup(() => ({ pass: true }));
        replayHtml('nope_1');
        expect(adapter.extract).toHaveBeenCalledTimes(1);
    });

    it('가상 스크롤로 다시 그려져도 한 번만', () => {
        const { passed } = setup();
        sock({ kind: 'vod-chats', chats: [vodChat()] });
        replayHtml('u1_1000');
        replayHtml('u1_1000');
        expect(passed).toHaveBeenCalledTimes(1);
    });

    it('사용자 템플릿이 켜져 있으면 그 템플릿으로, 시각은 영상 안의 위치', () => {
        const passed = vi.fn();
        const { unmount } = start(
            c => ({ pass: c.badges.includes('b1') }), passed, vi.fn(),
            () => ({ custom: true, templates: { chat: '<b class="mine">{{time}} {{nickname}}</b>' } }),
        );
        unmounts.push(unmount);
        sock({ kind: 'vod-chats', chats: [vodChat()] });
        replayHtml('u1_1000');
        const clone = passed.mock.calls[0][0].clone;
        expect(clone.querySelector('.mine').textContent).toBe('01:01 시청자');
        expect(clone.getAttribute('data-tbc-chat-replay-chat')).toBe('true');
        expect(clone.getAttribute('data-tbc-chat-time')).toBe('61000');
    });

    it('차단한 사용자라도 치지직이 그린 채팅이면 접지 않게 적는다 (스트리머, 매니저)', () => {
        const { passed } = setup();
        sock({ kind: 'block-list', uids: ['u1'] });
        sock({ kind: 'vod-chats', chats: [vodChat(), vodChat({ id: 'u2_2000', uid: 'u2', time: 2000 })] });
        replayHtml('u1_1000');
        replayHtml('u2_2000');
        expect(passed.mock.calls[0][0].allowed).toBe(true);
        expect(passed.mock.calls[1][0].allowed).toBeUndefined();
    });

    it('다시보기 응답은 라이브 소켓 모드를 켜지 않는다 (라이브 HTML 채팅은 그대로 수집)', () => {
        setup(() => ({ pass: true }));
        sock({ kind: 'vod-chats', chats: [vodChat()] });
        send({ action: TBC_CHAT_PASSED_ACTION, key: 'u9_5_r', time: 5, prevKey: null, html: '<div>live</div>' });
        expect(adapter.extract).toHaveBeenCalledTimes(1);
    });

    it('소켓 모드를 끄면 다시보기 응답도 무시하고 HTML 경로', () => {
        localStorage.setItem('tbc:socket-render', '0');
        setup(() => ({ pass: true }));
        sock({ kind: 'vod-chats', chats: [vodChat()] });
        replayHtml('u1_1000');
        expect(adapter.extract).toHaveBeenCalledTimes(1);
    });
});

describe('수집기 — 차단한 사용자', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
    });
    afterEach(() => {
        unmounts.splice(0).forEach(u => u());
        vi.mocked(adapter.extract).mockClear();
        vi.useRealTimers();
        localStorage.clear();
    });

    const hostHtml = (key: string) => send({
        action: TBC_CHAT_PASSED_ACTION, key, time: 1000, prevKey: null,
        html: `<div data-tbc-chat-key="${key}"><span class="host">원본</span></div>`,
    });

    it('host가 안 그리면 직접 그리지 않는다 (예전엔 1.2초 뒤 모아보기에 나타났다)', () => {
        const { passed } = setup();
        sock({ kind: 'block-list', uids: ['u1'] });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(20_000);
        expect(passed).not.toHaveBeenCalled();
    });

    it('host가 그리면(매니저처럼 권한이 있어 차단 사용자도 보이는 경우) 원본으로 넣는다', () => {
        const { passed } = setup();
        sock({ kind: 'block-list', uids: ['u1'] });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(5_000);
        hostHtml('u1_1000_r');
        expect(passed).toHaveBeenCalledTimes(1);
        expect(passed.mock.calls[0][0].clone.querySelector('.host')).not.toBeNull();
        expect(passed.mock.calls[0][0].allowed).toBe(true);
    });

    it('차단하지 않은 사용자는 그대로 1.2초 뒤 직접 그린다', () => {
        const { passed } = setup();
        sock({ kind: 'block-list', uids: ['someone-else'] });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(1200);
        expect(passed).toHaveBeenCalledTimes(1);
    });

    it('차단 목록이 갱신되면 따른다 (해제)', () => {
        const { passed } = setup();
        sock({ kind: 'block-list', uids: ['u1'] });
        sock({ kind: 'block-list', uids: [] });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        vi.advanceTimersByTime(1200);
        expect(passed).toHaveBeenCalledTimes(1);
    });

    it('기다리는 중 블라인드돼도 차단 사용자는 직접 그리지 않는다', () => {
        const { passed } = setup();
        sock({ kind: 'block-list', uids: ['u1'] });
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'HIDDEN' } });
        vi.advanceTimersByTime(20_000);
        expect(passed).not.toHaveBeenCalled();
    });

    it('사용자 템플릿이 켜져 있어도 차단 사용자는 host가 그릴 때만 (템플릿으로)', () => {
        const passed = vi.fn();
        const { unmount } = start(
            c => ({ pass: c.badges.includes('b1') }), passed, vi.fn(),
            () => ({ custom: true, templates: { chat: '<b class="mine">{{nickname}}</b>' } }),
        );
        unmounts.push(unmount);
        sock({ kind: 'block-list', uids: ['u1'] });
        sock({ kind: 'chats', recent: false, chats: [chat(), chat({ id: 'u2_1000', uid: 'u2' })] });
        expect(passed).toHaveBeenCalledTimes(1);             // u2만 바로
        hostHtml('u1_1000_r');
        expect(passed).toHaveBeenCalledTimes(2);
        expect(passed.mock.calls[1][0].clone.querySelector('.mine').textContent).toBe('시청자');
    });

    it('차단 목록은 라이브 소켓 모드를 켜지 않는다', () => {
        setup(() => ({ pass: true }));
        sock({ kind: 'block-list', uids: [] });
        send({ action: TBC_CHAT_PASSED_ACTION, key: 'u9_5_r', time: 5, prevKey: null, html: '<div>live</div>' });
        expect(adapter.extract).toHaveBeenCalledTimes(1);
    });
});

describe('수집기: 다시 그리기', () => {
    beforeEach(() => { localStorage.setItem('tbc:socket-render', '1'); vi.useFakeTimers(); });
    afterEach(() => { unmounts.splice(0).forEach(u => u()); vi.useRealTimers(); localStorage.clear(); });

    it('넘긴 채팅을 지금 템플릿으로 그리고, 데이터가 없는 채팅은 null. 늦게 온 원본으로 바꾸지 않는다', () => {
        const mode = { custom: false, templates: {} as Record<string, string> };
        const updated = vi.fn();
        const { result, unmount } = start(() => ({ pass: true }), vi.fn(), updated, () => mode);
        unmounts.push(unmount);
        sock({ kind: 'chats', recent: false, chats: [chat()] });
        noOriginal();
        mode.custom = true;
        mode.templates = { chat: '<b>{{nickname}}</b>' };
        expect(result.current.draw('u1_1000')?.innerHTML).toBe('<b>시청자</b>');
        expect(result.current.draw('없는 채팅')).toBeNull();
        send({ action: TBC_CHAT_PASSED_ACTION, key: 'u1_1000_abc', time: 1000, prevKey: null, html: '<div>원본</div>' });
        expect(updated).not.toHaveBeenCalled();
    });
});

describe('수집기: 원본을 기다리는 사이 필터가 바뀌면 넣기 직전의 필터를 따른다', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
    });
    afterEach(() => {
        unmounts.splice(0).forEach(u => u());
        vi.useRealTimers();
        localStorage.clear();
    });
    type Verdict = { pass: boolean; tabIds?: string[]; markerColor?: string };
    const PASS: Verdict = { pass: true, tabIds: ['t1'], markerColor: '#111111' };
    function start() {
        let judge = (_: ChatInfo): Verdict => PASS;
        const r = setup(c => judge(c));
        return { ...r, change: (next: typeof judge) => { judge = next; } };
    }
    const host = (id: string) => send({
        action: TBC_CHAT_PASSED_ACTION, key: `${id}_x`, time: 1000, prevKey: null, html: '<div class="native">원본</div>',
    });

    it('더는 맞지 않으면 직접 그리지 않는다', () => {
        const { passed, change } = start();
        sock({ kind: 'chats', chats: [chat()], recent: false });
        change(() => ({ pass: false }));
        noOriginal();
        expect(passed).not.toHaveBeenCalled();
    });

    it('더는 맞지 않으면 원본이 와도 넣지 않는다', () => {
        const { passed, change } = start();
        sock({ kind: 'chats', chats: [chat()], recent: false });
        change(() => ({ pass: false }));
        host('u1_1000');
        noOriginal();
        expect(passed).not.toHaveBeenCalled();
    });

    it('받은 때는 맞지 않았어도 그사이 바꾼 필터에 맞으면 넣는다', () => {
        const { passed, change } = start();
        change(() => ({ pass: false }));
        sock({ kind: 'chats', chats: [chat()], recent: false });
        change(() => PASS);
        noOriginal();
        expect(passed.mock.calls.map(c => c[0].key)).toEqual(['u1_1000']);
    });

    it('걸린 탭이 바뀌었으면 새 탭에 넣는다', () => {
        const { passed, change } = start();
        sock({ kind: 'chats', chats: [chat()], recent: false });
        change(() => ({ ...PASS, tabIds: ['t2'] }));
        noOriginal();
        expect(passed.mock.calls.map(c => c[0].tabs)).toEqual([['t2']]);
    });

    it('기다리는 사이 가려진 채팅도 원문으로 다시 판정한다', () => {
        const { passed, change } = start();
        change(c => ({ pass: c.textContents.join('').includes('원문') }));
        sock({ kind: 'chats', chats: [chat(), chat({ id: 'u2_1000', uid: 'u2' })], recent: false });
        sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'HIDDEN' } });
        expect(passed.mock.calls.map(c => c[0].key)).toEqual(['u1_1000']);
        change(() => ({ pass: false }));
        sock({ kind: 'blind', event: { id: 'u2_1000', blindType: 'HIDDEN' } });
        noOriginal();
        expect(passed).toHaveBeenCalledTimes(1);
    });
});

describe('수집기: 클린봇이 가린 채팅은 어느 길로 와도 원문이 접힌 모양으로 들어간다', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => { unmounts.splice(0).forEach(f => f()); vi.useRealTimers(); });
    const row = (key: string, over = {}) => send({
        action: TBC_CHAT_PASSED_ACTION, key, time: 1000, prevKey: null, channel: 'a',
        html: `<div data-tbc-chat-key="${key}"><span class="host">클린봇 안내</span></div>`, ...over,
    });
    const folded = (m: ReturnType<typeof vi.fn>, i = 0) => m.mock.calls[i][0].clone.querySelector('details.tbc-chat-cleanbot > i')?.textContent;
    const blind = () => sock({ kind: 'blind', event: { id: 'u1_1000', blindType: 'CBOTBLIND' } } as never);

    it('원본 줄에는 안내 문구만 있으므로 기다리지 않고 직접 그린다', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat({ status: 'CBOTBLIND' })] });
        expect(folded(passed)).toBe('원문');
        row('u1_1000_rand');
        vi.advanceTimersByTime(20_000);
        expect(passed).toHaveBeenCalledTimes(1);
    });
    it('원본 줄이 먼저 와 있어도 같다', () => {
        const { passed } = setup();
        sock({ kind: 'connected' } as never);
        sock({ kind: 'chats', recent: false, chats: [] });
        row('u1_1000_rand');
        sock({ kind: 'chats', recent: false, chats: [chat({ status: 'CBOTBLIND' })] });
        expect(folded(passed)).toBe('원문');
    });
    it('가림 신호가 채팅보다 먼저 오든 뒤에 오든 결과가 같다', () => {
        const a = setup();
        blind();
        sock({ kind: 'chats', recent: false, chats: [chat({ status: 'CBOTBLIND' })] });
        expect(folded(a.passed)).toBe('원문');
        unmounts.splice(0).forEach(f => f());
        const b = setup();
        sock({ kind: 'chats', recent: false, chats: [chat({ status: 'CBOTBLIND' })] });
        blind();
        expect(b.passed).toHaveBeenCalledTimes(1);
        expect(folded(b.passed)).toBe('원문');
        for (const [u] of b.updated.mock.calls) expect(u.clone.querySelector('details.tbc-chat-cleanbot > i')?.textContent).toBe('원문');
    });
    it('차단한 사용자의 클린봇 채팅은 치지직이 그릴 때만 넣는다', () => {
        const { passed } = setup();
        sock({ kind: 'block-list', uids: ['u1'] });
        sock({ kind: 'chats', recent: false, chats: [chat({ status: 'CBOTBLIND' })] });
        expect(passed).not.toHaveBeenCalled();
        row('u1_1000_rand');
        expect(folded(passed)).toBe('원문');
        expect(passed.mock.calls[0][0].allowed).toBe(true);
    });
    it('운영자가 가린 채팅은 원문을 넣지 않는다', () => {
        const { passed } = setup();
        sock({ kind: 'chats', recent: false, chats: [chat({ status: 'HIDDEN' })] });
        vi.advanceTimersByTime(1200);
        expect(passed.mock.calls[0][0].clone.outerHTML).not.toContain('원문');
    });
    it('다시보기도 원문을 접어 넣는다', () => {
        const { passed } = setup();
        sock({ kind: 'vod-chats', chats: [chat({ status: 'CBOTBLIND' })] });
        send({ action: TBC_CHAT_PASSED_ACTION, key: 'u1_1000', time: 5, prevKey: null, channel: null, html: '<div data-tbc-chat-key="u1_1000" data-tbc-chat-replay-chat="true"><span>클린봇 안내</span></div>' });
        expect(folded(passed)).toBe('원문');
    });
    it('화면 경로: 줄과 함께 온 원문으로 판정하고 접어 넣는다', () => {
        const seen: string[][] = [];
        const { passed } = setup(c => { seen.push(c.textContents); return { pass: true }; });
        vi.mocked(adapter.extract).mockReturnValueOnce({ badges: [], textContents: ['클린봇 안내'], loginName: '가', nickName: '가' } as ChatInfo);
        row('u1_1000_rand', { html: '<div><span class="tbc-chat-text">클린봇 안내</span></div>', status: 'CBOTBLIND', original: { message: '나쁜 {:a:}말', emojis: { a: 'https://x/a.png' } } });
        expect(seen[0].join('')).toBe('나쁜 말');
        const d = passed.mock.calls[0][0].clone.querySelector('details.tbc-chat-cleanbot');
        expect(d.querySelector('i').innerHTML).toContain('<img class="tbc-chat-emoji"');
        expect(d.querySelector('i').textContent).toBe('나쁜 말');
        expect(passed.mock.calls[0][0].text).toBe('');
    });
    describe('화면 경로에서 이미 넘긴 채팅의 상태가 바뀔 때', () => {
        const first = (pass = true) => {
            const r = setup(() => ({ pass }));
            vi.mocked(adapter.extract).mockReturnValueOnce({ badges: [], textContents: ['원문'], loginName: '가', nickName: '가' } as ChatInfo);
            row('u1_1000_r1', { status: 'NORMAL', original: { message: '원문', emojis: {} } });
            return r;
        };
        const blinds = (u: ReturnType<typeof vi.fn>) => u.mock.calls.map(([x]) => [x.key, x.blind.blindType]);

        it('가려지면 한 번만 알리고, 풀려 새 key로 다시 그려지면 원문과 함께 되돌린다', () => {
            const { passed, updated } = first();
            row('u1_1000_r1', { status: 'HIDDEN' });
            row('u1_1000_r1', { status: 'HIDDEN' });
            expect(blinds(updated)).toEqual([['u1_1000', 'HIDDEN']]);
            row('u1_1000_r2', { status: 'NORMAL', original: { message: '원문', emojis: {} } });
            expect(blinds(updated)).toEqual([['u1_1000', 'HIDDEN'], ['u1_1000', 'CANCEL']]);
            expect(updated.mock.calls[1][0].blind.message).toEqual({ content: '원문', emojis: {} });
            expect(passed).toHaveBeenCalledTimes(1);
        });
        it('상태가 그대로거나 모르면 아무것도 하지 않는다', () => {
            const { updated } = first();
            row('u1_1000_r1', { status: 'NORMAL' });
            row('u1_1000_r1');
            expect(updated).not.toHaveBeenCalled();
        });
        it('소켓이 동작하는 동안에는 쓰지 않는다', () => {
            const { updated } = setup();
            sock({ kind: 'chats', recent: false, chats: [chat()] });
            row('u1_1000_r1', { status: 'NORMAL' });
            row('u1_1000_r1', { status: 'HIDDEN' });
            expect(updated).not.toHaveBeenCalled();
        });
    });
});

// 확장을 2.37.1에서 업데이트한 탭. 옛 소켓 탭이 기억한 채팅에는 채널이 없어 버린다. 수집기가 뜨기 직전에 소켓으로 온 채팅은
// 줄이 그 뒤에 그려지므로, 버린 채팅의 줄이 늦게 오면 그 줄로 수집한다.
describe('수집기: 채널을 몰라 버린 지난 채팅의 줄이 늦게 그려질 때', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
        vi.mocked(adapter.extract).mockReturnValue({ badges: ['b1'], textContents: ['글'], loginName: '가', nickName: '가' } as ChatInfo);
    });
    afterEach(() => {
        unmounts.splice(0).forEach(u => u());
        vi.mocked(adapter.extract).mockReset();
        vi.useRealTimers();
        localStorage.clear();
    });
    const replay = (c: ChzzkSocketChat) => send({ action: TBC_SOCKET_REPLAY_ACTION, kind: 'chats', recent: false, chats: [c] });
    const other = chat({ id: 'u9_1100', uid: 'u9', time: 1100, badges: [] });
    const row = (key: string) => send({ action: TBC_CHAT_PASSED_ACTION, key, time: 1000, prevKey: null, html: `<div data-tbc-chat-key="${key}">글</div>` });

    it('그사이 다른 소켓 채팅이 와도 그 줄로 한 번만 수집한다', () => {
        const { passed } = setup();
        replay(chat({ chatChannelId: 'R' }));
        sock({ kind: 'chats', recent: false, chats: [other] });
        row('u1_1000_r');
        row('u1_1000_r');
        vi.advanceTimersByTime(20_000);
        expect(passed.mock.calls.map(([c]) => c.key)).toEqual(['u1_1000_r']);
    });
    it('앞 방송의 채팅이면 줄이 와도 넣지 않는다', () => {
        const { passed } = setup();
        replay(chat({ chatChannelId: 'A' }));
        replay(chat({ id: 'u2_1050', uid: 'u2', time: 1050, chatChannelId: 'B' }));
        sock({ kind: 'chats', recent: false, chats: [other] });
        row('u1_1000_r');
        row('u2_1050_r');
        vi.advanceTimersByTime(20_000);
        expect(passed.mock.calls.map(([c]) => c.key)).toEqual(['u2_1050_r']);
    });
    it('방송을 옮기면 잊는다', () => {
        const passed = vi.fn();
        const { result, unmount } = start(c => ({ pass: c.badges.includes('b1') }), passed, vi.fn());
        unmounts.push(unmount);
        replay(chat({ chatChannelId: 'A' }));
        result.current.forget();
        sock({ kind: 'chats', recent: false, chats: [other] });
        row('u1_1000_r');
        vi.advanceTimersByTime(20_000);
        expect(passed).not.toHaveBeenCalled();
    });
});

describe('수집기: 걸린 채팅을 목록에 넣는 단계는 길마다 같다', () => {
    beforeEach(() => {
        localStorage.setItem('tbc:socket-render', '1');
        vi.useFakeTimers();
        vi.mocked(adapter.extract).mockReturnValue({ badges: ['b1'], textContents: ['글'], loginName: '가', nickName: '가' } as ChatInfo);
        document.body.innerHTML = '<div id="host"><div data-tbc-chat-key="u1_1000_r"></div></div>';
    });
    afterEach(() => {
        unmounts.splice(0).forEach(u => u());
        vi.mocked(adapter.extract).mockReset();
        vi.useRealTimers();
        localStorage.clear();
        document.body.innerHTML = '';
    });
    const marked = () => document.querySelector('#host > div')!.classList.contains(PROCESSED_CHAT_CLASS);
    const row = (over: object = {}) => send({ action: TBC_CHAT_PASSED_ACTION, key: 'u1_1000_r', time: 1000, prevKey: null, html: '<div data-tbc-chat-key="u1_1000_r">글</div>', ...over });
    const replayRow = () => row({ html: `<div data-tbc-chat-key="u1_1000_r" ${CHAT_ATTR.REPLAY_CHAT}="true">글</div>` });
    const socket = () => sock({ kind: 'chats', recent: false, chats: [chat()] });
    /** 원본을 기다리지 않고 바로 그린다 */
    const custom = () => ({ custom: true, templates: {} });
    /** 소켓이 동작하는 중으로 만든다 */
    const wake = () => sock({ kind: 'chats', recent: false, chats: [chat({ id: 'u9_900', uid: 'u9', time: 900, badges: [] })] });

    it.each([
        ['화면', () => row()],
        ['소켓이 먼저', () => { socket(); row(); }],
        ['줄이 먼저', () => { wake(); row(); socket(); }],
        ['다시보기', () => { sock({ kind: 'vod-chats', chats: [chat()] }); replayRow(); }],
    ])('%s: 한 번 넣고, 탭과 차단한 사용자 허용을 적고, 원본 줄에 표시한다', (_, arrive) => {
        const { passed } = setup(c => ({ pass: c.badges.includes('b1'), tabIds: ['t'], markerColor: '#f00' }));
        sock({ kind: 'block-list', uids: ['u1'] });
        arrive();
        vi.advanceTimersByTime(20_000);
        expect(passed.mock.calls.map(([c]) => [c.tabs, c.allowed])).toEqual([[['t'], true]]);
        expect(marked()).toBe(true);
    });
    it('사용자 템플릿이어도 줄이 먼저 온 채팅의 원본 줄에 표시한다', () => {
        unmounts.push(start(() => ({ pass: true, markerColor: '#f00' }), vi.fn(), vi.fn(), custom).unmount);
        wake(); row(); socket();
        expect(marked()).toBe(true);
    });
    it('원본이 오지 않아 직접 그린 채팅에는 허용을 적지 않는다. 나중에 차단하면 접힌다', () => {
        const { passed } = setup(() => ({ pass: true }));
        socket();
        vi.advanceTimersByTime(20_000);
        expect(passed).toHaveBeenCalledTimes(1);
        expect(passed.mock.calls[0][0].allowed).toBeUndefined();
    });
    it('걸린 채팅 뒤로 걸리지 않은 채팅이 5,000개 넘게 지나가도 다시 그릴 수 있다', () => {
        const { result, unmount } = start(c => ({ pass: c.badges.includes('b1') }), vi.fn(), vi.fn(), custom);
        unmounts.push(unmount);
        socket();
        sock({ kind: 'chats', recent: false, chats: Array.from({ length: 5100 }, (_, i) => chat({ id: `x${i}_${2000 + i}`, uid: `x${i}`, time: 2000 + i, badges: [] })) });
        expect(result.current.draw('u1_1000')).not.toBeNull();
    });
});
