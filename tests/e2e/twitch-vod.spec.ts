import { covers, expect, test, word } from './harness';

test('트위치 다시보기: 채널용 필터를 그 채널의 영상에 적용하고, 다른 채널의 영상으로 옮기면 적용하지 않는다', covers('collect:vod-channel'), async ({ ext, open }) => {
    await ext.set({ filter: [word('apple', { platform: 'twitch', filterChannelId: 'streamer' }), word('banana', { platform: 'twitch', filterChannelId: 'other' })] });
    const host = await open('twitch', '/videos/111');
    await host.say('banana 하나', 'apple 하나');
    await host.expectOnly(['apple 하나'], ['banana 하나']);

    await host.page.evaluate(() => history.pushState({}, '', '/videos/222'));
    await expect(host.rows).toHaveCount(0);
    // 주소가 바뀌면 채팅 목록을 다시 찾는 데 0.1초쯤 걸린다
    await host.page.waitForTimeout(500);
    await host.say('apple 둘', 'banana 둘');
    await host.expectOnly(['banana 둘'], ['apple 둘']);
});
