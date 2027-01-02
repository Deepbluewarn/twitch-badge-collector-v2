import { describe, expect, it, vi } from 'vitest';
import { createChatChannel, isVideoId, sameChannel } from './chat-channel';

describe('원본 줄의 채널', () => {
    it('옮긴 뒤 그려진 앞 채널의 줄은 앞 채널, 본 적 없는 채널이 적힌 줄과 적히지 않은 줄은 지금 채널', () => {
        let now: string | null = 'Aaa';
        const channelOf = createChatChannel(() => now);
        channelOf();
        now = 'bbb';
        expect(channelOf('aaa')).toBe('aaa');
        expect(channelOf('bbb')).toBe('bbb');
        expect(channelOf('other')).toBe('bbb');
        expect(channelOf(null)).toBe('bbb');
    });
    it('떠난 지 오래된 채널이 적힌 줄은 지금 채널 (합동 방송의 두 채널을 오가도 채팅이 버려지지 않는다)', () => {
        vi.useFakeTimers();
        let now: string | null = 'aaa';
        const channelOf = createChatChannel(() => now);
        channelOf();
        vi.advanceTimersByTime(60_000);   // 오래 본 뒤 옮겨도 방금 떠난 것이다
        now = 'bbb';
        channelOf();
        vi.advanceTimersByTime(2_000);
        expect(channelOf('aaa')).toBe('aaa');
        vi.advanceTimersByTime(20_000);
        expect(channelOf('aaa')).toBe('bbb');
        vi.useRealTimers();
    });
    it('모르는 채널끼리는 같다고 보지 않는다', () => {
        expect(sameChannel(null, null)).toBe(false);
        expect(sameChannel('A', 'a')).toBe(true);
    });
});

it.each([
    ['chzzk', '0123456789abcdef0123456789abcdef', false], ['chzzk', '13213', true], ['chzzk', null, false],
    ['twitch', 'hong', false], ['twitch', '12345', false], ['twitch', 'videos/12345', true], ['twitch', undefined, false],
] as const)('%s %s는 영상 번호인가: %s', (type, id, video) => expect(isVideoId(type, id)).toBe(video));
