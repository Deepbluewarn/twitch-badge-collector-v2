import { describe, expect, it } from 'vitest';
import { createChatChannel, sameChannel } from './chat-channel';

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
    it('모르는 채널끼리는 같다고 보지 않는다', () => {
        expect(sameChannel(null, null)).toBe(false);
        expect(sameChannel('A', 'a')).toBe(true);
    });
});
