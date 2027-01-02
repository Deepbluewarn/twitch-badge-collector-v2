import { readFileSync } from 'fs';
import { LIVE, covers, everything, expect, test, word, type Ext, type Host, type Platform } from './harness';

/**
 * 수집 창과 원본 채팅창에서 되는 일. '@live'는 채팅 내용을 가리지 않고 써서 실제 방송에서도 그대로 돈다.
 * 설정은 저장소에 바로 넣는다. 설정 화면에서 바꾸는 일은 settings.spec.ts가 본다.
 */
const both: Platform[] = ['chzzk', 'twitch'];
const NAME = { chzzk: '치지직', twitch: '트위치' };
const top = async (l: { boundingBox(): Promise<{ y: number } | null> }) => (await l.boundingBox())!.y;

for (const type of both) test.describe(NAME[type], () => {
    test.beforeEach(async ({ ext }) => { await ext.set({ filter: [everything(type)] }); });
    const list = `#tbc-${type}-chat-list-wrapper`;

    test('새 채팅이 수집 창에 들어오고 원본에 표시가 붙는다 @live', covers('collect', 'marker'), async ({ ext, open }) => {
        const host = await open(type);
        const texts = await host.feed(4);
        expect(texts.length).toBeGreaterThanOrEqual(4);
        await expect.poll(() => host.rows.count()).toBeGreaterThanOrEqual(4);
        const marked = host.page.locator(`${list} .tbcv2-highlight`);
        await expect.poll(() => marked.count()).toBeGreaterThanOrEqual(1);
        // 끄면 그 뒤에 오는 채팅에는 표시하지 않는다
        await ext.set({ collectedChatMarker: 'off' });
        await host.page.waitForTimeout(500);
        const newest = await host.page.locator(`${list} [data-tbc-chat-key]`).evaluateAll((els, chzzk) => (chzzk ? els[0] : els.at(-1))?.getAttribute('data-tbc-chat-key'), type === 'chzzk');
        await host.feed(3);
        await host.page.waitForTimeout(800);
        const after = await host.page.locator(`${list} [data-tbc-chat-key]`).evaluateAll((els, [key, chzzk]) => {
            const i = els.findIndex(e => e.getAttribute('data-tbc-chat-key') === key);
            const fresh = i < 0 ? els : chzzk ? els.slice(0, i) : els.slice(i + 1);
            return [fresh.length > 0, fresh.some(e => e.classList.contains('tbcv2-highlight'))];
        }, [newest, type === 'chzzk'] as const);
        expect(after, '새 채팅이 있고 표시는 없다').toEqual([true, false]);
        await ext.used('collected');
        await ext.used(type);
    });

    test('위치를 아래쪽으로 바꾸면 수집 창과 원본이 자리를 바꾼다 @live', covers('position'), async ({ ext, open }) => {
        const host = await open(type);
        await expect(host.pane).toBeVisible();
        const original = host.page.locator(list);
        await expect.poll(async () => await top(host.root) < await top(original)).toBe(true);
        await ext.set({ position: 'down' });
        await expect.poll(async () => await top(host.root) > await top(original)).toBe(true);
    });

    test('구분선을 끌면 비율이 바뀌고 저장된다 @live', covers('ratio'), async ({ ext, open }) => {
        const host = await open(type);
        await expect(host.pane).toBeVisible();
        // 실제 방송은 위아래 배너에 따라 채팅창 높이가 바뀌므로 비율로 견준다
        const share = () => host.root.evaluate(e => e.getBoundingClientRect().height / e.parentElement!.getBoundingClientRect().height);
        // 실제 방송은 처음 몇 초 동안 배너와 광고가 들어오며 구분선이 움직인다. 2초 동안 그대로일 때까지 기다린다
        let last = '', since = Date.now();
        await expect.poll(async () => {
            const now = JSON.stringify([await host.handle.boundingBox(), await share()]);
            if (now !== last) { last = now; since = Date.now(); }
            return Date.now() - since;
        }, { intervals: [200] }).toBeGreaterThan(LIVE ? 2000 : 300);
        const before = await share();
        const h = (await host.handle.boundingBox())!;
        const { page } = host;
        await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
        await page.mouse.down();
        await page.mouse.move(h.x + h.width / 2, h.y + 150, { steps: 8 });
        await page.mouse.up();
        await expect.poll(async () => await share() - before).toBeGreaterThan(0.1);
        await expect.poll(() => ext.get('containerRatio')).not.toBe(30);
        const size = await share();
        await ext.used('resize');
        await page.reload();
        await expect(host.pane).toBeVisible();
        await expect.poll(async () => Math.abs(await share() - size)).toBeLessThan(0.05);
    });

    test('구분선을 광고(iframe) 위에서 놓아도 끌기가 끝나고 저장된다', covers('ratio'), async ({ ext, open }) => {
        const host = await open(type), { page } = host;
        await expect(host.pane).toBeVisible();
        const h = (await host.handle.boundingBox())!, x = h.x + h.width / 2, y = h.y + 150;
        await page.evaluate(([x, y]) => {
            const ad = document.createElement('iframe');
            ad.srcdoc = '광고';
            ad.style.cssText = `position:fixed;left:${x - 100}px;top:${y - 30}px;width:200px;height:60px;z-index:1000;border:0`;
            document.body.append(ad);
            return new Promise(r => ad.addEventListener('load', r, { once: true })).then(() => {});
        }, [x, y]);
        await page.mouse.move(x, h.y + h.height / 2);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 8 });
        await page.mouse.up();
        await expect.poll(() => ext.get('containerRatio')).not.toBe(30);
        // 버튼을 놓은 뒤에는 마우스를 따라가지 않는다
        const size = (await host.root.boundingBox())!.height;
        await page.mouse.move(x, h.y - 60, { steps: 4 });
        expect((await host.root.boundingBox())!.height).toBe(size);
    });

    // 트위치는 이 확장이 시각을 넣지 않는다
    if (type === 'chzzk') test('채팅 시각을 켜고 끈다 @live', covers('chatTime'), async ({ ext, open }) => {
        const host = await open(type);
        await expect(host.pane).toBeVisible();
        await host.feed(2);
        const time = host.rows.first().locator('.tbcv2-chat-time');
        await expect(time).toBeHidden();
        await ext.set({ chatTime: 'on' });
        await expect(time).toBeVisible();
        await expect(time).toHaveText(/\d{1,2}:\d{2}/);
        await ext.set({ chatTime: 'off' });
        await expect(time).toBeHidden();
    });

    test('최대 개수를 넘으면 오래된 채팅부터 지운다 @live', covers('maxChats'), async ({ ext, open }) => {
        await ext.set({ maximumNumberChats: 3 });
        const host = await open(type);
        const texts = await host.feed(6);
        await expect.poll(() => host.rows.count()).toBe(3);
        if (!LIVE) {
            const last = Math.max(...texts.map(t => Number(/(\d+)$/.exec(t)![1])));
            for (const n of [last, last - 1, last - 2]) await expect(host.rows.filter({ hasText: new RegExp(` ${n}$`) })).toHaveCount(1);
        }
    });

    test('최대 개수를 한 글자씩 입력해도 채팅이 지워지지 않는다', covers('maxChats'), async ({ ext, open }) => {
        // 저장된 채팅으로 되살아나 가려지지 않게 채팅 유지를 끈다
        await ext.set({ chatPersistence: 'off' });
        const host = await open(type);
        await host.feed(20);
        await expect(host.rows).toHaveCount(20);
        const page = await ext.settings();
        const box = page.getByRole('spinbutton', { name: '채팅 최대 개수' });
        await box.fill('');
        await box.pressSequentially('1000', { delay: 150 });
        await box.press('Enter');
        await expect.poll(async () => Number(await ext.get('maximumNumberChats'))).toBe(1000);
        await host.page.waitForTimeout(300);
        await expect(host.rows).toHaveCount(20);
    });

    test('위로 올리면 맨 아래로 버튼이 나오고 누르면 내려간다', covers('jumpBottom'), async ({ ext, open }) => {
        const host = await open(type);
        await host.feed(30);
        await expect(host.rows).toHaveCount(30);
        const away = () => host.pane.evaluate(e => getComputedStyle(e).flexDirection === 'column-reverse' ? Math.abs(e.scrollTop) : e.scrollHeight - e.clientHeight - e.scrollTop);
        await expect.poll(away).toBeLessThan(3);
        await host.pane.hover();
        await host.page.mouse.wheel(0, -200);
        const jump = host.page.locator('.tbcv2-jump');
        await expect(jump).toBeVisible();
        await expect.poll(away).toBeGreaterThan(50);
        // 올려 둔 동안 새 채팅이 와도 보던 자리를 지킨다
        await host.feed(2);
        expect(await away()).toBeGreaterThan(50);
        await jump.click();
        await expect.poll(away).toBeLessThan(3);
        await expect(jump).toHaveCount(0);
        await ext.used('jumpBottom');
        await ext.set({ jumpToBottomButton: 'off' });
        await host.pane.hover();
        await host.page.mouse.wheel(0, -200);
        await expect.poll(away).toBeGreaterThan(50);
        await expect(jump).toHaveCount(0);
    });

    test('맨 아래로 내려가는 중에 채팅이 올라와도 바닥까지 간다', covers('jumpBottom'), async ({ open }) => {
        const host = await open(type);
        await host.feed(40);
        await host.pane.hover();
        await host.page.mouse.wheel(0, -400);
        const jump = host.page.locator('.tbcv2-jump');
        await jump.click();
        for (let i = 0; i < 3; i++) { await host.page.waitForTimeout(60); await host.chat({ text: `도중 ${i}` }); }
        await expect(jump).toHaveCount(0);
    });

    test('수집 채팅을 누르면 원본 채팅으로 이동한다', covers('jumpToOriginal'), async ({ ext, open }) => {
        await ext.set({ filter: [word('사과', { platform: type })], jumpToOriginal: 'on' });
        const host = await open(type);
        await host.say('사과 여기');
        await host.feed(60);
        const target = host.original('사과 여기');
        await expect(target).not.toBeInViewport();
        await host.row('사과 여기').click();
        await expect(target).toBeInViewport({ timeout: 8000 });
    });
    test('원본 이동이 꺼져 있으면 눌러도 움직이지 않는다', async ({ ext, open }) => {
        await ext.set({ filter: [word('사과', { platform: type })] });
        const host = await open(type);
        await host.say('사과 여기');
        await host.feed(60);
        await host.row('사과 여기').click();
        await host.page.waitForTimeout(700);
        await expect(host.original('사과 여기')).not.toBeInViewport();
    });

    test('탭을 고르면 그 탭의 채팅만 보인다', covers('tabPicker', 'filter:tabs'), async ({ ext, open }) => {
        await ext.set({
            collectTabPicker: 'on', collectTabs: [{ id: 'default', name: '' }, { id: 't2', name: '과일' }],
            filter: [word('안녕', { platform: type }), word('사과', { platform: type, tabId: 't2' })],
        });
        const host = await open(type);
        await host.say('안녕 모두', '사과 하나');
        await expect(host.row('안녕 모두')).toBeVisible();
        await expect(host.row('사과 하나')).toBeHidden();
        await host.page.getByRole('button', { name: '수집 창 탭' }).click();
        await host.page.getByRole('option', { name: '과일' }).click();
        await expect(host.row('사과 하나')).toBeVisible();
        await expect(host.row('안녕 모두')).toBeHidden();
        await ext.used('tabSwitch');
        await ext.set({ collectTabPicker: 'off' });
        await expect(host.page.getByRole('button', { name: '수집 창 탭' })).toHaveCount(0);
    });

    // 2027-01-02: 탭 전환은 숨김 속성만 바꿔, 트위치는 바닥에 붙이는 감시가 불리지 않았다
    for (const up of [false, true]) test(`탭을 바꾸면 맨 아래에서 시작하고 새 채팅을 따라간다 (${up ? '위로 올린 채' : '맨 아래에서'})`, covers('tabPicker'), async ({ ext, open }) => {
        await ext.set({
            collectTabPicker: 'on', collectTabs: [{ id: 'default', name: '' }, { id: 't2', name: '과일' }],
            filter: [word('안녕', { platform: type }), word('사과', { platform: type, tabId: 't2' })],
        });
        const host = await open(type);
        const n = up ? 40 : 2;
        await host.say(...Array.from({ length: n }, (_, i) => `안녕 ${i}번`), ...Array.from({ length: 40 }, (_, i) => `사과 ${i}번`));
        await expect(host.row(`안녕 ${n - 1}번`)).toBeInViewport();
        await expect(host.row('사과 39번')).toHaveCount(1);
        if (up) {
            await host.page.evaluate(([id, chzzk]) => { const el = document.getElementById(id)!; el.scrollTop = chzzk ? -300 : el.scrollHeight - el.clientHeight - 300; }, [`tbc-clone__${type}ui`, type === 'chzzk'] as const);
            await expect(host.row(`안녕 ${n - 1}번`)).not.toBeInViewport();
        }
        await host.page.getByRole('button', { name: '수집 창 탭' }).click();
        await host.page.getByRole('option', { name: '과일' }).click();
        await expect(host.row('사과 39번')).toBeInViewport();
        await host.say('사과 새것');
        await expect(host.row('사과 새것')).toBeInViewport();
    });

    test('탭을 지우면 그 탭에만 걸렸던 채팅은 보이지 않고, 되돌리면 다시 보인다', covers('filter:tabs'), async ({ ext, open }) => {
        const tabs = [{ id: 'default', name: '' }, { id: 't2', name: '과일' }];
        const mine = word('안녕', { platform: type }), fruit = word('사과', { platform: type, tabId: 't2' });
        await ext.set({ collectTabs: tabs, filter: [mine, fruit], collectTabActive: 't2' });
        const host = await open(type);
        await host.say('안녕 모두', '사과 하나');
        await expect(host.row('사과 하나')).toBeVisible();
        await ext.set({ collectTabs: tabs.slice(0, 1), filter: [mine] });
        await expect(host.row('안녕 모두')).toBeVisible();
        await expect(host.row('사과 하나')).toBeHidden();
        await ext.set({ collectTabs: tabs, filter: [mine, fruit] });
        await expect(host.row('사과 하나')).toBeVisible();
    });

    // 2026-12-25 치지직은 시험하지 않는다. 선택자(.live_chatting_power_button__Ov3eJ)가 지금 치지직 번들 어디에도 없어
    // 실제로는 눌리지 않는다. 가짜 페이지에 그 class를 만들어 통과시키면 고장이 가려진다. 새 선택자를 찾으면 fixme를 뗀다
    (type === 'chzzk' ? test.fixme : test)('포인트 상자를 저절로 받는다', covers('pointBox'), async ({ ext, open }) => {
        const host = await open(type);
        await expect(host.pane).toBeVisible();
        const clicks = () => host.page.evaluate(() => (window as any).powerClicks ?? 0);
        await host.page.evaluate(() => (window as any).fake.power());
        await expect.poll(clicks).toBe(1);
        await ext.set({ pointBoxAuto: 'off' });
        await host.page.evaluate(() => (window as any).fake.power());
        await host.page.waitForTimeout(700);
        expect(await clicks()).toBe(1);
        // 다시 켜면 받는다. 꺼서 안 눌린 것이지 버튼을 못 본 것이 아니다
        await ext.set({ pointBoxAuto: 'on' });
        await host.page.evaluate(() => { document.querySelectorAll('.bCfhNy').forEach(e => e.remove()); (window as any).fake.power(); });
        await expect.poll(clicks).toBe(2);
    });

    test('간소화하면 입력창과 순위를 접고, 바를 누르면 편다 @live', covers('slimChat'), async ({ ext, open }) => {
        const host = await open(type);
        await expect(host.pane).toBeVisible();
        const input = host.page.locator(type === 'chzzk' ? 'aside#aside-chatting > :has(textarea, #send_chat_or_donate):not(:has([class*="_list_bottom_"]))' : '.chat-room__content > .chat-input');
        const opacity = () => input.evaluate(e => getComputedStyle(e).opacity);
        expect(await opacity()).toBe('1');
        await ext.set({ slimChat: 'on' });
        const bar = host.page.locator('#tbc-slim-input');
        await expect(bar).toBeVisible();
        await expect.poll(opacity).toBe('0');
        if (!LIVE) await expect(host.page.locator(type === 'chzzk' ? '[class*="_ranking_button_"]' : '[data-testid^="leaderboard-"]')).toBeHidden();
        await bar.click();
        await expect.poll(opacity).toBe('1');
        // 여닫은 상태를 기억한다
        await host.page.reload();
        await expect(bar).toHaveAttribute('aria-expanded', 'true');
        await ext.set({ slimChat: 'off' });
        await expect(bar).toHaveCount(0);
        await expect.poll(opacity).toBe('1');
    });
    test('간소화하면 위쪽 카드를 접고, 바를 누르면 편다', covers('slimChat:cards'), async ({ ext, open }) => {
        await ext.set({ slimChat: 'on' });
        const host = await open(type, type === 'chzzk' ? `/live/${'c'.repeat(32)}?cards` : undefined);
        const bar = host.page.locator('#tbc-slim-cards');
        const card = host.page.locator(type === 'chzzk' ? '._card_1' : '.community-highlight');
        await expect(bar).toContainText(type === 'chzzk' ? '승부예측' : '이벤트');
        await expect(card).toBeHidden();
        if (type === 'chzzk') await expect(host.page.locator('._pin_1')).toBeVisible();
        await bar.click();
        await expect(card).toBeVisible();
    });

    test('캡처: 이미지가 화면과 같고, 저장하는 동안 수집 창이 그대로다', covers('capture'), async ({ ext, open }) => {
        await ext.set({ filter: [everything(type)] });
        const host = await open(type);
        const smile = { smile: 'https://ssl.pstatic.net/emoji.png' };
        await host.feed(3);
        if (type === 'chzzk') {
            await host.chat({ text: '웃음 {:smile:}{:smile:}', emojis: smile });
            await host.chat({ text: '후원합니다', type: 10, amount: 1000 });
        }
        const n = type === 'chzzk' ? 5 : 3;
        await expect(host.rows).toHaveCount(n);
        const list = host.page.locator(`#tbc-clone__${type}ui`);
        const popup = await ext.popup(host.page);
        await popup.getByRole('button', { name: '채팅 캡처 시작' }).click();
        await host.page.getByRole('button', { name: '전체 선택' }).click();
        await list.evaluate(el => {
            const w = window as any;
            w.touched = [];
            new MutationObserver(ms => ms.forEach(m => { if ((m.target as Element).closest('[data-tbc-chat-key]') || m.target === el) w.touched.push(m.attributeName); }))
                .observe(el, { attributes: true, attributeFilter: ['style', 'src'], subtree: true });
        });
        await host.page.getByRole('button', { name: 'PNG 다운로드' }).click();
        await host.chat({ text: '저장 중에 온 채팅' });
        await expect(host.row('저장 중에 온 채팅')).toHaveCount(1);
        const file = async () => ext.evaluate(async () => {
            const [d] = await (globalThis as any).chrome.downloads.search({ limit: 1, orderBy: ['-startTime'] });
            return d?.state === 'complete' ? d.filename as string : '';
        });
        await expect.poll(file, { timeout: 10000 }).not.toBe('');
        const png = readFileSync(await file()).toString('base64');
        expect(await host.page.evaluate(() => (window as any).touched)).not.toContain('src');
        expect(await host.page.evaluate(() => (window as any).touched.length)).toBeLessThanOrEqual(1); // 선택 막대가 사라지며 목록 높이만 돌아온다
        await expect(host.page.locator('.tbcv2-capture-mode')).toHaveCount(0);
        await host.page.mouse.move(0, 0);
        // 줄마다 화면을 찍어 이미지의 같은 자리와 견준다. 따로 합성되는 층에 두어 글자에 LCD 색 번짐이 없게 한다
        await list.evaluate(el => { el.style.willChange = 'opacity'; });
        const top = await host.rows.first().evaluate(e => e.getBoundingClientRect().top - (e.parentElement!.getBoundingClientRect().top));
        for (let i = 0; i < n; i++) {
            const row = host.rows.nth(i);
            await row.scrollIntoViewIfNeeded();
            const at = await row.evaluate((e, first) => { const f = document.querySelectorAll(first)[0].getBoundingClientRect(), r = e.getBoundingClientRect(); return { y: r.top - f.top, x: r.left - e.closest('[id^="tbc-clone__"]')!.getBoundingClientRect().left }; }, `#tbc-clone__${type}ui [data-tbc-chat-key]`);
            const shot = (await row.screenshot()).toString('base64');
            const diff = await host.page.evaluate(async ([a, b, y, x]) => {
                const load = async (d: string) => { const im = new Image(); im.src = `data:image/png;base64,${d}`; await im.decode(); return im; };
                const [real, png] = [await load(a as string), await load(b as string)];
                const px = (im: HTMLImageElement, sx: number, sy: number) => { const c = document.createElement('canvas'); c.width = real.width; c.height = real.height; const g = c.getContext('2d')!; g.drawImage(im, -sx, -sy); return g.getImageData(0, 0, c.width, c.height).data; };
                // 줄의 소수점 자리 때문에 1px까지는 밀릴 수 있다
                const light = (d: Uint8ClampedArray, k: number) => (d[k] + d[k + 1] + d[k + 2]) / 3;
                const p = px(real, 0, 0);
                let best = 1;
                for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
                    const q = px(png, (x as number) + dx, (y as number) + dy);
                    let bad = 0;
                    for (let k = 0; k < p.length; k += 4) if (Math.abs(light(p, k) - light(q, k)) > 40) bad++;
                    best = Math.min(best, bad / (p.length / 4));
                }
                return best;
            }, [shot, png, Math.round(at.y + top), Math.round(at.x)] as const);
            expect(diff, `${i}번째 줄`).toBeLessThan(0.01);
        }
    });

    test('캡처: 정한 채팅 수마다 이미지를 나눈다', covers('captureSize'), async ({ ext, open }) => {
        await ext.set({ filter: [everything(type)] });
        const host = await open(type);
        await host.feed(5);
        await expect(host.rows).toHaveCount(5);
        const save = async () => {
            const before = await files();
            await (await ext.popup(host.page)).getByRole('button', { name: '채팅 캡처 시작' }).click();
            await host.page.getByRole('button', { name: '전체 선택' }).click();
            await host.page.getByRole('button', { name: 'PNG 다운로드' }).click();
            await expect(host.page.locator('.tbcv2-capture-mode')).toHaveCount(0);
            return (await files()) - before;
        };
        const files = () => ext.evaluate(async () => (await (globalThis as any).chrome.downloads.search({})).length as number);
        expect(await save()).toBe(1);
        await ext.set({ captureChatsPerImage: 2 });
        expect(await save()).toBe(3);
    });

    test('캡처: 고른 채팅을 PNG로 받는다', covers('capture'), async ({ ext, open }) => {
        const host = await open(type);
        await host.feed(4);
        await expect(host.rows).toHaveCount(4);
        const popup = await ext.popup(host.page);
        await popup.getByRole('button', { name: '채팅 캡처 시작' }).click();
        const save = host.page.getByRole('button', { name: 'PNG 다운로드' });
        await expect(save).toBeDisabled();
        await host.rows.nth(0).click();
        await host.rows.nth(2).click({ modifiers: ['Shift'] });
        await expect(host.page.getByText('3개 선택됨')).toBeVisible();
        await host.page.getByRole('button', { name: '전체 선택' }).click();
        await expect(host.page.getByText('4개 선택됨')).toBeVisible();
        await save.click();
        await ext.used('capture');
        const file = await expect.poll(async () => ext.evaluate(async () => {
            const [d] = await (globalThis as any).chrome.downloads.search({ limit: 1, orderBy: ['-startTime'] });
            return d ? { state: d.state, mime: d.mime, big: d.fileSize > 500 } : null;
        }), { timeout: 10000 }).toMatchObject({ state: 'complete', mime: 'image/png', big: true });
        void file;
    });

    test('채널을 끄면 확장이 없던 모습이 되고, 켜면 다시 수집한다 @live', covers('channelOff'), async ({ ext, open }) => {
        const host = await open(type);
        await expect(host.pane).toBeVisible();
        await host.feed(2);
        const id = new URL(host.page.url()).pathname.split('/')[type === 'chzzk' ? 2 : 1];
        await ext.set({ disabledChannels: { [`${type}:${id}`]: { name: '시험', at: 1 } } });
        await expect(host.pane).toHaveCount(0);
        await expect(host.page.locator('.tbcv2-highlight')).toHaveCount(0);
        await expect(host.page.locator('html')).toHaveClass(/tbcv2-channel-off/);
        await expect.poll(() => ext.evaluate(async () => (globalThis as any).chrome.storage.session?.get(null)).then(() => true)).toBe(true);
        await ext.set({ disabledChannels: {} });
        await expect(host.pane).toBeVisible();
        await host.feed(2);
        await expect.poll(() => host.rows.count()).toBeGreaterThan(0);
    });
    test('플랫폼을 끄면 수집 창이 없다', covers('platformOff'), async ({ ext, open }) => {
        await ext.set({ disabledPlatforms: [type] });
        const host = await open(type, undefined, { wait: false });
        await expect(host.page.locator('html')).toHaveClass(/tbcv2-channel-off/);
        await expect(host.pane).toHaveCount(0);
        await ext.set({ disabledPlatforms: [] });
        await expect(host.pane).toBeVisible();
    });
    test('필터를 바꾸면 새로고침 없이 바로 적용한다', covers('filter-live-update'), async ({ ext, open }) => {
        await ext.set({ filter: [word('사과', { platform: type })] });
        const host = await open(type);
        await host.say('배 하나', '사과 하나');
        await host.expectOnly(['사과 하나'], ['배 하나']);
        await ext.set({ filter: [word('배', { platform: type })] });
        await host.page.waitForTimeout(300);
        await host.say('사과 둘', '배 둘');
        await host.expectOnly(['배 둘'], ['사과 둘']);
    });
});

test.describe('간소화가 접는 치지직 카드', () => {
    for (const [card, id, name] of [['vs', 'slimChatPrediction', '승부예측'], ['mission', 'slimChatMission', '미션'], ['party', 'slimChatParty', '파티 후원'], ['broadcast', 'slimChatBroadcast', '중계 정보'], ['fever', 'slimChatFever', '피버타임'], ['board', 'slimChatBoard', '후원 보드']]) {
        test(name, covers('slimChat:cards'), async ({ ext, open }) => {
            await ext.set({ slimChat: 'on' });
            const { page } = await open('chzzk', `/live/${'c'.repeat(32)}?cards=${card}`);
            await expect(page.locator('#tbc-slim-cards')).toContainText(name);
            await expect(page.locator('._card_1')).toBeHidden();
            await page.locator('#tbc-slim-cards').click();
            await expect(page.locator('._card_1')).toBeVisible();
        });
    }
});

test.describe('치지직만 있는 기능', () => {
    test.beforeEach(async ({ ext }) => { await ext.set({ filter: [everything()] }); });

    test('새로고침해도 수집한 채팅이 남는다 @live', covers('persistence'), async ({ ext, open }) => {
        const host = await open();
        await expect(host.pane).toBeVisible();
        await host.feed(4);
        await expect.poll(() => host.rows.count()).toBeGreaterThanOrEqual(4);
        const id = new URL(host.page.url()).pathname.split('/')[2];
        await expect.poll(async () => JSON.stringify(await ext.evaluate(() => (globalThis as any).chrome.storage.local.get(null))).includes(`chatHistory:chzzk:${id}`)).toBe(true);
        const keys = () => host.rows.evaluateAll(els => els.map(e => e.getAttribute('data-tbc-chat-key')!.split('_').slice(0, 2).join('_')));
        await host.page.waitForTimeout(1500);
        const before = await keys();
        await host.page.reload();
        await expect.poll(async () => { const now = await keys(); return before.filter(k => now.includes(k)).length; }).toBeGreaterThanOrEqual(LIVE ? 3 : 4);
    });

    test('같은 밀리초에 올라온 다른 사람의 채팅도 수집한다', covers('collect'), async ({ open }) => {
        const host = await open();
        const time = Date.now();
        await host.chat({ uid: 'a'.repeat(32), nick: '하나', text: '동시에 하나', time });
        await host.chat({ uid: 'b'.repeat(32), nick: '둘', text: '동시에 둘', time });
        await expect(host.row('동시에 하나')).toHaveCount(1);
        await expect(host.row('동시에 둘')).toHaveCount(1);
    });

    test('채팅 유지를 끄면 새로고침할 때 비어 있다', covers('persistence'), async ({ ext, open }) => {
        const host = await open();
        await host.feed(4);
        await expect.poll(async () => JSON.stringify(await ext.evaluate(() => (globalThis as any).chrome.storage.local.get(null))).includes('chatHistory:chzzk:')).toBe(true);
        await ext.set({ chatPersistence: 'off' });
        // 저장해 둔 채팅도 지운다
        await expect.poll(async () => JSON.stringify(await ext.evaluate(() => (globalThis as any).chrome.storage.local.get(null))).includes('chatHistory:chzzk:')).toBe(false);
        await host.page.reload();
        await expect(host.pane).toBeVisible();
        await host.say('새 채팅');
        await host.expectOnly(['새 채팅'], []);
        await expect(host.rows).toHaveCount(1);
    });

    test('팝오버: 아이콘을 눌러 열고, 새 채팅 표시가 붙고, 배경색을 따른다 @live', covers('floating', 'floating:color'), async ({ ext, open }) => {
        await ext.set({ displayMode: 'floating', floatingBgColor: '#112233' });
        const host = await open();
        const bar = host.page.locator('.tbcv2-float-bar'), pop = host.page.locator('.tbcv2-float-pop');
        // 수집한 채팅이 있을 때부터 나온다
        await host.feed(3);
        await expect(bar).toBeVisible();
        await expect(pop).toBeHidden();
        await expect(host.page.locator('.tbcv2-float-unread')).toBeVisible();
        await bar.click();
        await expect(pop).toBeVisible();
        await expect.poll(() => host.rows.count()).toBeGreaterThanOrEqual(3);
        await expect.poll(() => pop.evaluate(e => [e, ...e.querySelectorAll('*')].some(x => getComputedStyle(x).backgroundColor === 'rgb(17, 34, 51)'))).toBe(true);
        await host.page.locator('.tbcv2-float-close').click();
        await expect(pop).toBeHidden();
    });

    test('채팅창을 왼쪽으로 옮긴다 @live', covers('chatSide'), async ({ ext, open }) => {
        const host = await open();
        await expect(host.pane).toBeVisible();
        const chat = host.page.locator('aside#aside-chatting');
        const x = async () => (await chat.boundingBox())!.x;
        const right = await x();
        await ext.set({ chzzkChatSide: 'left' });
        await expect.poll(x).toBeLessThan(right - 300);
        await ext.set({ chzzkChatSide: 'right' });
        await expect.poll(x).toBe(right);
    });

    test('채팅창 가장자리를 끌어 폭을 바꾸고, 새로고침해도 그대로다 @live', covers('chatWidth'), async ({ ext, open }) => {
        await ext.set({ chzzkChatResize: 'on' });
        const host = await open(), { page } = host;
        await expect(host.pane).toBeVisible();
        const chat = page.locator('aside#aside-chatting'), grip = page.locator('#tbc-chat-width-handle');
        const box = async () => (await chat.boundingBox())!;
        const width = async () => Math.round((await box()).width);
        const video = async () => (await page.locator('video').first().boundingBox())!.width;
        const pull = async (dx: number) => {
            const g = (await grip.boundingBox())!, x = g.x + g.width / 2, y = g.y + 300;
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + dx, y, { steps: 8 });
            await page.mouse.up();
        };
        await expect(grip).toBeAttached();
        const base = await width(), wide = await video();
        await pull(-120);
        await expect.poll(width).toBe(base + 120);
        await expect.poll(() => ext.get('chzzkChatWidth')).toBe(base + 120);
        // 영상이 그만큼 줄고 화면 밖으로 넘치지 않는다. 수집 창도 같이 넓어진다
        if (LIVE) await expect.poll(video).toBeLessThan(wide - 80);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await expect.poll(async () => Math.round((await host.root.boundingBox())!.width)).toBeGreaterThan(base + 90);

        await page.reload();
        await expect(host.pane).toBeVisible();
        await expect.poll(width).toBe(base + 120);

        // 채팅창이 왼쪽이면 반대쪽 가장자리를 끈다
        await ext.set({ chzzkChatSide: 'left' });
        await expect.poll(async () => { const [g, c] = [(await grip.boundingBox())!, await box()]; return Math.round(g.x - (c.x + c.width)); }).toBe(0);
        await pull(40);
        await expect.poll(width).toBe(base + 160);
        await ext.set({ chzzkChatSide: 'right' });

        // 보는 중에 비활성화하면 기본 폭으로, 다시 활성화하면 저장한 폭으로
        await ext.set({ chzzkChatResize: 'off' });
        await expect.poll(width).toBe(base);
        await expect(grip).toHaveCount(0);
        await ext.set({ chzzkChatResize: 'on' });
        await expect.poll(width).toBe(base + 160);

        // 두 번 누르면 치지직 기본 폭
        await expect.poll(async () => { const [g, c] = [(await grip.boundingBox())!, await box()]; return Math.round(g.x + g.width - c.x); }).toBe(0);
        await grip.dblclick({ position: { x: 3, y: 300 } });
        await expect.poll(width).toBe(base);
        await expect.poll(() => ext.get('chzzkChatWidth')).toBeUndefined();
    });

    test('바꾼 폭은 다시보기에도 적용되고, 꺼진 채널과 창으로 띄운 채팅에는 적용되지 않는다', covers('chatWidth'), async ({ ext, open }) => {
        await ext.set({ chzzkChatWidth: 500 });
        const host = await open(), { page } = host;
        // 설치 때의 값은 비활성화. 손잡이도 폭도 없다
        await expect(host.pane).toBeVisible();
        await page.waitForTimeout(1200);
        await expect(page.locator('#tbc-chat-width-handle')).toHaveCount(0);
        expect(Math.round((await page.locator('aside#aside-chatting').boundingBox())!.width)).toBe(353);
        await ext.set({ chzzkChatResize: 'on' });
        await expect(host.pane).toBeVisible();
        const chat = page.locator('aside#aside-chatting'), grip = page.locator('#tbc-chat-width-handle');
        const width = async () => Math.round((await chat.boundingBox())!.width);
        await expect.poll(width).toBe(500);
        // 좁은 창에서는 절반까지만
        await page.setViewportSize({ width: 900, height: 800 });
        await expect.poll(width).toBe(450);
        await page.setViewportSize({ width: 1280, height: 800 });
        await expect.poll(width).toBe(500);
        // 2026-12-31 실제 창 채팅의 class
        await chat.evaluate(e => e.classList.add('_is_popup_chat_nu1j9_13'));
        await expect.poll(width).toBe(353);
        await expect(grip).toBeHidden();
        await chat.evaluate(e => e.classList.remove('_is_popup_chat_nu1j9_13'));
        await expect.poll(width).toBe(500);
        await ext.set({ disabledPlatforms: ['chzzk'] });
        await expect.poll(width).toBe(353);
        await expect(grip).toBeHidden();
        await ext.set({ disabledPlatforms: [] });
        await expect.poll(width).toBe(500);

        const vod = await open('chzzk', '/video/1');
        await expect.poll(async () => Math.round((await vod.page.locator('aside#vod-aside').boundingBox())!.width)).toBe(500);
        await expect(vod.page.locator('#tbc-chat-width-handle')).toHaveCount(1);
    });

    test('스크램블: 원본 닉네임을 가명으로 보이고 배지를 숨긴다 @live', covers('scramble'), async ({ ext, open }) => {
        const host = await open();
        await expect(host.pane).toBeVisible();
        if (LIVE) await host.feed(3);
        else await host.chat({ nick: '진짜이름', badges: ['https://ssl.pstatic.net/b.png'], text: '가명 시험' });
        await ext.set({ chzzkScramble: 'on' });
        const nick = host.page.locator('#tbc-chzzk-chat-list-wrapper [data-tbc-alias]').first();
        await expect(nick).toBeAttached();
        const alias = await nick.getAttribute('data-tbc-alias');
        expect(alias).toMatch(/\S+ \S+/);
        if (!LIVE) {
            await expect(host.original('가명 시험').locator('img').first()).toBeHidden();
            // 수집 창에는 진짜 닉네임이 보인다
            await expect(host.row('진짜이름')).toHaveCount(1);
        }
        await expect.poll(() => nick.evaluate(e => (getComputedStyle(e, '::before').content + getComputedStyle(e, '::after').content).includes(e.getAttribute('data-tbc-alias')!) || e.textContent!.includes(e.getAttribute('data-tbc-alias')!))).toBe(true);
        await ext.set({ chzzkScramble: 'off' });
        await expect(host.page.locator('html[data-tbc-scramble]')).toHaveCount(0);
    });

    test('프로필 창에서 ID를 복사한다 @live', covers('copyId'), async ({ ext, open }) => {
        const host = await open();
        await expect(host.pane).toBeVisible();
        if (LIVE) await host.feed(2); else await host.chat({ uid: 'e'.repeat(32), text: '프로필' });
        const nick = () => host.page.locator('#tbc-chzzk-chat-list-wrapper [data-tbc-chat-key]:not([data-tbc-chat-key=""]) [class*="_chatting_message_"] > button[aria-haspopup="true"]').first();
        const copy = host.page.locator('.tbcv2-profile-action');
        // 실제 방송은 채팅이 계속 밀려 누르는 순간 줄이 바뀔 수 있다
        await expect(async () => { if (!await copy.isVisible()) await nick().click({ timeout: 3000 }); await expect(copy).toBeVisible({ timeout: 3000 }); }).toPass({ timeout: LIVE ? 40000 : 8000 });
        const id = await copy.getAttribute('title');
        expect(id).toMatch(/^[0-9a-f]{32}$/);
        await copy.click();
        await expect(copy).toContainText('복사됨');
        expect(await host.page.evaluate(() => navigator.clipboard.readText())).toBe(id);
        await ext.used('copyId');
        await ext.set({ chzzkProfileCopyId: 'off' });
        await expect(copy).toHaveCount(0);
    });

    test('고정 메시지에 가려지지 않게 비킨다', covers('clearOverlay'), async ({ ext, open }) => {
        const host = await open('chzzk', `/live/${'c'.repeat(32)}?cards`);
        await host.feed(12);
        const overlap = async () => {
            const fixed = (await host.page.locator('._fixed_1li40_60').boundingBox())!;
            return fixed.y + fixed.height - (await host.pane.boundingBox())!.y;
        };
        expect(await overlap()).toBeGreaterThan(40);
        await ext.set({ chzzkClearFixedOverlay: 'on' });
        await expect.poll(overlap).toBeLessThanOrEqual(1);
        await ext.set({ chzzkClearFixedOverlay: 'off' });
        await expect.poll(overlap).toBeGreaterThan(40);
    });

    test('전체 화면에서 채팅창을 접어도 수집이 이어진다', covers('fullscreen'), async ({ open }) => {
        const host = await open();
        await host.say('접기 전');
        await expect(host.row('접기 전')).toHaveCount(1);
        await host.page.evaluate(async () => {
            const b = document.createElement('button'); b.id = 'fs'; b.style.cssText = 'position:fixed;top:0;left:0;z-index:99'; b.textContent = '전체 화면';
            b.onclick = () => document.documentElement.requestFullscreen();
            document.body.append(b);
        });
        await host.page.locator('#fs').click();
        const aside = host.page.locator('aside#aside-chatting');
        await aside.evaluate(e => e.classList.add('_is_folded_9'));
        await expect.poll(() => aside.evaluate(e => getComputedStyle(e).display)).toBe('flex');
        await expect.poll(() => aside.evaluate(e => getComputedStyle(e).visibility)).toBe('hidden');
        await host.say('접은 뒤');
        await expect(host.row('접은 뒤')).toHaveCount(1);
        await host.page.evaluate(() => document.exitFullscreen());
        await expect.poll(() => aside.evaluate(e => (e as HTMLElement).style.visibility)).toBe('');
    });

    test('탭이 가려져도 페이지는 보이는 것으로 안다', covers('visibility'), async ({ open }) => {
        // 브라우저가 숨김이라고 답하는 상태를 만들어 둔다
        const host = await open('chzzk', undefined, { init: `for (const [k, v] of [['hidden', true], ['visibilityState', 'hidden']]) Object.defineProperty(Document.prototype, k, { get: () => v, configurable: true })` });
        expect(await host.page.evaluate(() => [document.hidden, document.visibilityState])).toEqual([false, 'visible']);
    });

    test('필터 색과 탭 색이 수집 표시에 쓰인다', covers('filter:list', 'marker:color'), async ({ ext, open }) => {
        await ext.set({ collectTabs: [{ id: 'default', name: '' }, { id: 't2', name: '과일', color: '#00FF00' }], filter: [word('사과', { markerColor: '#FF0000' }), word('배', { tabId: 't2', markerColor: '#0000FF' })] });
        const host = await open();
        await host.say('사과', '배');
        const color = (t: string) => host.original(t).first().evaluate(e => (e as HTMLElement).style.getPropertyValue('--tbc-marker-color').toUpperCase());
        await expect.poll(() => color('사과')).toBe('#FF0000');
        await expect.poll(() => color('배')).toBe('#00FF00');
    });

    test('채팅 스타일 템플릿으로 그린다 @live', covers('template'), async ({ ext, open }) => {
        await ext.set({ chzzkCustomTemplate: 'on' });
        const host = await open();
        await expect(host.pane).toBeVisible();
        await host.feed(3);
        await expect.poll(() => host.pane.locator('.tbc-chat').count()).toBeGreaterThanOrEqual(3);
        await expect(host.pane).toHaveClass(/tbc-styled/);
    });
});

/** 업데이트의 빈틈처럼 확장이 꺼진 동안. 수집 창에서 할 수 있는 조작을 모두 해도 채팅이 남아 있어야 한다 */
async function disconnect(ext: Ext, host: Host) {
    const manage = await ext.ctx.newPage();
    await manage.goto('chrome://extensions');
    await manage.evaluate(id => (globalThis as any).chrome.management.setEnabled(id, false), ext.id);
    await host.page.bringToFront();
}
test('원본 이동을 켜고 채팅에 마우스를 올려도 후원 카드의 색이 남는다', covers('jumpToOriginal'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], jumpToOriginal: 'on' });
    const host = await open('chzzk');
    // 원본이 없어 확장이 직접 그리는 카드
    await host.chat({ type: 10, amount: 1000, text: '후원합니다', native: false });
    const row = host.row('후원합니다');
    const paint = () => row.evaluate(e => { const s = getComputedStyle(e); return { color: s.backgroundColor, image: s.backgroundImage }; });
    await expect(row).toBeVisible();
    await host.page.mouse.move(0, 0);
    expect(await paint()).toEqual({ color: 'rgb(87, 79, 168)', image: 'none' });
    await row.hover();
    await expect.poll(async () => (await paint()).image).toContain('linear-gradient');
    expect((await paint()).color).toBe('rgb(87, 79, 168)');
});

const SOCKET = [['소켓 켬', '1'], ['소켓 끔', '0']] as const;
/** 끊긴 뒤 6초가 지나면 확장이 스스로 창을 걷는다. 그 안에 끝나게 조작을 나눈다 */
const kept = async (host: Host, n: number, what: string) => { await host.page.waitForTimeout(150); await expect(host.rows, what).toHaveCount(n, { timeout: 500 }); };
for (const [name, on] of SOCKET) test.describe(`확장과 연결이 끊긴 동안 (${name})`, () => {
    const init = `try { localStorage.setItem('tbc:socket-render','${on}') } catch {}`;
    test('마우스, 스크롤, 맨 아래로, 새 채팅에도 채팅이 남는다', covers('pane:disconnected'), async ({ ext, open }) => {
        await ext.set({ filter: [everything()], jumpToOriginal: 'on' });
        const host = await open('chzzk', undefined, { init });
        await host.feed(30);
        await expect(host.rows).toHaveCount(30);
        await disconnect(ext, host);
        await host.pane.hover();
        await kept(host, 30, '마우스 올리기');
        await host.page.mouse.wheel(0, -300);
        await kept(host, 30, '스크롤');
        await host.root.locator('.tbcv2-jump').click({ timeout: 1000 });
        await kept(host, 30, '맨 아래로');
        await host.rows.last().click({ timeout: 1000 });
        await kept(host, 30, '채팅 누르기');
        await host.chat({ text: '끊긴 뒤의 채팅' });
        await kept(host, 30, '새 채팅');
    });
    test('구분선을 끌고 탭을 바꿔도 채팅이 남는다', covers('pane:disconnected'), async ({ ext, open }) => {
        await ext.set({ filter: [everything()], collectTabs: [{ id: 'default', name: '' }, { id: 't2', name: '둘째' }], collectTabPicker: 'on' });
        const host = await open('chzzk', undefined, { init });
        const { page } = host;
        await host.feed(30);
        await expect(host.rows).toHaveCount(30);
        await disconnect(ext, host);
        const box = (await host.handle.boundingBox())!;
        await page.mouse.move(box.x + 40, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + 40, box.y + 60, { steps: 4 });
        await page.mouse.up();
        await kept(host, 30, '구분선 끌기');
        const picker = page.getByRole('button', { name: '수집 창 탭' });
        await picker.click({ timeout: 1000 });
        await kept(host, 30, '탭 목록 열기');
        await page.getByRole('option', { name: '둘째' }).click({ timeout: 1000 });
        await kept(host, 30, '탭 바꾸기');
    });
});
test('확장과 연결이 끊긴 동안 방송을 옮겨도 수집 창이 내려가지 않는다', covers('pane:disconnected'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.feed(5);
    await expect(host.rows).toHaveCount(5);
    await disconnect(ext, host);
    // 주소만 바꾼다. 가짜 페이지를 다시 그리면 우리 창도 함께 지워져 무엇 때문에 사라졌는지 알 수 없다
    await host.page.evaluate(id => history.pushState({}, '', `/live/${id}`), 'b'.repeat(32));
    await host.page.evaluate(() => window.dispatchEvent(new CustomEvent('tbc-channel-changed')));
    await host.page.waitForTimeout(500);
    await expect(host.page.locator('#chzzk-container .tbcv2-local')).toHaveCount(1, { timeout: 500 });
});
test('확장과 연결이 끊긴 동안 팝오버를 닫고 열어도 채팅이 남는다', covers('pane:disconnected'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], displayMode: 'floating' });
    const host = await open();
    const bar = host.page.locator('.tbcv2-float-bar'), pop = host.page.locator('.tbcv2-float-pop');
    await host.feed(10);
    await bar.click();
    await expect(pop).toBeVisible();
    await expect(host.rows).toHaveCount(10);
    await disconnect(ext, host);
    await host.page.locator('.tbcv2-float-close').click({ timeout: 1000 });
    await expect(pop).toBeHidden({ timeout: 1000 });
    await bar.click({ timeout: 1000 });
    await expect(pop).toBeVisible({ timeout: 1000 });
    await kept(host, 10, '팝오버 닫고 열기');
});
