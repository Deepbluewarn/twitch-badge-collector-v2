import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/entrypoints/chzzk.content/style.css'), 'utf8');
/** 치지직 구독 카드(2026-12-26). 오른쪽 위 메달을 ::before로 그린다 */
const HOST = `.row { padding: 4px 8px; width: 340px; }
.card { position: relative; contain: layout; padding: 10px 12px; border-radius: 8px; background: #12372a; }
.card:before { top: -12px; right: 0; width: 96px; height: 64px; content: ""; background: linear-gradient(gold, gold); position: absolute; }`;

test('원본 구독 카드에 수집 표시를 붙여도 메달은 그대로다', async ({ page }) => {
    const card = '<div class="card">구독</div>';
    await page.setContent(`<style>${HOST}</style><style>${css}</style><div class="row" id="plain">${card}</div>
<div class="row tbcv2-highlight" id="marked" style="--tbc-marker-color: rgb(176, 108, 255)">${card}</div>`);
    const look = (id: string, pseudo: string) => page.locator(`#${id} > .card`).evaluate((e, p) => {
        const { content, left, width, height, backgroundColor, backgroundImage } = getComputedStyle(e, p);
        return { content, left, width, height, backgroundColor, backgroundImage };
    }, pseudo);
    expect(await look('marked', '::before')).toEqual(await look('plain', '::before'));
    expect((await look('marked', '::before')).width).toBe('96px');
    expect(await look('marked', '::after')).toMatchObject({ left: '0px', width: '4px', backgroundColor: 'rgb(176, 108, 255)', backgroundImage: 'none' });
    // 꺼진 채널에서는 막대가 없다
    await page.evaluate(() => document.documentElement.classList.add('tbcv2-channel-off'));
    expect((await look('marked', '::after')).content).toBe('none');
    expect((await look('marked', '::before')).width).toBe('96px');
});
