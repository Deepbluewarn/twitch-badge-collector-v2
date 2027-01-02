// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { startChzzkArchiveFeed } from './chzzk-archive-feed';
import type { ArchiveRecorder } from './archive-recorder';
import type { ChzzkSocketChat } from '@/platform/chzzk-socket';
import { TBC_SOCKET_CHAT_ACTION, TBC_SOCKET_REPLAY_ACTION, TBC_SOCKET_REPLAY_REQUEST } from '@/interfaces/chat-attributes';

vi.stubGlobal('browser', fakeBrowser);

// 확장을 2.37.1에서 업데이트한 탭. 페이지 쪽의 옛 소켓 탭은 새로고침 전까지 남고, 기억한 채팅에 채널을 적지 않는다.

const chat = (time: number, room: string): ChzzkSocketChat => ({
    id: `me_${time}`, uid: 'me', time, type: 1, status: 'NORMAL', nickname: '가', anonymous: false, message: 'ㅋㅋ',
    emojis: {}, badges: [], verified: false, userRoleCode: 'common_user', extras: {}, chatChannelId: room,
});
const connected = (cid: string) => ({ action: TBC_SOCKET_CHAT_ACTION, kind: 'connected', cid });
const chats = (time: number, room: string) => ({ action: TBC_SOCKET_CHAT_ACTION, kind: 'chats', recent: false, chats: [chat(time, room)] });
const send = (data: object) => window.dispatchEvent(new MessageEvent('message', { data, source: window }));
const tick = () => vi.advanceTimersByTimeAsync(50);

const recorderOf = () => ({ record: vi.fn(), hide: vi.fn(), gap: vi.fn(), flush: vi.fn(async () => {}), stop: vi.fn() });
const timesOf = (r: ReturnType<typeof recorderOf>) => r.record.mock.calls.map(([e]) => e.time);

let log: object[];
let recorder: ReturnType<typeof recorderOf>, mine: ReturnType<typeof recorderOf>;
let stop: () => void;
/** 옛 소켓 탭. 요청을 받은 자리에서 기억한 것을 모두 보낸다 */
const oldTap = (e: MessageEvent) => {
    if (e.data?.action === TBC_SOCKET_REPLAY_REQUEST) for (const m of log) window.postMessage({ ...m, action: TBC_SOCKET_REPLAY_ACTION }, '*');
};
const start = () => { stop = startChzzkArchiveFeed(recorder as ArchiveRecorder, () => 'b', mine as ArchiveRecorder); };

beforeEach(async () => {
    vi.useFakeTimers();
    fakeBrowser.reset();
    await fakeBrowser.storage.local.set({ filter: [{ id: 'f', platform: 'chzzk', filterType: 'include', filters: [{ id: '1', category: 'keyword', type: 'include', value: 'ㅋ' }] }] });
    // happy-dom의 postMessage는 source가 window와 다르다. 실제 브라우저처럼 보낸 순서대로, 나중에 보낸다
    vi.spyOn(window, 'postMessage').mockImplementation(((data: object) => { setTimeout(() => send(data)); }) as typeof window.postMessage);
    window.addEventListener('message', oldTap);
    recorder = recorderOf();
    mine = recorderOf();
    // 방송 A(채팅방 RA)를 보다가 B(RB)로 옮긴 탭
    log = [connected('RA'), chats(1, 'RA'), connected('RB'), chats(2, 'RB')];
});
afterEach(() => {
    stop();
    window.removeEventListener('message', oldTap);
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('채널을 적지 않는 옛 소켓 탭이 남은 페이지의 보관함', () => {
    it('지난 채팅을 몇 번 받아도 앞 방송의 것은 넣지 않고 지금 방송의 것은 빠뜨리지 않는다', async () => {
        start();
        await tick();
        // 수집기도 뜰 때 지난 채팅을 요청한다. 그 답도 여기로 온다
        log.push(chats(3, 'RB'));
        window.postMessage({ action: TBC_SOCKET_REPLAY_REQUEST }, '*');
        await tick();
        send({ action: TBC_SOCKET_CHAT_ACTION, kind: 'user-status', uid: 'me' });
        await tick();
        expect(timesOf(recorder)).toEqual([2, 3]);
        expect(timesOf(mine)).toEqual([2, 3]);
        expect(recorder.gap).not.toHaveBeenCalled();
    });

    it('필터를 먼저 읽고 답이 나중에 와도 같다', async () => {
        vi.mocked(window.postMessage).mockImplementation(((data: object) => { setTimeout(() => send(data), 10); }) as typeof window.postMessage);
        start();
        await tick();
        expect(timesOf(recorder)).toEqual([2]);
    });

    it('답을 받는 사이에 온 실시간 채팅도 온 순서대로 넣는다', async () => {
        start();
        await tick();
        window.postMessage({ action: TBC_SOCKET_REPLAY_REQUEST }, '*');
        window.postMessage(chats(3, 'RB'), '*');
        window.postMessage(chats(4, 'RB'), '*');
        await tick();
        expect(timesOf(recorder)).toEqual([2, 3, 4]);
    });

    it('답하는 탭이 없어도(꺼진 채널) 실시간 채팅은 계속 넣는다', async () => {
        log = [];
        start();
        await tick();
        send(chats(5, 'RB'));
        expect(timesOf(recorder)).toEqual([5]);
    });
});
