import { describe, it, expect, vi } from 'vitest';
import { createChzzkArchiveFeed, lastChannelOnly } from './chzzk-archive-feed';
import type { CompositeFilterElement } from '@/interfaces/filter';
import type { ChzzkSocketChat } from '@/platform/chzzk-socket';

const keyword = (value: string, color?: string) => ({
    filterType: 'include', id: `f-${value}`, platform: 'chzzk', ...(color ? { markerColor: color } : {}),
    filters: [{ category: 'keyword', id: `f-${value}-1`, type: 'include', value }],
}) as unknown as CompositeFilterElement;

let n = 0;
function chat(time: number, over: Partial<ChzzkSocketChat> = {}): ChzzkSocketChat {
    n++;
    return {
        id: `u${n}_${time}`, uid: `u${n}`, time, type: 1, status: 'NORMAL',
        nickname: '시청자', anonymous: false, message: 'ㅋㅋ', emojis: {},
        badges: ['b1'], verified: false, userRoleCode: 'common_user', extras: {},
        ...over,
    };
}

function setup(filters = [keyword('ㅋ')]) {
    const recorder = { record: vi.fn(), hide: vi.fn(), gap: vi.fn() };
    const feed = createChzzkArchiveFeed(recorder, () => filters, () => 'ch1');
    const connected = (cid = 'CID') => feed.handle({ action: 'tbc-socket-chat', kind: 'connected', cid });
    const chats = (list: ChzzkSocketChat[], recent = false) => feed.handle({ action: 'tbc-socket-chat', kind: 'chats', recent, chats: list });
    return { recorder, feed, connected, chats };
}

describe('createChzzkArchiveFeed', () => {
    it('필터에 걸린 소켓 채팅만 기록한다', () => {
        const { recorder, chats } = setup();
        chats([chat(1), chat(2, { message: '안녕' })]);
        expect(recorder.record).toHaveBeenCalledTimes(1);
        expect(recorder.record.mock.calls[0][0]).toMatchObject({ time: 1, nickname: '시청자', text: 'ㅋㅋ', badges: ['b1'], kind: 'chat' });
    });

    it('이모티콘은 토큰째, 쓰인 이모티콘 주소와 함께 기록한다', () => {
        const { recorder, chats } = setup();
        chats([chat(1, { message: 'ㅋ{:d_1:}', emojis: { d_1: 'https://e/1.png', d_2: 'https://e/2.png' } })]);
        expect(recorder.record.mock.calls[0][0]).toMatchObject({ text: 'ㅋ{:d_1:}', emojis: { d_1: 'https://e/1.png' } });
        expect(recorder.record.mock.calls[0][0].emojis).not.toHaveProperty('d_2');
    });

    it('차단한 사용자의 채팅은 기록하지 않는다', () => {
        const { recorder, feed, chats } = setup();
        feed.handle({ action: 'tbc-socket-chat', kind: 'block-list', uids: ['bad'] });
        chats([chat(1, { uid: 'bad', id: 'bad_1' }), chat(2)]);
        expect(recorder.record).toHaveBeenCalledTimes(1);
        expect(recorder.record.mock.calls[0][0].time).toBe(2);
    });

    it('수집 창 탭마다 따로 판정한다 — 한 탭의 제외가 다른 탭 채팅을 막지 않는다', () => {
        const recorder = { record: vi.fn(), hide: vi.fn(), gap: vi.fn() };
        const filters = [
            { ...keyword('광고'), filterType: 'exclude' },
            { ...keyword('ㅋ'), tabId: 'laugh' },
        ] as CompositeFilterElement[];
        const tabs = [{ id: 'default', name: '' }, { id: 'laugh', name: '웃음', color: '#0f0' }];
        const feed = createChzzkArchiveFeed(recorder, () => filters, () => 'ch1', undefined, () => tabs);
        feed.handle({ action: 'tbc-socket-chat', kind: 'chats', recent: false, chats: [chat(1, { message: 'ㅋ 광고' })] });
        expect(recorder.record).toHaveBeenCalledTimes(1);
        expect(recorder.record.mock.calls[0][0].marker).toBe('#0f0');
    });

    it('같은 채팅은 한 번만 — 최근 채팅·다시 받은 메시지와 겹쳐도', () => {
        const { recorder, chats } = setup();
        const c = chat(1);
        chats([c], true);
        chats([c]);
        expect(recorder.record).toHaveBeenCalledTimes(1);
    });

    it('가려진 채팅은 본문 없이, 후원은 금액과 함께', () => {
        const { recorder, chats } = setup();
        chats([chat(1, { status: 'BLIND' }), chat(2, { type: 10, extras: { payAmount: 1000 } })]);
        const [a, b] = recorder.record.mock.calls.map(x => x[0]);
        expect(a).toMatchObject({ text: '', hidden: true });
        expect(b).toMatchObject({ kind: 'donation', amount: 1000 });
    });

    it('필터 그룹 색을 표시 색으로, 없으면 기본 색', () => {
        const { recorder, chats } = setup([keyword('ㅋ', '#ff0000')]);
        chats([chat(1)]);
        expect(recorder.record.mock.calls[0][0].marker).toBe('#ff0000');
        const plain = setup();
        plain.chats([chat(1)]);
        expect(plain.recorder.record.mock.calls[0][0].marker).toBe('#FFC107');
    });

    it('나중에 블라인드되면 가리고, 해제는 무시한다', () => {
        const { recorder, feed } = setup();
        feed.handle({ action: 'tbc-socket-chat', kind: 'blind', event: { id: 'u1_1', blindType: 'BLIND' } });
        feed.handle({ action: 'tbc-socket-chat', kind: 'blind', event: { id: 'u1_1', blindType: 'CANCEL' } });
        expect(recorder.hide.mock.calls).toEqual([['u1_1', undefined]]);
    });

    describe('끊김 구간', () => {
        it('다시 붙은 뒤 최근 채팅이 끊기기 전 마지막 채팅까지 닿으면 남기지 않는다', () => {
            const { recorder, connected, chats } = setup();
            connected();
            chats([chat(100), chat(200)]);
            connected();
            chats([chat(150), chat(200), chat(300)], true);
            expect(recorder.gap).not.toHaveBeenCalled();
        });

        it('못 닿으면 마지막 채팅부터 다시 받은 첫 채팅까지를 남긴다', () => {
            const { recorder, connected, chats } = setup();
            connected();
            chats([chat(100), chat(200)]);
            connected();
            chats([chat(500), chat(600)], true);
            expect(recorder.gap).toHaveBeenCalledWith(200, 500, undefined);
        });

        it('필터에 안 걸린 채팅 시각도 센다 — 조용한 구간을 끊김으로 착각하지 않게', () => {
            const { recorder, connected, chats } = setup();
            connected();
            chats([chat(100), chat(400, { message: '안녕' })]);
            connected();
            chats([chat(300, { message: '안녕' })], true);
            expect(recorder.gap).not.toHaveBeenCalled();
        });

        it('최근 채팅보다 라이브 채팅이 먼저 와도, 최근 채팅이 메우면 남기지 않는다', () => {
            const { recorder, connected, chats } = setup();
            connected();
            chats([chat(200)]);
            connected();
            chats([chat(500)]);
            chats([chat(150), chat(300), chat(400)], true);
            expect(recorder.gap).not.toHaveBeenCalled();
        });

        it('최근 채팅이 끝내 안 오면 먼저 온 라이브 채팅까지를 남긴다', () => {
            const { recorder, connected, chats } = setup();
            connected();
            chats([chat(200)]);
            connected();
            chats([chat(500)]);
            chats([chat(5000)]);
            expect(recorder.gap).not.toHaveBeenCalled();
            chats([chat(10_600)]);
            chats([chat(30_000)]);
            expect(recorder.gap.mock.calls).toEqual([[200, 500, undefined]]);
        });

        it('최근 채팅을 받기 전에 또 끊기면 앞의 끊김도 남긴다', () => {
            const { recorder, connected, chats } = setup();
            connected();
            chats([chat(200)]);
            connected();
            chats([chat(500)]);
            connected();
            chats([chat(900)], true);
            expect(recorder.gap.mock.calls).toEqual([[200, 500, undefined], [500, 900, undefined]]);
        });

        it('처음 붙을 때와 다른 채널로 옮겨 붙을 때는 끊김이 아니다', () => {
            const { recorder, connected, chats } = setup();
            connected('A');
            chats([chat(100)]);
            connected('B');
            chats([chat(500)], true);
            expect(recorder.gap).not.toHaveBeenCalled();
        });
    });
});

describe('createChzzkArchiveFeed — 채널', () => {
    const live = (channelId: string | undefined, c: ChzzkSocketChat) => ({ action: 'tbc-socket-chat' as const, kind: 'chats' as const, recent: false, channelId, chats: [c] });

    it('소켓이 붙은 채널로 필터를 보고 그 채널에 기록한다', () => {
        const recorder = { record: vi.fn(), hide: vi.fn(), gap: vi.fn() }, mine = { record: vi.fn(), hide: vi.fn() };
        const filters = [{ ...keyword('ㅋ'), filterChannelId: 'A' }] as CompositeFilterElement[];
        const feed = createChzzkArchiveFeed(recorder, () => filters, () => 'B', mine);
        const a = chat(1, { uid: 'me' });
        feed.handle(live('A', a)); // 채널을 옮긴 뒤 늦게 왔거나, 업데이트로 다시 받은 앞 채널 채팅
        feed.handle(live('B', chat(2)));
        feed.handle({ action: 'tbc-socket-chat', kind: 'user-status', uid: 'me' });
        expect(recorder.record.mock.calls.map(c => [c[0].time, c[1]])).toEqual([[1, 'A']]);
        expect(mine.record.mock.calls.map(c => [c[0].time, c[1]])).toEqual([[1, 'A']]);
    });

    it('채널을 모르는 옛 소켓 탭의 기록은 마지막 채널 것만 쓴다', () => {
        const connected = (cid: string) => ({ action: 'tbc-socket-chat' as const, kind: 'connected' as const, cid });
        const a = live(undefined, chat(1, { chatChannelId: 'A' })), b = live(undefined, chat(2, { chatChannelId: 'B' }));
        const blocks = { action: 'tbc-socket-chat' as const, kind: 'block-list' as const, uids: [] };
        expect(lastChannelOnly([blocks, connected('A'), a, connected('B'), b])).toEqual([blocks, connected('B'), b]);
        // 한도를 넘어 앞의 연결 신호가 지워진 경우
        expect(lastChannelOnly([a, connected('B'), b])).toEqual([connected('B'), b]);
        // 채널을 적는 새 소켓 탭의 기록은 그대로 둔다
        const tagged = live('A', chat(3, { chatChannelId: 'A' }));
        expect(lastChannelOnly([tagged, b])).toEqual([tagged, b]);
    });
});

describe('createChzzkArchiveFeed — 내 채팅', () => {
    function setupMine(filters = [keyword('ㅋ')]) {
        const recorder = { record: vi.fn(), hide: vi.fn(), gap: vi.fn() };
        const mine = { record: vi.fn(), hide: vi.fn() };
        const feed = createChzzkArchiveFeed(recorder, () => filters, () => 'ch1', mine);
        const chats = (list: ChzzkSocketChat[]) => feed.handle({ action: 'tbc-socket-chat', kind: 'chats', recent: false, chats: list });
        const status = (uid: string | null) => feed.handle({ action: 'tbc-socket-chat', kind: 'user-status', uid });
        return { recorder, mine, feed, chats, status };
    }

    it('내 채팅은 필터에 걸리지 않아도 기록하고, 남의 채팅은 기록하지 않는다', () => {
        const { recorder, mine, chats, status } = setupMine();
        status('me');
        chats([chat(1, { uid: 'me', message: '안녕' }), chat(2, { message: '안녕' })]);
        expect(recorder.record).not.toHaveBeenCalled();
        expect(mine.record).toHaveBeenCalledTimes(1);
        expect(mine.record.mock.calls[0][0]).toMatchObject({ time: 1, text: '안녕', kind: 'chat' });
        expect(mine.record.mock.calls[0][0].marker).toBeUndefined();
    });

    it('필터에도 걸리면 보관함과 내 채팅 둘 다 기록한다', () => {
        const { recorder, mine, chats, status } = setupMine();
        status('me');
        chats([chat(1, { uid: 'me' })]);
        expect(recorder.record).toHaveBeenCalledTimes(1);
        expect(mine.record).toHaveBeenCalledTimes(1);
    });

    it('로그인 상태가 오기 전 채팅은 들고 있다가 상태가 오면 기록한다', () => {
        const { mine, chats, status } = setupMine();
        chats([chat(1, { uid: 'me' }), chat(2)]);
        expect(mine.record).not.toHaveBeenCalled();
        status('me');
        expect(mine.record).toHaveBeenCalledTimes(1);
        expect(mine.record.mock.calls[0][0]).toMatchObject({ time: 1 });
    });

    it('로그인하지 않았으면 아무것도 기록하지 않는다', () => {
        const { mine, chats, status } = setupMine();
        status(null);
        chats([chat(1, { uid: 'me' })]);
        expect(mine.record).not.toHaveBeenCalled();
    });

    it('로그인 상태를 기다리는 사이 가려진 내 채팅은 글 없이 기록한다', () => {
        const { mine, feed, chats, status } = setupMine();
        const id = 'me_1';
        chats([chat(1, { uid: 'me', id })]);
        feed.handle({ action: 'tbc-socket-chat', kind: 'blind', event: { id, blindType: 'BLIND' } });
        status('me');
        expect(mine.record.mock.calls[0][0]).toMatchObject({ key: id, text: '', hidden: true });
    });

    it('다른 사람의 채팅이 가려져도 내 채팅 저장소는 찾지 않는다', () => {
        const { mine, feed, status } = setupMine();
        status('me');
        feed.handle({ action: 'tbc-socket-chat', kind: 'blind', event: { id: 'you_1', blindType: 'BLIND' } });
        expect(mine.hide).not.toHaveBeenCalled();
    });

    it('블라인드되면 내 채팅에서도 가린다', () => {
        const { mine, feed, status } = setupMine();
        status('me');
        feed.handle({ action: 'tbc-socket-chat', kind: 'blind', event: { id: 'me_1', blindType: 'BLIND' } });
        expect(mine.hide).toHaveBeenCalledWith('me_1', undefined);
    });
});
