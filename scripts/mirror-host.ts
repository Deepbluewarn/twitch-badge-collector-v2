/**
 * 수집 창이 따라 그리는 치지직 카드 장식 규칙(src/render/chzzk-mirror.ts)을 지금 배포된 치지직 번들에서 뽑아
 * 기준 파일(src/render/chzzk-mirror-host.json)과 비교한다. --write면 기준을 지금 번들로 바꾼다.
 *
 * ovm bundle 작업이 기준과 다르다고 알리면(mirror:host-rules) src/render/chzzk-chat.css의 host 카드 장식을
 * 바뀐 규칙에 맞춘 뒤 --write로 기준을 갱신해 같이 커밋한다. 절차: docs/chzzk-mirror.md
 *
 * 실행: npx tsx scripts/mirror-host.ts [--write]
 */
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { isChzzkBundle, mirrorDrift, mirroredRules } from '../ops/watch/bundle.ts';
import { discoverChannels } from './canary/discover-channels.ts';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = join(REPO_ROOT, 'src/render/chzzk-mirror-host.json');

async function main() {
    const browser = await chromium.launch();
    const css: string[] = [];
    try {
        const ctx = await browser.newContext();
        const [channel] = await discoverChannels(ctx, { max: 1 });
        if (!channel) throw new Error('라이브 방송을 찾지 못함');
        const page = await ctx.newPage();
        const pending: Promise<void>[] = [];
        page.on('response', (res) => {
            if (!isChzzkBundle(res.url()) || !/\.css(\?|$)/.test(res.url())) return;
            pending.push(res.text().then((t) => void css.push(t), () => {}));
        });
        await page.goto(`https://chzzk.naver.com/live/${channel}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[class*="_chatting_message_"]', { timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(3000);
        await Promise.all(pending);
    } finally {
        await browser.close();
    }
    if (!css.length) throw new Error('치지직 CSS를 받지 못함');

    const current = mirroredRules(css.join('\n'));
    const baseline: { rules: string[] } = JSON.parse(readFileSync(BASELINE, 'utf8'));
    const drift = mirrorDrift(baseline.rules, current);
    for (const r of drift.removed) console.log(`- ${r}`);
    for (const r of drift.added) console.log(`+ ${r}`);
    console.log(drift.added.length + drift.removed.length ? `기준과 다름: 추가 ${drift.added.length}, 사라짐 ${drift.removed.length}` : `기준과 같음 (규칙 ${current.length}개)`);

    if (process.argv.includes('--write')) {
        writeFileSync(BASELINE, `${JSON.stringify({ updated: new Date().toISOString().slice(0, 10), rules: current }, null, 2)}\n`);
        console.log(`기준을 갱신함: ${BASELINE}`);
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
