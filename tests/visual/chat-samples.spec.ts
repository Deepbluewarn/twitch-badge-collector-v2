import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { createHash } from 'crypto';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { TEMPLATE_SAMPLES } from '../../src/render/template-samples';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..');
/** 치지직 그림 사본. 처음 받은 뒤엔 이것만 써서 치지직 쪽 변화가 기준 비교에 섞이지 않는다 */
const IMAGE_CACHE = join(REPO_ROOT, 'node_modules/.cache/tbc-visual');
/** 샘플의 시각이 늘 같게 (2026-12-10 21:00 한국) */
const FIXED_NOW = Date.UTC(2026, 11, 10, 12, 0);

const ENTRY = `
import { renderChzzkChat } from '@/render/chzzk-render';
import { TEMPLATE_SAMPLES } from '@/render/template-samples';
for (const theme of ['light', 'dark']) {
    const col = document.getElementById(theme);
    for (const s of Object.values(TEMPLATE_SAMPLES).flat()) {
        const box = document.createElement('div');
        box.className = 'sample';
        box.dataset.label = s.label;
        box.append(renderChzzkChat(s.chat, { formatTime: () => '21:00' }));
        col.append(box);
    }
}
`;

function page(): string {
    const js = buildSync({
        stdin: { contents: ENTRY, resolveDir: REPO_ROOT, loader: 'ts' },
        bundle: true, write: false, format: 'iife', platform: 'browser',
        alias: { '@': join(REPO_ROOT, 'src') },
        define: { 'import.meta.env.MODE': '"production"', 'import.meta.env.DEV': 'false' },
    }).outputFiles[0].text;
    const css = readFileSync(join(REPO_ROOT, 'src/render/chzzk-chat.css'), 'utf8');
    // 설정 페이지 미리보기처럼 치지직 변수 없이 (변수 뒤의 기본값으로) 그린다. 다크는 .theme_dark 조상
    return `<!doctype html><meta charset="utf-8"><style>${css}
body { margin: 0; font-family: sans-serif; }
.col { width: 360px; padding: 8px 12px; }
.theme_dark { background: #141517; color: #dfe2ea; }
.light { background: #fff; color: #0e0f10; }
.sample { padding: 14px 0 2px; }
</style>
<div id="light" class="col light tbcv2_chatTime_on"></div>
<div class="theme_dark"><div id="dark" class="col tbcv2_chatTime_on"></div></div>
<script>${js}</script>`;
}

const labels = Object.values(TEMPLATE_SAMPLES).flat().map(s => s.label);

test.beforeEach(async ({ page: p }) => {
    mkdirSync(IMAGE_CACHE, { recursive: true });
    await p.clock.install({ time: FIXED_NOW });
    await p.route('https://ssl.pstatic.net/**', async route => {
        // 움직이는 이모티콘(gif)은 찍을 때마다 장면이 달라 같은 자리의 멈춘 이모티콘으로 바꾼다
        const url = route.request().url().replace(/\/icon\/[\w-]+\.gif$/, '/icon/a_26.png');
        const file = join(IMAGE_CACHE, createHash('sha1').update(url).digest('hex'));
        if (!existsSync(file)) {
            const res = await route.fetch();
            writeFileSync(file, await res.body());
            writeFileSync(`${file}.type`, res.headers()['content-type'] ?? 'image/png');
        }
        await route.fulfill({ body: readFileSync(file), contentType: readFileSync(`${file}.type`, 'utf8') });
    });
    await p.setContent(page(), { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
});

for (const theme of ['light', 'dark'] as const) {
    test(`채팅 샘플 (${theme})`, async ({ page: p }) => {
        for (const label of labels) {
            const box = p.locator(`#${theme} .sample[data-label="${label}"]`);
            await expect.soft(box, `${theme} ${label}`).toHaveScreenshot(`${theme}-${label}.png`);
        }
    });
}
