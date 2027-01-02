// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TBC_BLOCK_LIST_REQUEST, TBC_SOCKET_CHAT_ACTION } from '@/interfaces/chat-attributes';
import { createVodInfo, readVodInfo } from './vod-info';

/** 채팅 줄 위로 `up`단계에 채팅창 컴포넌트가 있는 나무 */
function row(video: unknown, up = 30): Node {
    const el = document.createElement('li');
    let fiber: object = { memoizedProps: { data: { video } } };
    for (let i = 0; i < up; i++) fiber = { memoizedProps: i % 2 ? null : {}, return: fiber };
    Object.assign(el, { __reactFiber$x: fiber });
    return el;
}
const video = (id: string, login: string) => ({ id, owner: { id: '1', login } });
const info = (id: string, login: string) => ({ action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-info', videoNo: `videos/${id}`, channelId: login });
afterEach(() => vi.restoreAllMocks());

describe('트위치 다시보기의 채널', () => {
    it('채팅창이 들고 있는 영상 정보에서 읽는다. 채널은 소문자로 적는다', () => {
        expect(readVodInfo(row(video('11', 'Streamer')))).toEqual({ video: '11', login: 'streamer' });
    });
    it('영상 정보를 받기 전이거나 모양이 다르면 모름이다', () => {
        for (const v of [null, undefined, { id: '11', owner: null }, { id: 11, owner: { login: 'a' } }]) expect(readVodInfo(row(v))).toBeNull();
        expect(readVodInfo(document.createElement('li'))).toBeNull();
    });
    it('영상마다 한 번 알린다. 모를 때는 알리지 않고 다음 줄에서 다시 본다', () => {
        const post = vi.fn(), tell = createVodInfo(post);
        tell(row(null), 'videos/11');
        tell(row(video('11', 'a')), 'videos/11');
        tell(row(video('11', 'a')), 'videos/11');
        expect(post.mock.calls).toEqual([[info('11', 'a')]]);
    });
    it('주소가 먼저 바뀌고 앞 영상의 줄이 그려지면 앞 영상의 채널로만 적는다', () => {
        const post = vi.fn(), tell = createVodInfo(post);
        tell(row(video('11', 'a')), 'videos/11');
        tell(row(video('11', 'a')), 'videos/22');
        tell(row(video('22', 'b')), 'videos/22');
        expect(post.mock.calls).toEqual([[info('11', 'a')], [info('22', 'b')]]);
    });
    it('늦게 뜬 콘텐츠 스크립트가 달라고 하면 마지막 것을 다시 보낸다', () => {
        const post = vi.fn(), tell = createVodInfo(post);
        const ask = () => window.dispatchEvent(new MessageEvent('message', { data: { action: TBC_BLOCK_LIST_REQUEST }, source: window }));
        ask(); expect(post).not.toHaveBeenCalled();
        tell(row(video('11', 'a')), 'videos/11'); ask();
        expect(post.mock.calls).toEqual([[info('11', 'a')], [info('11', 'a')]]);
    });
});
