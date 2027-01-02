import type { Page } from '@playwright/test';
import { choices, toggles } from './features';
import { covers, everything, expect, switchOf, test } from './harness';

/**
 * 일반 설정의 모든 줄. 켜고 끄는 줄과 고르는 줄은 features.ts의 목록에서 저절로 만들어진다. 화면에서 바꾼 값이 저장되고, 다시 열어도 그대로인지 본다.
 * 그 값이 방송 페이지에서 하는 일은 pane.spec.ts, 화면과 방송이 함께 이어지는지는 아래 '열린 방송에 바로'가 본다.
 */
for (const { id, key, label, def } of toggles) {
    test(label, covers(id), async ({ ext }) => {
        const page = await ext.settings();
        const sw = switchOf(page, label);
        await expect(sw).toHaveAttribute('aria-checked', String(def));
        await sw.click();
        await expect.poll(() => ext.get(key)).toBe(def ? 'off' : 'on');
        await page.reload();
        await expect(sw).toHaveAttribute('aria-checked', String(!def));
        await sw.click();
        await expect.poll(() => ext.get(key)).toBe(def ? 'on' : 'off');
    });
}
for (const { id, key, label, options } of choices) {
    test(label, covers(id), async ({ ext }) => {
        const page = await ext.settings();
        for (const [name, value] of options) {
            const b = page.getByRole('group', { name: label }).getByRole('button', { name });
            await b.click();
            await expect.poll(() => ext.get(key)).toBe(value);
            await expect(b).toHaveAttribute('aria-pressed', 'true');
        }
    });
}
test('테마를 바꾸면 설정 화면 색이 바뀐다', covers('theme'), async ({ ext }) => {
    const page = await ext.settings();
    const theme = page.getByRole('group', { name: '테마' });
    const bg = () => page.evaluate(() => { const c = [document.body, document.documentElement, document.getElementById('root') ?? document.body].map(e => getComputedStyle(e).backgroundColor).find(x => x !== 'rgba(0, 0, 0, 0)'); return c!.match(/\d+/g)!.slice(0, 3).reduce((a, b) => a + Number(b), 0); });
    await theme.getByRole('button', { name: '다크' }).click();
    await expect.poll(bg).toBeLessThan(250);
    await theme.getByRole('button', { name: '라이트' }).click();
    await expect.poll(bg).toBeGreaterThan(600);
});
test('채팅 최대 개수', covers('maxChats', ), async ({ ext }) => {
    const page = await ext.settings();
    const box = page.getByRole('spinbutton', { name: '채팅 최대 개수' });
    await expect(box).toHaveValue('100');
    await box.fill('250');
    await box.blur();
    await expect.poll(async () => Number(await ext.get('maximumNumberChats'))).toBe(250);
    // 입력하고 바로 창을 닫아도 저장한다
    await box.fill('300');
    await page.close({ runBeforeUnload: true });
    await expect.poll(async () => Number(await ext.get('maximumNumberChats'))).toBe(300);
});
test('캡처 이미지 한 장의 채팅 수', covers('captureSize'), async ({ ext }) => {
    const page = await ext.settings();
    const box = page.getByRole('spinbutton', { name: '캡처 이미지 한 장의 채팅 수' });
    await expect(box).toHaveValue('200');
    await box.fill('50');
    await box.blur();
    await expect.poll(() => ext.get('captureChatsPerImage')).toBe(50);
    // 넣을 수 없는 값은 되돌린다
    await box.fill('5000');
    await box.blur();
    await expect(box).toHaveValue('50');
    expect(await ext.get('captureChatsPerImage')).toBe(50);
});
test('팝오버 배경색은 팝오버일 때만 나오고 저장된다', covers('floating:color'), async ({ ext }) => {
    const page = await ext.settings();
    await expect(page.getByText('팝오버 배경색')).toHaveCount(0);
    await page.getByRole('group', { name: '표시 방식' }).getByRole('button', { name: '팝오버' }).click();
    await expect(page.getByText('팝오버 배경색')).toBeVisible();
    // 브라우저 색 고르기 창은 시험에서 열 수 없어, 고른 뒤의 일부터 본다
    await page.locator('input[type=color]').evaluate((e: HTMLInputElement) => { e.value = '#123456'; e.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect.poll(async () => String(await ext.get('floatingBgColor')).toLowerCase()).toBe('#123456');
    await page.getByRole('button', { name: '자동' }).click();
    await expect.poll(() => ext.get('floatingBgColor')).toBe('');
});
for (const [label, type] of [['치지직에서 사용', 'chzzk'], ['트위치에서 사용', 'twitch']] as const) {
    test(label, covers('platformOff'), async ({ ext, open }) => {
        const host = await open(type);
        const page = await ext.settings();
        await switchOf(page, label).click();
        await expect.poll(() => ext.get('disabledPlatforms')).toEqual([type]);
        await expect(host.pane).toHaveCount(0);
        await switchOf(page, label).click();
        await expect(host.pane).toBeAttached();
    });
}
test('꺼진 채널 목록에서 다시 켠다', covers('settings:off-channels'), async ({ ext, open }) => {
    await ext.set({ disabledChannels: { ['chzzk:' + 'c'.repeat(32)]: { name: '시험방송', at: Date.now() } } });
    const host = await open('chzzk', undefined, { wait: false });
    const page = await ext.settings();
    await expect(page.getByText('시험방송')).toBeVisible();
    await page.getByRole('button', { name: '켜기' }).click();
    await expect(page.getByText('시험방송')).toHaveCount(0);
    await expect(host.pane).toBeAttached();
});
test('익명 통계의 보낼 기록을 보여 주고, 끄면 모아 둔 기록을 지운다', covers('stats'), async ({ ext }) => {
    const page = await ext.settings();
    await ext.used('settingOpen');
    await page.getByRole('button', { name: '보기', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('settingOpen');
    await page.keyboard.press('Escape');
    await switchOf(page, '익명 사용 통계').click();
    await expect.poll(async () => [await ext.get('usageStats:today'), await ext.get('usageStats:outbox')]).toEqual([null, null].map(() => undefined));
});
test('열린 방송에 바로 적용한다', covers('settings:live-update'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.feed(2);
    const page = await ext.settings();
    await switchOf(page, '채팅 시각 표시').click();
    await expect(host.rows.first().locator('.tbcv2-chat-time')).toBeVisible();
    await page.getByRole('group', { name: '수집 창 위치' }).getByRole('button', { name: '아래쪽' }).click();
    await expect.poll(async () => (await host.root.boundingBox())!.y > (await host.page.locator('#tbc-chzzk-chat-list-wrapper').boundingBox())!.y).toBe(true);
});
test('설정 검색으로 항목을 찾는다', covers('settings:search'), async ({ ext }) => {
    const page = await ext.settings('#/filter');
    const box = page.getByRole('textbox', { name: '설정 검색' });
    await box.fill('스크램블');
    await expect(page.getByText('채팅 스크램블')).toBeVisible();
    await expect(page.getByText('채팅창 간소화')).toHaveCount(0);
    await box.fill('없는말');
    await expect(page.getByText('검색 결과가 없습니다.')).toBeVisible();
});
test('메뉴로 모든 화면을 연다', covers('settings:nav'), async ({ ext }) => {
    const page: Page = await ext.settings();
    // 화면이 늘면 여기에 적고 시험을 더한다
    await expect(page.locator('nav a[href^="#/"]')).toHaveCount(5);
    for (const [link, title] of [['필터 설정', '필터 설정'], ['채팅 스타일', '채팅 스타일'], ['채팅 보관함', '채팅 보관함'], ['내 채팅', '내 채팅'], ['일반 설정', '일반 설정']]) {
        await page.getByRole('navigation').getByRole('link', { name: link }).click();
        await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    }
});
