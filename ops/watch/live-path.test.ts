import { describe, expect, it } from 'vitest';
import { isSocketKey, judgeLive } from './live-path.ts';

const seen = (over: object) => ({ sockets: [{ url: 'wss://kr-ss1.chat.naver.com/chat', chats: 80 }], domChats: 40, pane: 38, paneWithName: 38, paneWithBadge: 20, paneSocketKeys: 0, ...over });

describe('judgeLive', () => {
    it('소켓을 끈 채 HTML 경로로 수집되면 정상', () => {
        expect(judgeLive(seen({}), true).verdict).toBe('ok');
    });
    it('소켓이 꺼지지 않았으면 통과가 아니라 확인 못 함', () => {
        expect(judgeLive(seen({ paneSocketKeys: 38 }), true)).toEqual({ verdict: 'unknown', note: expect.stringContaining('소켓이 꺼지지 않음') });
    });
    it('한두 줄만 수집되면 정상이 아니다', () => {
        expect(judgeLive(seen({ pane: 1 }), true).verdict).toBe('low');
    });
    it('창이 비면 깨짐, 방송에 채팅이 없으면 확인 못 함', () => {
        expect(judgeLive(seen({ pane: 0 }), true).verdict).toBe('broken');
        expect(judgeLive(seen({ pane: 0, domChats: 0, sockets: [] }), true).verdict).toBe('unknown');
    });
    it('트위치, 다시보기는 4분의 1에 못 미칠 때만 놓친 것으로 본다', () => {
        expect(judgeLive(seen({ domChats: 19, pane: 9, paneWithName: 9, paneSocketKeys: 9 }), false).verdict).toBe('ok');
        expect(judgeLive(seen({ pane: 1, paneWithName: 1 }), false).verdict).toBe('low');
    });
    it('닉네임이나 배지가 통째로 빠지면 정상이 아니다', () => {
        expect(judgeLive(seen({ paneWithName: 3 }), false).verdict).toBe('no-name');
        expect(judgeLive(seen({ paneWithBadge: 0 }), false).verdict).toBe('no-badge');
        expect(judgeLive(seen({ domChats: 19, pane: 9, paneWithName: 9, paneWithBadge: 0 }), false).verdict).toBe('ok');
    });
    it('키 형식으로 경로를 가린다', () => {
        expect(isSocketKey('abc_1798429822936')).toBe(true);
        expect(isSocketKey('abc_1798429822936_x1')).toBe(false);
    });
    it('화면 줄이 수집 창 상한보다 훨씬 많아도 상한까지 찼으면 정상', () => {
        expect(judgeLive(seen({ domChats: 300, pane: 100, paneWithName: 100 }), true).verdict).toBe('ok');
    });
});
