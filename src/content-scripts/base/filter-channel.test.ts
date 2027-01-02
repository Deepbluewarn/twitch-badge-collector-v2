// @vitest-environment happy-dom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { filterChannelOf, onFilterChannel, watchVodChannel } from './filter-channel';
import { TBC_SOCKET_CHAT_ACTION } from '@/interfaces/chat-attributes';
import type { PlatformAdapter } from '@/platform';

const page = (mode: string, id: string | null) => ({ type: 'chzzk', getPageMode: () => mode, getCurrentChannelId: () => id }) as unknown as PlatformAdapter;
const info = (videoNo: string, channelId: string) =>
    window.dispatchEvent(new MessageEvent('message', { data: { action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-info', videoNo, channelId }, source: window }));

describe('채널을 지정한 필터와 비교할 채널', () => {
    let stop: () => void;
    beforeAll(() => { stop = watchVodChannel(); });
    afterAll(() => stop());

    it('라이브는 주소의 채널이다', () => expect(filterChannelOf(page('live', 'a'))).toBe('a'));
    it('다시보기는 정보를 받기 전에는 모르고, 받으면 알린다', () => {
        const changed = vi.fn(), off = onFilterChannel(changed);
        expect(filterChannelOf(page('video', '1'))).toBeNull();
        info('1', 'a');
        info('1', 'a');
        expect(changed).toHaveBeenCalledTimes(1);
        expect(filterChannelOf(page('video', '1'))).toBe('a');
        off();
    });
    it('다른 영상의 정보가 늦게 와도 지금 영상의 채널이 바뀌지 않고, 돌아온 영상의 채널을 기억한다', () => {
        info('2', 'b');
        expect(filterChannelOf(page('video', '1'))).toBe('a');
        expect(filterChannelOf(page('video', '2'))).toBe('b');
    });
});
