import { covers, LIVE, expect, test } from './harness';

/** 시험이 실제 서비스에 닿지 않는지. 여기가 깨지면 다른 시험이 통계 서버, Jev 중계 서버를 실제로 부른다 */
test('우리 서버와 Jev로 가는 요청은 실제로 나가지 않는다 @live', covers('isolation'), async ({ net, ext }) => {
    await ext.evaluate(() => Promise.all(['https://badgecollector.dev/api/ping', 'https://badgecollector.dev/api/filter-jev', 'https://api.typesafe.ai/v1/systemone']
        .map(u => fetch(u, { method: 'POST', body: 'e2e', mode: 'no-cors' }))));
    for (const host of ['badgecollector.dev', 'api.typesafe.ai']) expect(net.to(host).some(r => r.body === 'e2e'), host).toBe(true);
});
test('가짜 페이지 시험에서는 어떤 주소도 밖으로 나가지 않는다', async ({ net, ext }) => {
    test.skip(LIVE);
    const page = await ext.ctx.newPage();
    for (const url of ['https://www.twitch.tv/x', 'https://chzzk.naver.com/', 'https://example.com/zz.png']) {
        await page.goto(url);
        expect(net.to(new URL(url).host).length, url).toBeGreaterThan(0);
    }
});
