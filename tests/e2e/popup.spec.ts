import { LIVE_CHANNEL, covers, everything, expect, switchOf, test, word } from './harness';

/** 툴바 팝업의 조작 하나하나 */
test('조작이 모두 있다: 새 조작이 생기면 시험을 더하고 여기에 적는다', covers('popup:open'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    const popup = await ext.popup(host.page);
    await expect(popup.getByText('시험방송')).toBeVisible();
    const names = await popup.locator('button, a').evaluateAll(els => els.map(e => (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/^[a-z_]+(?=[가-힣])/, '').replace(/\s+/g, ' ').trim()));
    for (const n of ['수집 창 탭', '필터 설정', '설정', '채팅 스타일', '채팅 캡처 시작', '수집 창 비우기', '비율 초기화', '설명서', '문의', '후원']) expect(names.some(x => x.includes(n)), `${n} / ${names.join(', ')}`).toBe(true);
    expect(names.length, names.join(', ')).toBe(13);
    await expect(popup.getByRole('switch')).toHaveCount(2);
    await ext.used('popupOpen');
});
test('이 채널에서 사용을 끄고 켠다', covers('channelOff'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    const popup = await ext.popup(host.page);
    const sw = switchOf(popup, '이 채널에서 사용');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(host.pane).toHaveCount(0);
    expect(Object.keys(await ext.get('disabledChannels'))).toEqual([`chzzk:${LIVE_CHANNEL}`]);
    await ext.used('channelToggle');
    await sw.click();
    await expect(host.pane).toBeAttached();
});
test('탭을 고르고, 수집 창에서 탭 전환을 켠다', covers('popup:tabs', 'tabPicker'), async ({ ext, open }) => {
    await ext.set({ filter: [word('안녕'), word('사과', { tabId: 'donation' })] });
    const host = await open();
    await host.say('안녕', '사과');
    await expect(host.row('안녕')).toBeVisible();
    const popup = await ext.popup(host.page);
    await popup.getByRole('button', { name: /수집 창 탭/ }).click();
    await popup.getByRole('option', { name: '후원' }).click();
    await host.page.bringToFront();
    await expect(host.row('사과')).toBeVisible();
    await expect(host.row('안녕')).toBeHidden();
    await popup.bringToFront();
    await switchOf(popup, '수집 창에서 탭 전환').click();
    await expect(host.page.getByRole('button', { name: '수집 창 탭' })).toBeAttached();
});
test('탭이 여럿이어도 목록 끝에서 탭 추가 창을 연다', covers('popup:tabs'), async ({ ext }) => {
    const popup = await ext.popup();
    await popup.getByRole('button', { name: /수집 창 탭/ }).click();
    const opened = ext.ctx.waitForEvent('page');
    await popup.getByRole('button', { name: '탭 추가' }).click();
    await expect((await opened).getByRole('dialog')).toBeVisible();
});
test('수집 창 비우기: 확인을 거쳐 비우고 새로고침해도 비어 있다', covers('clear'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.feed(3);
    await expect(host.rows).toHaveCount(3);
    const popup = await ext.popup(host.page);
    await popup.getByRole('button', { name: '수집 창 비우기' }).click();
    const ask = popup.getByRole('alertdialog');
    await ask.getByRole('button', { name: '취소' }).click();
    await expect(host.rows).toHaveCount(3);
    await popup.getByRole('button', { name: '수집 창 비우기' }).click();
    await ask.getByRole('button', { name: '삭제' }).click();
    await expect(host.rows).toHaveCount(0);
    await ext.used('clearChats');
    await host.page.waitForTimeout(2300);
    await host.page.reload();
    await expect(host.pane).toBeAttached();
    await host.page.waitForTimeout(500);
    await expect(host.rows).toHaveCount(0);
});
test('비율 초기화', covers('popup:ratio'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], containerRatio: 80 });
    const host = await open();
    // 저장 값은 아래쪽 창의 몫. 수집 창이 위면 30은 수집 창 70%다
    const share = async () => { const a = (await host.root.boundingBox())!.height; return a / (a + (await host.page.locator('#tbc-chzzk-chat-list-wrapper').boundingBox())!.height); };
    await expect.poll(share).toBeLessThan(0.25);
    const popup = await ext.popup(host.page);
    await popup.getByRole('button', { name: '비율 초기화' }).click();
    await expect.poll(share).toBeGreaterThan(0.65);
    await expect.poll(() => ext.get('containerRatio')).toBe(30);
    await ext.used('ratioReset');
});
test('필터 설정, 세부 설정 버튼이 그 화면을 연다', covers('popup:open-settings'), async ({ ext, open }) => {
    const host = await open();
    for (const [name, title] of [['필터 설정', '필터 설정'], ['세부 설정', '일반 설정']]) {
        const popup = await ext.popup(host.page);
        if (name === '세부 설정') await popup.getByRole('button', { name: '설정', exact: true }).click();
        const [page] = await Promise.all([ext.ctx.waitForEvent('page', p => p.url().includes('setting.html') || p.url() === 'about:blank' || p.url() === ''), popup.getByRole('button', { name, exact: true }).click()]);
        await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
        await page.close();
        if (!popup.isClosed()) await popup.close();
    }
    await ext.used('settingOpen');
});
test('바깥 링크의 주소', covers('popup:links'), async ({ ext }) => {
    const popup = await ext.popup();
    for (const [name, url] of [['설명서', 'https://badgecollector.dev/extension/guide/'], ['문의', 'https://badgecollector.dev/contact/'], ['후원', 'https://fairy.hada.io/@badge-collector']]) {
        await expect(popup.getByRole('link', { name })).toHaveAttribute('href', new RegExp(`^${url.replace(/[.?]/g, '\\$&')}`));
    }
    await popup.getByRole('link', { name: '설명서' }).click();
    await ext.used('guideOpen');
});
