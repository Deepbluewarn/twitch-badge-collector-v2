import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

/**
 * 수집 창 탭 버튼은 처음 그렸을 때부터 경계 막대의 선 위에 있어야 한다 (notes #88).
 * 위치는 실제 레이아웃과 배포되는 style.css로 정해져 happy-dom으로는 확인할 수 없다.
 */
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const ENTRY = `
import { createRoot } from 'react-dom/client';
import { CollectTabPicker } from '@/components/Extension/CollectTabPicker';
const tabs = [{ id: 'default', name: '' }, { id: 'don', name: '후원' }];
createRoot(document.getElementById('app')).render(
    <CollectTabPicker type={document.body.dataset.type} tabs={tabs} value={tabs[0]} onPick={() => {}} />);
`;

function html(type: string, collectOnTop: boolean): string {
    const files = buildSync({
        stdin: { contents: ENTRY, resolveDir: REPO_ROOT, loader: 'tsx' },
        bundle: true, write: false, outdir: 'out', format: 'iife', platform: 'browser', jsx: 'automatic',
        alias: { '@': join(REPO_ROOT, 'src') },
        define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.MODE': '"production"', 'import.meta.env.DEV': 'false' },
    }).outputFiles;
    const built = (ext: string) => files.find(f => f.path.endsWith(ext))?.text ?? '';
    const css = built('.css') + readFileSync(join(REPO_ROOT, `src/entrypoints/${type}.content/style.css`), 'utf8');
    const collect = `<div id="${type}-container" style="height: 240px; order: ${collectOnTop ? 1 : 3}"></div>`;
    return `<!doctype html><meta charset="utf-8"><style>${css}
body { margin: 0; }
#chat { position: relative; display: flex; flex-direction: column; height: 780px; overflow: hidden; }
#origin { height: 500px; order: ${collectOnTop ? 3 : 1}; }
</style>
<body data-type="${type}">
<div id="chat"><div id="origin"></div><div id="handle-container"><div id="tbc-resize-handle"></div></div>${collect}</div>
<div id="app"></div>
<script>globalThis.browser = { i18n: { getMessage: k => k } };</script>
<script>${built('.js')}</script>`;
}

for (const type of ['chzzk', 'twitch']) {
    for (const collectOnTop of [true, false]) {
        test(`${type}: 수집 창이 ${collectOnTop ? '위' : '아래'}일 때 처음부터 막대 선 위에 있다`, async ({ page }) => {
            await page.setContent(html(type, collectOnTop));
            const button = page.locator('#handle-container button');
            await button.waitFor({ state: 'attached' });
            const gap = await page.evaluate(() => {
                const b = document.querySelector('#handle-container button')!.getBoundingClientRect();
                const line = document.querySelector('#tbc-resize-handle')!.getBoundingClientRect();
                return Math.abs((b.top + b.bottom) / 2 - (line.top + 1));
            });
            expect(gap).toBeLessThanOrEqual(1);
        });
    }
}
