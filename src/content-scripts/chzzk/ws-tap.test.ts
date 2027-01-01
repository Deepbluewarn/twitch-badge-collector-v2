import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createReplayLog, installChzzkSocketTap } from './ws-tap';
import { installChzzkRestTap } from './rest-tap';
import { TBC_SOCKET_CHAT_ACTION, type TbcSocketChatMessage } from '@/interfaces/chat-attributes';

/** 최소한의 WebSocket 대역 — host 코드처럼 addEventListener로 듣는다. */
class FakeWebSocket extends EventTarget {
    static OPEN = 1;
    constructor(public url: string) { super(); }
    receive(data: unknown) {
        this.dispatchEvent(new MessageEvent('message', { data: typeof data === 'string' ? data : JSON.stringify(data) }));
    }
}

function setup() {
    const target = { WebSocket: FakeWebSocket as unknown as typeof WebSocket };
    const post = vi.fn();
    installChzzkSocketTap(target, post);
    const make = (url: string) => new target.WebSocket(url) as unknown as FakeWebSocket;
    return { target, post, make };
}

const chatPacket = {
    cmd: 93101,
    bdy: [{ uid: 'u1', msgTime: 1, msg: 'hi', msgTypeCode: 1, profile: '{"nickname":"n"}', extras: '{}' }],
};

describe('installChzzkSocketTap', () => {
    beforeEach(() => { vi.stubGlobal('location', { pathname: '/' }); });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('채팅 소켓 패킷을 정규화해서 post한다', () => {
        const { post, make } = setup();
        make('wss://kr-ss3.chat.naver.com/chat').receive(chatPacket);
        expect(post).toHaveBeenCalledWith({
            action: TBC_SOCKET_CHAT_ACTION,
            kind: 'chats',
            recent: false,
            arrival: expect.any(Number),
            chats: [expect.objectContaining({ id: 'u1_1', nickname: 'n', message: 'hi' })],
        });
    });

    it('CONNECTED는 connected 신호로', () => {
        const { post, make } = setup();
        make('wss://kr-ss1.chat.naver.com/chat').receive({ cmd: 10100, cid: 'CID', bdy: {} });
        expect(post).toHaveBeenCalledWith({ action: TBC_SOCKET_CHAT_ACTION, kind: 'connected', cid: 'CID' });
    });

    it('소켓이 붙을 때 보던 채널을 함께 넘긴다. 채널을 옮긴 뒤 늦게 온 채팅도 앞 채널 것이다', () => {
        const { post, make } = setup();
        const [A, B] = ['a'.repeat(32), 'b'.repeat(32)];
        const url = 'wss://kr-ss1.chat.naver.com/chat';
        const path = vi.fn(() => `/live/${A}`);
        vi.stubGlobal('location', { get pathname() { return path(); } });
        const a = make(url);
        a.receive({ cmd: 10100, cid: 'CA', bdy: {} });
        path.mockReturnValue(`/live/${B}`);
        const b = make(url);
        a.receive(chatPacket);
        b.receive({ cmd: 10100, cid: 'CB', bdy: {} });
        b.receive(chatPacket);
        a.receive(chatPacket);
        expect(post.mock.calls.map(([m]) => [m.kind, m.channelId])).toEqual([['connected', A], ['chats', A], ['connected', B], ['chats', B], ['chats', A]]);
    });

    it('소켓을 연 뒤 연결되기 전에 주소가 바뀌어도 소켓을 연 때의 채널을 적는다', () => {
        const A = 'a'.repeat(32), B = 'b'.repeat(32);
        vi.stubGlobal('location', { pathname: `/live/${A}` });
        const { post, make } = setup();
        const a = make('wss://kr-ss1.chat.naver.com/chat');
        vi.stubGlobal('location', { pathname: `/live/${B}` });
        a.receive({ cmd: 10100, cid: 'MOVED', bdy: {} });
        a.receive(chatPacket);
        expect(post.mock.calls.map(([m]) => [m.kind, m.channelId])).toEqual([['connected', A], ['chats', A]]);
    });
    it('방송 상태 응답에서 채팅방의 채널을 알면 주소보다 그것을 적는다', async () => {
        const A = 'a'.repeat(32), B = 'b'.repeat(32);
        const rest = { fetch: (async () => new Response(JSON.stringify({ code: 200, content: { status: 'OPEN', chatChannelId: 'ROOM_A' } }))) as unknown as typeof fetch };
        const passed = vi.fn();
        installChzzkRestTap(rest, passed);
        await rest.fetch(`https://api.chzzk.naver.com/polling/v3.1/channels/${A}/live-status?includePlayerRecommendContent=false`);
        await new Promise(r => setTimeout(r));
        expect(passed).not.toHaveBeenCalled();
        vi.stubGlobal('location', { pathname: `/live/${B}` });
        const { post, make } = setup();
        const a = make('wss://kr-ss1.chat.naver.com/chat');
        a.receive({ cmd: 10100, cid: 'ROOM_A', bdy: {} });
        a.receive(chatPacket);
        expect(post.mock.calls.map(([m]) => m.channelId)).toEqual([A, A]);
    });

    it('94008은 blind 이벤트로', () => {
        const { post, make } = setup();
        make('wss://kr-ss1.chat.naver.com/chat').receive({
            cmd: 94008, bdy: { userId: 'u1', messageTime: 7, blindType: 'HIDDEN', message: null },
        });
        expect(post).toHaveBeenCalledWith({
            action: TBC_SOCKET_CHAT_ACTION, kind: 'blind', event: { id: 'u1_7', blindType: 'HIDDEN' },
        });
    });

    it('실시간 채팅에 온 순서를 적는다. 최근 채팅 묶음에는 적지 않는다', () => {
        const { post, make } = setup();
        const url = 'wss://kr-ss1.chat.naver.com/chat', [one] = chatPacket.bdy;
        const a = make(url);
        a.receive({ ...chatPacket, bdy: [one, { ...one, uid: 'u2' }] });
        a.receive({ cmd: 15101, bdy: { messageList: [{ userId: 'u', messageTime: 5, content: 'c' }] } });
        // 방송을 옮겨 소켓이 바뀌어도 이어서 센다
        make(url).receive(chatPacket);
        const [first, recent, next] = post.mock.calls.map(([m]) => m.arrival);
        expect(recent).toBeUndefined();
        expect(next).toBe(first + 2);
    });

    it('15101은 recent로 표시', () => {
        const { post, make } = setup();
        make('wss://kr-ss1.chat.naver.com/chat').receive({
            cmd: 15101, bdy: { messageList: [{ userId: 'u', messageTime: 5, content: 'c' }] },
        });
        expect(post.mock.calls[0][0]).toMatchObject({ kind: 'chats', recent: true });
    });

    it('채팅 소켓이 아니면 listener를 붙이지 않는다', () => {
        const { post, make } = setup();
        make('wss://example.com/chat').receive(chatPacket);
        make('wss://kr-ss1.chat.naver.com/other').receive(chatPacket);
        expect(post).not.toHaveBeenCalled();
    });

    it('ping/깨진 데이터/바이너리는 조용히 무시', () => {
        const { post, make } = setup();
        const ws = make('wss://kr-ss1.chat.naver.com/chat');
        ws.receive({ cmd: 0 });
        ws.receive('{not json');
        ws.dispatchEvent(new MessageEvent('message', { data: new ArrayBuffer(4) }));
        expect(post).not.toHaveBeenCalled();
    });

    it('post가 throw해도 host listener는 계속 받는다', () => {
        const target = { WebSocket: FakeWebSocket as unknown as typeof WebSocket };
        installChzzkSocketTap(target, () => { throw new Error('boom'); });
        const ws = new target.WebSocket('wss://kr-ss1.chat.naver.com/chat') as unknown as FakeWebSocket;
        const host = vi.fn();
        ws.addEventListener('message', host);
        ws.receive(chatPacket);
        expect(host).toHaveBeenCalledTimes(1);
    });

    it('instanceof / static 상수 / 상속이 그대로 동작', () => {
        const { target, make } = setup();
        expect(make('wss://kr-ss1.chat.naver.com/chat')).toBeInstanceOf(target.WebSocket);
        expect(target.WebSocket.OPEN).toBe(1);
        class Sub extends (target.WebSocket as unknown as typeof FakeWebSocket) {}
        expect(new Sub('wss://x')).toBeInstanceOf(Sub);
    });

    it('두 번 설치해도 한 번만 감싼다', () => {
        const target = { WebSocket: FakeWebSocket as unknown as typeof WebSocket };
        const post = vi.fn();
        expect(installChzzkSocketTap(target, post)).toBe(true);
        expect(installChzzkSocketTap(target, post)).toBe(false);
        (new target.WebSocket('wss://kr-ss1.chat.naver.com/chat') as unknown as FakeWebSocket).receive(chatPacket);
        expect(post).toHaveBeenCalledTimes(1);
    });
});

describe('createReplayLog', () => {
    const chats = (k: number) => ({ action: TBC_SOCKET_CHAT_ACTION, kind: 'chats', recent: false,
        chats: Array.from({ length: k }, (_, i) => ({ id: `u_${i}` })) }) as unknown as TbcSocketChatMessage;
    const connected = { action: TBC_SOCKET_CHAT_ACTION, kind: 'connected', cid: 'C' } as TbcSocketChatMessage;

    it('넘긴 순서대로 돌려준다', () => {
        const log = createReplayLog(10);
        log.remember(connected);
        log.remember(chats(2));
        expect(log.messages().map(m => m.kind)).toEqual(['connected', 'chats']);
    });

    it('채팅이 한도를 넘으면 오래된 메시지부터 버린다', () => {
        const log = createReplayLog(5);
        log.remember(connected);
        log.remember(chats(3));
        log.remember(chats(3));
        expect(log.messages().map(m => m.kind)).toEqual(['chats']);
    });
});
