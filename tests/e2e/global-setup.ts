import { chromium } from '@playwright/test';
import { resolve } from 'path';
import { discoverVideos } from '../../scripts/canary/discover-channels';
import { buildExtension } from './build';
import { ensureCert } from './server';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

/** E2E_EXT: 이미 있는 확장 폴더(릴리스 zip을 푼 것)를 시험한다. 없으면 지금 코드를 빌드한다 */
export default async function () {
    ensureCert();
    process.env.E2E_EXT_DIR = process.env.E2E_EXT ? resolve(process.env.E2E_EXT) : await buildExtension();
    if (!process.env.E2E_LIVE) return;
    // 1위는 채팅이 너무 빨라 줄이 바로 밀려난다. 인기 목록 5위부터 (ops/watch/live-check.ts와 같다)
    const pick = (urls: string[]) => urls.slice(Math.max(0, Math.min(4, urls.length - 3))).slice(0, 3).join(',');
    const find = async (name: string, get: () => Promise<string[]>) => {
        if (process.env[name]) return;
        try { process.env[name] = pick(await get()); } catch (e) { console.error(`[e2e] ${name} 방송 찾기 실패: ${String(e).split('\n')[0]}`); }
    };
    await Promise.all([
        find('E2E_LIVE_CHZZK', async () => {
            const res = await (await fetch('https://api.chzzk.naver.com/service/v1/lives?size=10&sortType=POPULAR', { headers: { 'user-agent': UA } })).json();
            return res.content.data.map((d: any) => `https://chzzk.naver.com/live/${d.channel.channelId}`);
        }),
        find('E2E_LIVE_CHZZK_VOD', async () => (await discoverVideos({ max: 3 })).map(no => `https://chzzk.naver.com/video/${no}`)),
        find('E2E_LIVE_TWITCH', async () => {
            const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
            try {
                // 기본 정렬(추천)에는 채팅이 거의 없는 방송이 섞인다
                const page = await browser.newPage({ userAgent: UA });
                await page.goto('https://www.twitch.tv/directory/all?sort=VIEWER_COUNT', { waitUntil: 'domcontentloaded', timeout: 60_000 });
                const links = page.locator('a[data-a-target="preview-card-image-link"]');
                await links.first().waitFor({ timeout: 30_000 });
                const hrefs = await links.evaluateAll(as => as.map(a => a.getAttribute('href') ?? ''));
                return hrefs.filter(h => /^\/\w+$/.test(h)).map(h => `https://www.twitch.tv${h}`);
            } finally { await browser.close(); }
        }),
    ]);
}
