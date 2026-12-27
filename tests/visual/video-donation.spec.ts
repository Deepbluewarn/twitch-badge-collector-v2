import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { DEFAULT_STYLE, styleCss, withStyle } from '../../src/render/chzzk-style';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/render/chzzk-chat.css'), 'utf8');
const LEVEL1 = 'rgb(45, 123, 139)';
const CLEAR = 'rgba(0, 0, 0, 0)';

const cases: [string, Parameters<typeof withStyle>[1], { backgroundColor: string; outlineStyle: string }][] = [
    ['기본', {}, { backgroundColor: CLEAR, outlineStyle: 'solid' }],
    ['줄 배경을 정함', { line: { bg: '#ff0000' } }, { backgroundColor: CLEAR, outlineStyle: 'solid' }],
    ['카드 배경을 정함', { card: { bg: '#112233' } }, { backgroundColor: 'rgb(17, 34, 51)', outlineStyle: 'none' }],
    ['카드 테두리를 정함', { card: { borderWidth: 1 } }, { backgroundColor: CLEAR, outlineStyle: 'none' }],
];

for (const [name, patch, want] of cases) {
    test(`영상 후원은 배경 없이 테두리만, 채팅 후원은 그대로: ${name}`, async ({ page }) => {
        const card = (id: string, cls: string) => `<div id="${id}" class="tbc-chat tbc-chat--donation tbc-chat--level1 ${cls}"><span class="tbc-chat-text">글</span></div>`;
        await page.setContent(`<style>${css}${styleCss(withStyle(DEFAULT_STYLE, patch))}</style>
<div class="tbc-styled" style="color: rgb(1, 2, 3)">${card('video', 'tbc-chat--video')}${card('chat', '')}${card('marked', 'tbc-chat--video tbc-chat--marked')}</div>`);
        const look = (id: string) => page.locator(`#${id}`).evaluate(e => {
            const { backgroundColor, outlineStyle, outlineColor, color, boxShadow } = getComputedStyle(e);
            return { backgroundColor, outlineStyle, outlineColor, color, boxShadow };
        });
        const video = await look('video');
        // 라이트 테마에서 흰 글자가 남으면 안 보인다
        expect(video).toMatchObject({ ...want, color: 'rgb(1, 2, 3)' });
        if (want.outlineStyle === 'solid') expect(video.outlineColor).toBe(LEVEL1);
        const chat = await look('chat');
        expect(chat.outlineStyle).toBe('none');
        expect(chat.backgroundColor).toBe(want.backgroundColor === CLEAR ? LEVEL1 : want.backgroundColor);
        // 수집 표시를 붙여도 테두리가 남는다
        expect((await look('marked')).outlineStyle).toBe(want.outlineStyle);
    });
}
