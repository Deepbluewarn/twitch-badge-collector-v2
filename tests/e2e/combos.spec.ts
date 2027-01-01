import { COMBOS, comboName, livePair, type Combo } from './combos';
import { LIVE, LIVE_CHANNEL, covers, everything, expect, filter, test, word, type Ext, type Host } from './harness';
import { OTHER_CHANNEL } from './hosts/chzzk';

/**
 * 설정을 섞어 켠 채 이어서 쓴다. 하나씩은 되는데 함께 켜면 고장 나는 것을 찾는다.
 *  - 조합: combos.ts가 고른 목록마다 같은 순서로 조작한다
 *  - 시나리오: 이용 통계에서 많이 쓰는 설정과 순서 (2026-12-28)
 * 매번 보는 것: 채팅이 빠지거나 겹치지 않고 순서가 맞다, 수집 창은 하나이고 화면 안에 있다, 예외가 없다(harness)
 */
const FLOAT = '#tbc-floating-chzzk';
const TABS = { collectTabs: [{ id: 'default', name: '' }, { id: 't2', name: '과일' }] };

/** 번호가 붙은 채팅을 from부터 to까지 gap ms 간격으로 올린다 */
const count = (host: Host, from: number, to: number, gap = 10) => host.page.evaluate(async ([a, b, ms]) => {
    for (let i = a; i <= b; i++) {
        (window as any).fake.chat({ text: `번호${i}번`, uid: String(i).padStart(32, '0'), nick: `시청자${i}`, login: `viewer${i}` });
        await new Promise(r => setTimeout(r, ms));
    }
}, [from, to, gap] as const);
/** 수집 창에 보이는 번호. 화면 위에서부터(오래된 것부터) */
const numbers = (host: Host) => host.rows.evaluateAll(els => els.map(e => ({ y: e.getBoundingClientRect(), n: Number(/번호(\d+)번/.exec(e.textContent ?? '')?.[1]) }))
    .filter(r => r.n && r.y.height > 0).sort((a, b) => a.y.top - b.y.top).map(r => r.n));
/** 이 채팅까지 저장됐다. 저장은 2초에 한 번이라 그 전에 새로고침하면 빠진다 */
const saved = (ext: Ext, text: string) => expect.poll(async () => JSON.stringify(await ext.evaluate(async () => Object.entries(await (globalThis as any).chrome.storage.local.get(null)).filter(([k]) => k.startsWith('chatHistory:')))).includes(text), { message: `${text}까지 저장` }).toBe(true);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** 빠짐, 겹침, 순서를 한 번에 본다 */
const complete = (host: Host, from: number, to: number, when: string) => expect.poll(async () => {
    const got = await numbers(host), want = range(from, to);
    return { 빠짐: want.filter(n => !got.includes(n)), 겹침: got.filter((n, i) => got.indexOf(n) !== i), 더있음: got.filter(n => !want.includes(n)), 순서: got.every((n, i) => !i || got[i - 1] <= n) };
}, { message: `${when}: 채팅이 빠짐없이 순서대로` }).toEqual({ 빠짐: [], 겹침: [], 더있음: [], 순서: true });

async function openPopover(host: Host) {
    const pop = host.page.locator('.tbcv2-float-pop');
    if (await pop.isVisible()) return;
    await host.page.locator('.tbcv2-float-bar').click();
    await expect(pop).toBeVisible();
}
/** 수집 창이 하나이고 화면 안에 있다 */
async function layout(host: Host, floating: boolean) {
    const box = host.type === 'chzzk' ? FLOAT : '#tbc-floating-twitch';
    await expect(host.page.locator(box)).toHaveCount(floating ? 1 : 0);
    await expect(host.root).toHaveCount(floating ? 0 : 1);
    await expect(host.pane).toHaveCount(1);
    // 안쪽 목록은 스크롤바를 가리려고 바깥 상자보다 넓을 수 있다. 보이는 바깥 상자로 잰다
    await expect.poll(() => (floating ? host.page.locator('.tbcv2-float-pop') : host.root).evaluate(e => {
        const r = e.getBoundingClientRect();
        return { 넓이: r.width > 100, 높이: r.height > 40, 화면안: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, 밀림: document.documentElement.scrollLeft };
    }), { message: '수집 창의 자리' }).toEqual({ 넓이: true, 높이: true, 화면안: true, 밀림: 0 });
}
const away = (host: Host) => host.pane.evaluate(e => getComputedStyle(e).flexDirection === 'column-reverse' ? Math.abs(e.scrollTop) : e.scrollHeight - e.clientHeight - e.scrollTop);
const keys = (host: Host) => host.rows.evaluateAll(els => els.map(e => e.getAttribute('data-tbc-chat-key')!));

const settingsOf = ({ socket: _, ...settings }: Combo) => settings;
const start = (c: Combo) => ({ init: `localStorage.setItem('tbc:socket-render', '${c.socket}')` });

async function useCombo(c: Combo, ext: Ext, open: (p?: 'chzzk', path?: string, o?: { init?: string }) => Promise<Host>) {
    await ext.set({ ...TABS, ...settingsOf(c), filter: [word('번호'), word('사과', { tabId: 't2' })] });
    const host = await open('chzzk', undefined, start(c));
    const { page } = host;
    const floating = c.displayMode === 'floating';
    await count(host, 1, 40);
    if (floating) await openPopover(host);
    await complete(host, 1, 40, '처음');
    await layout(host, floating);

    // 켜 둔 설정이 실제로 나타난다
    await expect(host.rows.filter({ hasText: '번호40번' }).locator('.tbcv2-chat-time')).toBeVisible({ visible: c.chatTime === 'on' });
    // 스타일은 소켓으로 받을 때만 그린다. 원본 줄을 읽을 때는 원본을 복제한다
    await expect.poll(() => host.row('번호40번').evaluate(e => e.classList.contains('tbc-chat')), { message: '채팅 스타일' }).toBe(c.chzzkCustomTemplate === 'on' && c.socket === '1');
    // 팝오버에서는 원본 목록에 확장의 id가 붙지 않아 치지직의 이름으로 찾는다
    const list = page.locator('._wrapper_1li40_25').filter({ has: page.locator('._list_bottom_1li40_52') });
    await expect(list.locator('.tbcv2-highlight')).toHaveCount(c.collectedChatMarker === 'on' ? 40 : 0);
    if (!floating) expect((await host.root.boundingBox())!.y < (await list.boundingBox())!.y, '위아래').toBe(c.position === 'up');
    const video = (await page.locator('._player_1').boundingBox())!.x, chat = (await list.boundingBox())!.x;
    expect(chat < video, '왼쪽').toBe(c.chzzkChatSide === 'left');

    // 올려 둔 동안 새 채팅이 와도 자리를 지키고, 다시 내려간다
    await host.pane.hover();
    await page.mouse.wheel(0, -200);
    await expect.poll(() => away(host)).toBeGreaterThan(50);
    await count(host, 41, 43);
    await complete(host, 1, 43, '올려 둔 동안');
    expect(await away(host), '보던 자리').toBeGreaterThan(50);
    const jump = page.locator('.tbcv2-jump');
    if (c.jumpToBottomButton === 'on') await jump.click();
    else { await expect(jump).toHaveCount(0); await page.mouse.wheel(0, 5000); }
    await expect.poll(() => away(host)).toBeLessThan(3);

    if (c.jumpToOriginal === 'on') {
        await host.row('번호1번').click();
        await expect(list.locator('> *').filter({ hasText: '번호1번' })).toBeInViewport({ timeout: 8000 });
    }
    // 다른 탭의 채팅은 섞이지 않고, 갔다 와도 그대로다
    await host.say('사과 하나');
    if (c.collectTabPicker === 'on') {
        const tab = page.getByRole('button', { name: '수집 창 탭' });
        await tab.click();
        await page.getByRole('option', { name: '과일' }).click();
        await expect(host.row('사과 하나')).toBeVisible();
        expect(await numbers(host)).toEqual([]);
        await tab.click();
        await page.getByRole('option').first().click();
    }
    await complete(host, 1, 43, '탭');
    await expect(host.row('사과 하나')).toBeHidden();

    // 채팅이 올라오는 도중에 표시 방식을 바꿨다 되돌린다
    const sending = count(host, 44, 90, 30);
    await page.waitForTimeout(300);
    await ext.set({ displayMode: floating ? 'inline' : 'floating' });
    await expect(page.locator(FLOAT)).toHaveCount(floating ? 0 : 1);
    await page.waitForTimeout(300);
    await ext.set({ displayMode: c.displayMode });
    await expect(page.locator(FLOAT)).toHaveCount(floating ? 1 : 0);
    await sending;
    if (floating) await openPopover(host);
    await complete(host, 1, 90, '표시 방식을 바꾼 뒤');
    await layout(host, floating);

    // 새로고침
    if (c.chatPersistence === 'on') await saved(ext, '번호90번');
    await page.reload();
    await page.waitForFunction(() => (window as any).fake?.ready !== false);
    await expect(host.pane).toBeAttached();
    await count(host, 91, 95);
    if (floating) await openPopover(host);
    await complete(host, c.chatPersistence === 'on' ? 1 : 91, 95, '새로고침 뒤');
    await layout(host, floating);
}

/** 실제 방송. 올라올 채팅을 정할 수 없어 겹침, 남음, 자리만 본다 */
async function useLive(c: Combo, ext: Ext, open: (p?: 'chzzk', path?: string, o?: { init?: string }) => Promise<Host>) {
    await ext.set({ ...TABS, ...settingsOf(c), filter: [everything()] });
    const host = await open('chzzk', undefined, start(c));
    const floating = c.displayMode === 'floating';
    const settle = async () => { if (floating) await openPopover(host); await layout(host, floating); const k = await keys(host); expect(new Set(k).size, '겹친 채팅').toBe(k.length); return k; };
    await host.feed(5);
    await expect.poll(() => host.rows.count()).toBeGreaterThanOrEqual(3);
    const first = await settle();
    await ext.set({ displayMode: floating ? 'inline' : 'floating' });
    await expect(host.page.locator(FLOAT)).toHaveCount(floating ? 0 : 1);
    await ext.set({ displayMode: c.displayMode });
    await expect(host.page.locator(FLOAT)).toHaveCount(floating ? 1 : 0);
    await host.feed(3);
    const second = await settle();
    // DOM은 오래된 줄이 앞이다. 최대 100개라 빠른 방송에서는 오래된 것이 밀려나므로 최신 것으로 본다
    expect(first.slice(-3).filter(k => !second.includes(k)), `표시 방식을 바꾼 뒤 없어진 채팅 (전 ${first.length}개, 후 ${second.length}개, 겹침 ${first.filter(k => second.includes(k)).length}개)`).toEqual([]);
    await host.page.waitForTimeout(1500);
    await host.page.reload({ waitUntil: 'domcontentloaded' });
    await host.feed(3);
    await expect.poll(() => host.rows.count()).toBeGreaterThan(0);
    await settle();
}

test.describe('설정 조합', () => {
    const turn = Number(process.env.E2E_COMBO ?? 0);
    const picked = LIVE ? livePair(turn) : COMBOS.map((_, i) => i);
    for (const i of picked) test(`조합 ${i + 1}: ${comboName(COMBOS[i])} @live`, covers('combo'), async ({ ext, open }) => {
        test.setTimeout(LIVE ? 180_000 : 60_000);
        await (LIVE ? useLive : useCombo)(COMBOS[i], ext, open);
    });
});

test.describe('시나리오', () => {
    test.beforeEach(() => { test.setTimeout(60_000); });

    test('시나리오: 설치한 그대로 오래 보다가 새로고침', covers('scenario'), async ({ ext, open }) => {
        const list = await ext.get('filter');
        await ext.set({ filter: [...list, word('번호')] });
        const host = await open();
        await count(host, 1, 300, 3);
        await complete(host, 201, 300, '오래 본 뒤(최대 100개)');
        await expect.poll(() => away(host)).toBeLessThan(3);
        await saved(ext, '번호300번');
        await host.page.reload();
        await complete(host, 201, 300, '새로고침 뒤');
        await count(host, 301, 310);
        await complete(host, 211, 310, '새로고침하고 더 본 뒤');
        await layout(host, false);
    });

    test('시나리오: 배지 필터 여러 개, 시각 표시, 크기 조절 뒤 다시보기로', covers('scenario'), async ({ ext, open }) => {
        const BADGE = ['one', 'two', 'three'].map(n => `https://ssl.pstatic.net/static/nng/glive/badge/${n}.png`);
        await ext.set({ chatTime: 'on', filter: BADGE.slice(0, 2).map(value => filter({ category: 'badge', value, badgeName: value })) });
        const host = await open();
        const send = async () => { for (const [i, b] of BADGE.entries()) await host.chat({ text: `배지 ${i}`, badges: [b] }); };
        await send();
        await host.expectOnly(['배지 0', '배지 1'], ['배지 2']);
        const h = (await host.handle.boundingBox())!, before = (await host.root.boundingBox())!.height;
        await host.page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
        await host.page.mouse.down();
        await host.page.mouse.move(h.x + h.width / 2, h.y + 150, { steps: 6 });
        await host.page.mouse.up();
        const size = (await host.root.boundingBox())!.height;
        expect(size - before).toBeGreaterThan(80);
        await saved(ext, '배지 1');
        await host.page.goto('https://chzzk.naver.com/video/12345');
        await expect(host.pane).toBeVisible();
        await expect(host.rows).toHaveCount(0);
        await send();
        await host.expectOnly(['배지 0', '배지 1'], ['배지 2']);
        await layout(host, false);
        await host.page.goto(`https://chzzk.naver.com/live/${LIVE_CHANNEL}`);
        await expect.poll(async () => Math.abs((await host.root.boundingBox())!.height - size), { message: '조절한 크기' }).toBeLessThan(5);
        await host.expectOnly(['배지 0', '배지 1'], ['배지 2']);
    });

    test('시나리오: 아래 배치, 닉네임 필터로 방송을 여러 번 옮김', covers('scenario'), async ({ ext, open }) => {
        await ext.set({ position: 'down', filter: [filter({ category: 'name', value: '홍길동' })] });
        const host = await open();
        for (const [i, id] of [LIVE_CHANNEL, OTHER_CHANNEL, LIVE_CHANNEL, OTHER_CHANNEL].entries()) {
            if (i) await host.page.evaluate(p => (window as any).fake.go(p), `/live/${id}`);
            await expect(host.pane).toHaveCount(1);
            if (i) await expect(host.row(`방송 ${i - 1} 채팅`)).toHaveCount(0);
            await host.chat({ nick: '홍길동', text: `방송 ${i} 채팅` });
            await host.chat({ nick: '아무개', text: `방송 ${i} 다른 사람` });
            await host.expectOnly([`방송 ${i} 채팅`], [`방송 ${i} 다른 사람`]);
            await layout(host, false);
            expect((await host.root.boundingBox())!.y).toBeGreaterThan((await host.page.locator('#tbc-chzzk-chat-list-wrapper').boundingBox())!.y);
        }
    });

    test('시나리오: 고급 필터, 제외 필터, 특정 채널 필터를 함께', covers('scenario'), async ({ ext, open }) => {
        await ext.set({ advancedFilter: 'on', filter: [
            filter([{ category: 'name', value: '홍길동' }, { category: 'keyword', value: '사과' }]),
            word('광고', { filterType: 'exclude' }),
            word('공지', { filterChannelId: OTHER_CHANNEL, filterChannelName: '다른 채널' }),
        ] });
        const host = await open();
        await host.chat({ nick: '홍길동', text: '사과 하나' });
        await host.chat({ nick: '홍길동', text: '바나나' });
        await host.chat({ nick: '아무개', text: '사과 둘' });
        await host.chat({ nick: '홍길동', text: '사과 광고' });
        await host.chat({ nick: '아무개', text: '공지 하나' });
        await host.expectOnly(['사과 하나'], ['바나나', '사과 둘', '사과 광고', '공지 하나']);
        await host.page.evaluate(id => (window as any).fake.go(`/live/${id}`), OTHER_CHANNEL);
        await expect(host.rows).toHaveCount(0);
        await host.chat({ nick: '아무개', text: '공지 둘' });
        await host.chat({ nick: '아무개', text: '공지 광고' });
        await host.expectOnly(['공지 둘'], ['공지 광고']);
    });

    test('시나리오: 팝오버와 탭을 쓰며 보는 도중 설정을 바꿈', covers('scenario'), async ({ ext, open }) => {
        await ext.set({ ...TABS, displayMode: 'floating', collectTabPicker: 'on', filter: [word('번호'), word('사과', { tabId: 't2' })] });
        const host = await open();
        let n = 0;
        const more = async (when: string) => { await count(host, n + 1, n + 5); n += 5; await openPopover(host); await complete(host, 1, n, when); };
        await more('처음');
        for (const [when, change] of [
            ['채팅 스타일 켬', { chzzkCustomTemplate: 'on' }], ['시각 켬', { chatTime: 'on' }], ['채팅창 왼쪽', { chzzkChatSide: 'left' }], ['간소화', { slimChat: 'on' }],
            ['스크램블', { chzzkScramble: 'on' }], ['채팅 스타일 끔', { chzzkCustomTemplate: 'off' }], ['탭 전환 끔', { collectTabPicker: 'off' }], ['채팅창 오른쪽', { chzzkChatSide: 'right' }],
        ] as const) { await ext.set(change); await more(when); }
        await layout(host, true);
    });

    test('시나리오: 치지직과 트위치를 함께 보는 도중 확장이 잠시 끊김', covers('scenario'), async ({ ext, open }) => {
        await ext.set({ filter: [word('번호'), word('번호', { platform: 'twitch' })] });
        const hosts = [await open('chzzk'), await open('twitch')];
        await Promise.all(hosts.map(h => count(h, 1, 20)));
        for (const h of hosts) await complete(h, 1, 20, h.type);
        await saved(ext, '번호20번');
        // 업데이트할 때처럼 확장이 내려갔다 올라온다. 그동안 수집한 채팅은 남는다
        const manage = await ext.ctx.newPage();
        await manage.goto('chrome://extensions');
        const enable = (on: boolean) => manage.evaluate(([id, v]) => (globalThis as any).chrome.management.setEnabled(id, v), [ext.id, on] as const);
        await enable(false);
        await hosts[0].page.waitForTimeout(2000);
        for (const h of hosts) expect(await numbers(h), `끊긴 동안 ${h.type}`).toEqual(range(1, 20));
        await enable(true);
        for (const h of hosts) {
            await h.page.reload();
            await expect(h.pane).toBeAttached();
            await count(h, 21, 25);
            await expect.poll(async () => (await numbers(h)).slice(-5), { message: `다시 수집 ${h.type}` }).toEqual(range(21, 25));
            await layout(h, false);
        }
        await complete(hosts[0], 1, 25, '새로고침 뒤 치지직');
    });
});
