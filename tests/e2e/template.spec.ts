import type { Page } from '@playwright/test';
import { covers, everything, expect, switchOf, test, type Ext, type Host } from './harness';

/** 채팅 모양 화면. 바꾼 모양이 열린 방송의 수집 창에 나타나는지까지 본다 */
async function start(ext: Ext, open: (p?: "chzzk") => Promise<Host>) {
    await ext.set({ filter: [everything()] });
    const host = await open();
    const page = await ext.settings('#/template');
    await switchOf(page, '템플릿으로 표시').click();
    await expect.poll(() => ext.get('chzzkCustomTemplate')).toBe('on');
    return { host, page };
}
const choose = async (page: Page, name: string, option: string) => {
    const s = page.getByRole('combobox', { name });
    await s.selectOption({ label: option }).catch(async () => { await s.click(); await page.getByRole('option', { name: option }).click(); });
};
test('켜면 수집 창이 템플릿으로 그려진다', covers('template'), async ({ ext, open }) => {
    const { host } = await start(ext, open);
    await host.chat({ nick: '홍길동', text: '템플릿 채팅' });
    const chat = host.pane.locator('.tbc-chat');
    await expect(chat).toContainText('홍길동');
    await expect(chat).toContainText('템플릿 채팅');
});
test('모양 불러오기(말풍선)', covers('template:preset', 'template'), async ({ ext, open }) => {
    const { host, page } = await start(ext, open);
    await host.chat({ text: '먼저 온 채팅' });
    await expect(host.pane.locator('.tbc-chat')).toHaveCount(1);
    // 이미 그린 채팅은 그대로 두고 새 채팅부터 바뀐다
    const look = (text: string) => host.pane.locator('.tbc-chat', { hasText: text }).first().evaluate(e => [e, ...e.querySelectorAll('*')].map(x => getComputedStyle(x).backgroundColor + getComputedStyle(x).fontSize + getComputedStyle(x).borderRadius).join());
    const before = await look('먼저 온 채팅');
    await choose(page, '모양 불러오기', '말풍선');
    await expect.poll(async () => (await ext.get('chzzkTemplateStyle'))?.bubble?.radius).toBe(14);
    await host.page.waitForTimeout(300);
    await host.chat({ text: '말풍선 채팅' });
    expect(await look('말풍선 채팅')).not.toBe(before);
    await ext.used('templateEdit');
});
test('모든 모양을 골라 저장할 수 있다', covers('template:preset'), async ({ ext, open }) => {
    const { page } = await start(ext, open);
    const now = async () => JSON.stringify([await ext.get('chzzkTemplates'), await ext.get('chzzkTemplateStyle')]);
    const seen = new Set<string>();
    for (const name of ['큼직하게', '깔끔하게', '말풍선', '빽빽하게', '방송 화면용', '기본']) {
        await choose(page, '모양 불러오기', name);
        // 틀과 스타일이 차례로 저장된다. 둘 다 끝나 더 바뀌지 않는 값을 본다
        await expect(async () => {
            const first = await now();
            await page.waitForTimeout(400);
            expect(await now()).toBe(first);
            expect(seen.has(first), `${name}은 앞의 모양과 다르다`).toBe(false);
            seen.add(first);
        }).toPass({ timeout: 10_000 });
        await expect(page.locator('.tbc-chat').first()).toBeVisible();
    }
    expect(seen.size).toBe(6);
});
test('부분을 골라 색을 바꾸고 되돌린다', covers('template:parts'), async ({ ext, open }) => {
    const { host, page } = await start(ext, open);
    await host.chat({ nick: '홍길동', text: '색 시험' });
    const text = page.locator('.tbc-chat').first();
    await text.getByText(/.+/).last().click();
    const box = page.getByRole('dialog');
    await expect(box).toBeVisible();
    const italic = box.getByText('기울임').locator('xpath=following-sibling::*[1]').getByRole('switch');
    await italic.click();
    await expect.poll(() => host.pane.locator('.tbc-chat *').evaluateAll(els => els.some(e => getComputedStyle(e).fontStyle === 'italic'))).toBe(true);
    await box.getByRole('button', { name: '이 부분 되돌리기' }).click();
    await expect.poll(() => host.pane.locator('.tbc-chat *').evaluateAll(els => els.some(e => getComputedStyle(e).fontStyle === 'italic'))).toBe(false);
});
test('모양 코드를 복사해 다른 모양에 적용한다', covers('template:share'), async ({ ext, open }) => {
    const { page } = await start(ext, open);
    const look = async () => [await ext.get('chzzkTemplates'), await ext.get('chzzkTemplateStyle')];
    await choose(page, '모양 불러오기', '빽빽하게');
    await page.waitForTimeout(500);
    const saved = JSON.stringify(await look());
    await page.getByRole('button', { name: '모양 코드 복사' }).click();
    await expect(page.getByText('복사했습니다.')).toBeVisible();
    const code = await page.evaluate(() => navigator.clipboard.readText());
    expect(code).toMatch(/^TBC2:/);
    await choose(page, '모양 불러오기', '기본');
    await expect.poll(async () => JSON.stringify(await look())).not.toBe(saved);
    await page.getByRole('button', { name: '모양 코드 적용' }).click();
    const box = page.getByRole('textbox', { name: '모양 코드 적용' });
    await box.fill('틀린 코드');
    await page.getByRole('button', { name: '적용', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('코드가 올바르지 않습니다.');
    await box.fill(code);
    await page.getByRole('button', { name: '적용', exact: true }).click();
    await expect.poll(async () => JSON.stringify(await look())).toBe(saved);
});
test('HTML을 직접 고쳐 저장하면 방송에 나타나고, 문법 오류는 저장을 막는다', covers('template:html'), async ({ ext, open }) => {
    const { host, page } = await start(ext, open);
    await page.getByText('HTML 직접 편집').click();
    const editor = page.locator('.cm-content');
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('<b class="mine">{{nickname}}');
    await page.keyboard.insertText('{{#badges}}');
    const save = page.getByRole('button', { name: '저장', exact: true });
    await expect(save).toBeDisabled();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('<b class="mine">{{nickname}} 님</b>');
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByText('저장했습니다.')).toBeVisible();
    await host.chat({ nick: '홍길동', text: '직접' });
    await expect(host.pane.locator('.mine')).toHaveText('홍길동 님');
});
test('템플릿에 든 스크립트와 이벤트 속성은 실행되지 않는다', covers('template:sanitize'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chzzkCustomTemplate: 'on', chzzkTemplates: { chat: '<b class="mine">{{nickname}}</b><img src="x" onerror="window.hacked=1"><script>window.hacked=2</script>' } });
    const host = await open();
    await host.chat({ nick: '홍길동' });
    await expect(host.pane.locator('.mine')).toHaveText('홍길동');
    await host.page.waitForTimeout(500);
    expect(await host.page.evaluate(() => (window as any).hacked)).toBeUndefined();
});
test('미리보기를 어둡게, 밝게 본다', covers('template:preview-theme'), async ({ ext, open }) => {
    const { page } = await start(ext, open);
    const bg = () => page.locator('.tbc-chat').first().evaluate(e => { for (let x: Element | null = e; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; if (c !== 'rgba(0, 0, 0, 0)') return c; } return ''; });
    await page.getByRole('button', { name: '어둡게' }).click();
    const dark = await bg();
    await page.getByRole('button', { name: '밝게' }).click();
    await expect.poll(bg).not.toBe(dark);
});
