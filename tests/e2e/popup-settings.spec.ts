import { LIVE_CHANNEL, covers, everything, expect, switchOf, test, type Host } from './harness';

/** 팝업 안의 설정 화면과, 거기서 바꾼 값이 새로고침 없이 방송에 적용되는지 */
const FLOAT = '#tbc-floating-chzzk';
const pick = (popup: import('@playwright/test').Page, label: string, name: string) => popup.getByRole('group', { name: label }).getByRole('button', { name }).click();
const height = async (h: Host) => Math.round((await h.root.boundingBox())!.height);

test('설정 화면으로 갔다가 돌아온다', covers('popup:open-settings'), async ({ ext, open }) => {
    const host = await open();
    const popup = await ext.popup(host.page);
    await popup.getByRole('button', { name: '설정', exact: true }).click();
    for (const label of ['표시 방식', '수집 창 위치', '채팅창 위치']) await expect(popup.getByRole('group', { name: label })).toBeVisible();
    await expect(popup.getByRole('switch')).toHaveCount(1);
    await popup.getByRole('button', { name: '뒤로' }).click();
    await expect(popup.getByRole('button', { name: '필터 설정' })).toBeVisible();
});
test('트위치에서는 수집 창 위치만 있다', async ({ ext, open }) => {
    const host = await open('twitch');
    const popup = await ext.popup(host.page);
    await expect(popup.getByText('이 채널에서 사용')).toBeVisible();
    await popup.getByRole('button', { name: '설정', exact: true }).click();
    await expect(popup.getByRole('group')).toHaveCount(1);
    await expect(popup.getByRole('group', { name: '수집 창 위치' })).toBeVisible();
    await expect(popup.getByRole('switch')).toHaveCount(0);
});
for (const persist of ['on', 'off']) test(`표시 방식을 새로고침 없이 오가도 채팅이 이어진다 (채팅 유지 ${persist})`, covers('setting:displayMode'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chatPersistence: persist });
    const host = await open();
    const { page } = host;
    await page.evaluate(() => { (window as any).stay = true; });
    await host.feed(3);
    await expect(host.rows).toHaveCount(3);
    const popup = await ext.popup(page);
    await popup.getByRole('button', { name: '설정', exact: true }).click();
    let n = 3;
    for (let i = 0; i < 2; i++) {
        const last = i ? '분할 0' : null;
        await pick(popup, '표시 방식', '팝오버');
        await expect(page.locator(FLOAT)).toHaveCount(1);
        await expect(host.root).toHaveCount(0);
        await expect(host.rows).toHaveCount(n);
        await expect(page.locator('.tbcv2-float-latest')).not.toContainText('이모티콘');
        if (last) await expect(page.locator('.tbcv2-float-latest')).toContainText(last);
        await expect(popup.getByRole('group', { name: '수집 창 위치' })).toHaveCount(0);
        await host.say(`떠 ${i}`);
        await expect(host.rows).toHaveCount(++n);
        await pick(popup, '표시 방식', '채팅창 분할');
        await expect(host.root).toHaveCount(1);
        await expect(host.rows).toHaveCount(n);
        await host.say(`분할 ${i}`);
        await expect(host.rows).toHaveCount(++n);
        await expect(page.locator(FLOAT)).toHaveCount(0);
        await expect(page.locator('#handle-container')).toHaveCount(1);
    }
    expect(new Set(await host.rows.allTextContents()).size).toBe(n);
    expect(await page.evaluate(() => (window as any).stay)).toBe(true);
});
test('채팅창 위치와 채팅 시각을 바꾸면 바로 적용된다', covers('setting:chzzkChatSide', 'setting:chatTime'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.feed(1);
    const popup = await ext.popup(host.page);
    await popup.getByRole('button', { name: '설정', exact: true }).click();
    await switchOf(popup, '채팅 시각 표시').click();
    await expect(host.rows.first().locator('.tbcv2-chat-time')).toBeVisible();
    const cls = () => host.page.evaluate(() => document.documentElement.outerHTML.split('>')[0]);
    const before = await cls();
    await pick(popup, '채팅창 위치', '왼쪽');
    await expect.poll(cls).not.toBe(before);
    await expect.poll(() => ext.get('chzzkChatSide')).toBe('left');
});
for (const from of ['팝업', '설정 페이지']) test(`${from}에서 위치를 바꿔도 새로고침 뒤 크기가 그대로다`, covers('setting:position', 'setting:containerRatio'), async ({ ext, open }) => {
    const host = await open();
    const size = await height(host);
    const page = from === '팝업' ? await ext.popup(host.page) : await ext.settings();
    if (from === '팝업') await page.getByRole('button', { name: '설정', exact: true }).click();
    await pick(page, '수집 창 위치', '아래쪽');
    await expect.poll(() => ext.get('containerRatio')).toBe(70);
    await host.page.reload();
    await expect(host.pane).toBeVisible();
    await expect.poll(async () => Math.abs(await height(host) - size)).toBeLessThan(5);
});
test('팝오버에서 채널을 끄면 새 채팅이 와도 다시 생기지 않는다', covers('setting:disabledChannels'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], displayMode: 'floating' });
    const host = await open('chzzk', undefined, { wait: false });
    const float = host.page.locator(FLOAT);
    await expect(float).toBeAttached();
    await ext.set({ disabledChannels: { [`chzzk:${LIVE_CHANNEL}`]: { name: '시험', at: 1 } } });
    await expect(float).toHaveCount(0);
    await host.say('하나', '둘');
    await host.page.waitForTimeout(700);
    await expect(float).toHaveCount(0);
    await ext.set({ disabledChannels: {} });
    await expect(float).toHaveCount(1);
});
test('채팅이 100개를 넘어도 표시 방식을 바꿀 때 줄지 않고, 최대 개수는 지킨다', covers('setting:displayMode', 'setting:maximumNumberChats'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chatPersistence: 'off', maximumNumberChats: 130 });
    const host = await open();
    await host.feed(150);
    await expect(host.rows).toHaveCount(130);
    for (const displayMode of ['floating', 'inline']) {
        await ext.set({ displayMode });
        await expect(host.page.locator(FLOAT)).toHaveCount(displayMode === 'floating' ? 1 : 0);
        await host.page.waitForTimeout(700);
        await expect(host.rows).toHaveCount(130);
    }
});
for (const socket of ['0', '1']) test(`표시 방식을 바꾸는 순간의 채팅도 빠지지 않는다 (소켓 ${socket})`, covers('setting:displayMode'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chatPersistence: 'off', maximumNumberChats: 5000 });
    const host = await open('chzzk', undefined, { init: `localStorage.setItem('tbc:socket-render', '${socket}')` });
    const sending = host.page.evaluate(async () => {
        for (let i = 0; i < 200; i++) { (window as any).fake.chat({ text: `번호${i}번`, uid: String(i).padStart(32, '0') }); await new Promise(r => setTimeout(r, 20)); }
    });
    for (const displayMode of ['floating', 'inline', 'floating', 'inline']) { await host.page.waitForTimeout(600); await ext.set({ displayMode }); }
    // 연달아 빠르게
    await ext.set({ displayMode: 'floating' }); await ext.set({ displayMode: 'inline' });
    await sending;
    await expect(host.root).toHaveCount(1);
    await expect(host.page.locator(FLOAT)).toHaveCount(0);
    await expect.poll(async () => { const t = (await host.rows.allTextContents()).join(' '); return Array.from({ length: 200 }, (_, i) => i).filter(i => !t.includes(`번호${i}번`)); }).toEqual([]);
    await expect(host.rows).toHaveCount(200);
});

// 옛 창은 최근 3초의 채팅을 따로 넘긴다. 그것이 먼저 들어오면 새 창이 그보다 오래된 채팅을 모두 버렸다 (2027-01-01)
for (const socket of ['0', '1']) test(`채팅이 올라오는 도중 표시 방식을 바꿔도 전부터 있던 채팅이 남는다 (소켓 ${socket})`, covers('setting:displayMode'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chatPersistence: 'off', maximumNumberChats: 5000 });
    const host = await open('chzzk', undefined, { init: `localStorage.setItem('tbc:socket-render', '${socket}')` });
    const send = (from: number, to: number) => host.page.evaluate(async ([a, b]) => {
        for (let i = a; i <= b; i++) { (window as any).fake.chat({ text: `번호${i}번`, uid: String(i).padStart(32, '0') }); await new Promise(r => setTimeout(r, 30)); }
    }, [from, to]);
    await send(1, 40);
    await expect(host.rows).toHaveCount(40);
    let n = 40;
    for (const displayMode of ['floating', 'inline', 'floating']) {
        await host.page.waitForTimeout(3500); // 앞의 채팅이 "최근"에서 벗어나게
        const sending = send(n + 1, n + 30);
        await host.page.waitForTimeout(300);
        await ext.set({ displayMode });
        await sending;
        n += 30;
        await expect.poll(async () => (await host.rows.allTextContents()).map(t => Number(/번호(\d+)번/.exec(t)?.[1])).sort((a, b) => a - b), { message: `${displayMode}로 바꾼 뒤` })
            .toEqual(Array.from({ length: n }, (_, i) => i + 1));
    }
});

// 새 창이 채팅을 그리기 전에 다시 바꾸면, 넘기던 채팅을 빈 창의 내용으로 덮어 모두 사라졌다 (2026-12-28 실제 방송 시험)
for (const from of ['floating', 'inline']) test(`표시 방식을 바꾸자마자 되돌려도 채팅이 남는다 (${from})`, covers('setting:displayMode'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chatPersistence: 'off', displayMode: from });
    const host = await open('chzzk', undefined, { init: 'localStorage.setItem("tbc:socket-render", "1")' });
    for (let i = 1; i <= 30; i++) await host.say(`번호${i}번`);
    await expect(host.rows).toHaveCount(30);
    const to = from === 'floating' ? 'inline' : 'floating';
    for (const wait of [0, 10, 25, 40, 55, 70, 85, 100, 130, 160, 200]) {
        await ext.set({ displayMode: to });
        // 옛 창을 걷은 때부터 센다
        await host.page.waitForFunction(id => !document.getElementById(id), from === 'floating' ? 'tbc-floating-chzzk' : 'chzzk-container', { polling: 5 });
        await host.page.waitForTimeout(wait);
        await ext.set({ displayMode: from });
        await expect(host.page.locator(FLOAT)).toHaveCount(from === 'floating' ? 1 : 0);
        await expect(host.rows, `${wait}ms 뒤`).toHaveCount(30);
    }
});
