import { covers, everything, expect, LIVE, test, word } from './harness';

/**
 * 치지직과 트위치의 화면에 기대는 기능을 채팅 내용을 가리지 않고 확인한다. 실제 방송에서도 그대로 돈다.
 * 글자를 정해 자세히 보는 시험은 pane.spec.ts 쪽에 있다. 실제 방송은 채팅이 계속 올라오므로 개수를 딱 맞추지 않는다
 */
for (const type of ['chzzk', 'twitch'] as const) test.describe(`${type} 화면 @live`, () => {
    test.beforeEach(async ({ ext }) => { await ext.set({ filter: [everything(type)] }); });

    test('위로 올리면 맨 아래로 버튼이 나오고, 누르면 내려간다', covers('jumpBottom'), async ({ open }) => {
        const host = await open(type);
        const away = () => host.pane.evaluate(e => getComputedStyle(e).flexDirection === 'column-reverse' ? Math.abs(e.scrollTop) : e.scrollHeight - e.clientHeight - e.scrollTop);
        const room = () => host.pane.evaluate(e => e.scrollHeight - e.clientHeight);
        for (let i = 0; i < 12 && await room() < 150; i++) await host.feed(8);
        expect(await room(), '수집 창이 스크롤될 만큼 채팅이 쌓인다').toBeGreaterThanOrEqual(150);
        await host.pane.hover();
        await host.page.mouse.wheel(0, -120);
        const jump = host.page.locator('.tbcv2-jump');
        await expect(jump).toBeVisible();
        // 내려가는 중에 채팅이 올라오면 멈춘다(pane.spec.ts의 알려진 결함). 고치면 한 번만 누른다
        await expect(async () => { if (await jump.count()) await jump.click({ timeout: 1000 }); await expect(jump).toHaveCount(0, { timeout: 1500 }); }).toPass();
        expect(await away()).toBeLessThan(120);
    });

    test('수집 채팅을 누르면 원본 채팅으로 이동한다', covers('jumpToOriginal'), async ({ ext, open }) => {
        await ext.set({ jumpToOriginal: 'on', slimChat: 'off' });
        const host = await open(type);
        const list = host.page.locator(`#tbc-${type}-chat-list-wrapper`);
        await host.feed(12);
        // 수집 창에서 실제로 누를 수 있는 채팅 가운데 가장 오래된 것. 실제 방송은 고정 메시지나 카드가 위쪽 줄을 덮는다.
        // 채팅이 빠르면 고른 사이 줄이 밀리므로 누른 줄을 페이지에서 받아 적는다.
        const spot = () => host.page.evaluate(t => {
            const w = window as any, pane = document.querySelector(`#tbc-clone__${t}ui`)!, view = pane.getBoundingClientRect();
            if (!w.__jumpWatch) { w.__jumpWatch = true; window.addEventListener('click', e => { w.__jumpKey = (e.target as Element).closest<HTMLElement>(`#tbc-clone__${t}ui [data-tbc-chat-key]`)?.dataset.tbcChatKey ?? null; }, true); }
            w.__jumpKey = null;
            return [...pane.querySelectorAll<HTMLElement>('[data-tbc-chat-key]')]
                .map(e => ({ e, r: e.getBoundingClientRect() }))
                .filter(({ r }) => r.top >= view.top && r.bottom <= view.bottom)
                .sort((a, b) => a.r.top - b.r.top)
                .map(({ e, r }) => ({ e, x: r.left + 4, y: r.top + r.height / 2 }))
                .find(({ e, x, y }) => e.contains(document.elementFromPoint(x, y)));
        }, type).then(p => p && { x: p.x, y: p.y });
        // 원본에 이미 보이는 채팅을 눌러도 통과하지만, 찾아서 옮기는 일은 jump-to-original 단위 시험과 가짜 페이지가 본다
        await expect(async () => {
            const at = await spot();
            expect(at, '누를 수 있는 수집 채팅').toBeTruthy();
            await host.page.mouse.click(at!.x, at!.y);
            const key = await host.page.evaluate(() => (window as any).__jumpKey);
            expect(key, '누른 채팅').toBeTruthy();
            await expect(list.locator(`[data-tbc-chat-key^="${key}"]`).first()).toBeInViewport({ timeout: 6000 });
        }).toPass();
    });

    test('탭을 바꾸면 보이는 채팅이 바뀐다', covers('tabPicker'), async ({ ext, open }) => {
        await ext.set({ collectTabPicker: 'on', collectTabs: [{ id: 'default', name: '' }, { id: 't2', name: '빈 탭' }] });
        const host = await open(type);
        await host.feed(3);
        const shown = () => host.rows.filter({ visible: true }).count();
        await expect.poll(shown).toBeGreaterThan(0);
        await host.page.getByRole('button', { name: '수집 창 탭' }).click();
        await host.page.getByRole('option', { name: '빈 탭' }).click();
        await expect.poll(shown).toBe(0);
        await host.page.getByRole('button', { name: '수집 창 탭' }).click();
        await host.page.getByRole('option').first().click();
        await expect.poll(shown).toBeGreaterThan(0);
    });

    test('캡처: 고른 채팅을 PNG로 받는다', covers('capture'), async ({ ext, open }) => {
        const host = await open(type);
        await host.feed(3);
        const popup = await ext.popup(host.page);
        await popup.getByRole('button', { name: '채팅 캡처 시작' }).click();
        await host.page.getByRole('button', { name: '전체 선택' }).click();
        await host.page.getByRole('button', { name: 'PNG 다운로드' }).click();
        await expect.poll(() => ext.evaluate(async () => {
            const [d] = await (globalThis as any).chrome.downloads.search({ limit: 1, orderBy: ['-startTime'] });
            return d ? { state: d.state, mime: d.mime, big: d.fileSize > 500 } : null;
        }), { timeout: 20_000 }).toEqual({ state: 'complete', mime: 'image/png', big: true });
    });

    test('맞는 채팅이 없는 필터로 바꾸면 새로고침 없이 수집을 멈춘다', covers('filter-live-update'), async ({ ext, open }) => {
        const host = await open(type);
        await host.feed(3);
        await expect.poll(() => host.rows.count()).toBeGreaterThan(0);
        await ext.set({ filter: [word('어디에도 없는 글자 zqzq', { platform: type })] });
        await host.page.waitForTimeout(LIVE ? 2000 : 500);
        const keys = () => host.rows.evaluateAll(els => els.map(e => e.getAttribute('data-tbc-chat-key')));
        const before = await keys();
        await host.feed(3);
        await host.page.waitForTimeout(500);
        expect((await keys()).filter(k => !before.includes(k))).toEqual([]);
    });

    test('팝업에서 수집 창을 비운다', covers('clear'), async ({ ext, open }) => {
        const host = await open(type);
        await host.feed(3);
        await expect.poll(() => host.rows.count()).toBeGreaterThan(0);
        // 비운 뒤 새로 올라온 채팅과 섞이지 않게 수집을 멈추고 본다
        await ext.set({ filter: [word('어디에도 없는 글자 zqzq', { platform: type })] });
        await host.page.waitForTimeout(LIVE ? 2000 : 500);
        const popup = await ext.popup(host.page);
        await popup.getByRole('button', { name: '수집 창 비우기' }).click();
        await popup.getByRole('alertdialog').getByRole('button', { name: '삭제' }).click();
        await expect(host.rows).toHaveCount(0);
    });

    test('플랫폼을 끄면 수집 창이 없고, 켜면 생긴다', covers('platformOff'), async ({ ext, open }) => {
        await ext.set({ disabledPlatforms: [type] });
        const host = await open(type, undefined, { wait: false });
        await expect(host.page.locator('html')).toHaveClass(/tbcv2-channel-off/);
        await expect(host.pane).toHaveCount(0);
        await ext.set({ disabledPlatforms: [] });
        await expect(host.pane).toBeVisible();
    });
});

test('치지직 수집 창의 순서가 원본 채팅창과 같다 @live', covers('collect:arrival-order'), async ({ ext, open }) => {
    await ext.set({ filter: [everything('chzzk')] });
    const host = await open('chzzk');
    const compared = new Set<string>();
    let past: Set<string> | undefined;
    // 실제 방송은 시각이 뒤집혀 오는 채팅이 섞여 있다. 여러 번 본다. 처음에 있던 것은 시각으로 자리를 찾은 지난 채팅일 수 있어 뺀다
    for (let i = 0; i < (LIVE ? 12 : 2); i++) {
        await host.feed(6);
        const { original, pane } = await host.page.evaluate(() => {
            const keys = (sel: string) => [...document.querySelectorAll<HTMLElement>(`${sel} [data-tbc-chat-key]`)].map(e => e.dataset.tbcChatKey!.split('_').slice(0, 2).join('_'));
            // 원본은 최신 줄이 앞이고, 수집 창은 드래그 선택 때문에 오래된 줄이 앞이다(selection.spec.ts)
            return { original: keys('#tbc-chzzk-chat-list-wrapper'), pane: keys('#tbc-clone__chzzkui').reverse() };
        });
        past ??= new Set(pane);
        const both = original.filter(k => pane.includes(k) && !past!.has(k));
        expect(pane.filter(k => both.includes(k))).toEqual(both);
        both.forEach(k => compared.add(k));
    }
    if (LIVE) console.log(`순서를 비교한 채팅 ${compared.size}개`);
    expect(compared.size, '비교한 채팅').toBeGreaterThan(LIVE ? 20 : 3);
});
