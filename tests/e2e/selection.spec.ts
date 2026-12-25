import { covers, everything, expect, test } from './harness';

/** 치지직 수집 창: 화면에 보이는 순서와 DOM 순서가 같아야 드래그 선택과 복사가 보이는 대로 된다(notes #31) */
test.beforeEach(async ({ ext }) => { await ext.set({ filter: [everything('chzzk')] }); });

test('위에서 아래로 끌면 끈 만큼만, 위 채팅부터 선택된다', covers('pane:select-text'), async ({ open }) => {
    const host = await open('chzzk');
    await host.say('가나다라 첫째', '중간 둘째', '중간 셋째', '마바사아 넷째');
    await expect(host.rows).toHaveCount(4);
    // 글자 하나의 화면 위치
    const at = (text: string, offset: number) => host.row(text).evaluate((row, [t, o]) => {
        const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const i = n.nodeValue!.indexOf(t as string);
            if (i < 0) continue;
            const r = document.createRange();
            r.setStart(n, i + (o as number)); r.setEnd(n, i + (o as number) + 1);
            const b = r.getBoundingClientRect();
            return { x: b.left + 1, y: b.top + b.height / 2 };
        }
        throw new Error('글자를 찾지 못했다');
    }, [text, offset] as const);
    const from = await at('가나다라 첫째', 2), to = await at('마바사아 넷째', 2);
    expect(from.y).toBeLessThan(to.y);
    const { mouse } = host.page;
    await mouse.move(from.x, from.y);
    await mouse.down();
    await mouse.move(to.x, to.y, { steps: 8 });
    await mouse.up();
    const picked = await host.page.evaluate(() => getSelection()!.toString());
    expect(picked.startsWith('다라 첫째'), picked).toBe(true);
    expect(picked.trimEnd().endsWith('마바'), picked).toBe(true);
    expect(picked.indexOf('둘째')).toBeLessThan(picked.indexOf('셋째'));
});

test('맨 아래를 따라가고, 올려서 보는 동안은 자리를 지킨다', covers('pane:follow-bottom'), async ({ ext, open }) => {
    await ext.set({ maximumNumberChats: 40 });
    const host = await open('chzzk');
    await host.feed(40);
    await expect(host.rows).toHaveCount(40);
    const bottomGap = () => host.pane.evaluate(e => {
        const rows = [...e.querySelectorAll('[data-tbc-chat-key]')].map(r => r.getBoundingClientRect().bottom);
        return Math.round(Math.max(...rows) - e.getBoundingClientRect().bottom);
    });
    await expect.poll(bottomGap).toBeLessThanOrEqual(1);
    const [last] = (await host.feed(1)).slice(-1);
    await expect(host.row(last.split(' ').pop()!).last()).toBeInViewport();
    await expect.poll(bottomGap).toBeLessThanOrEqual(1);

    // 조금 올려 가운데 보이는 채팅의 자리를 잰다. 그사이 새 채팅이 오고 오래된 채팅은 빠진다
    await host.pane.evaluate(e => { e.scrollTop = -200; });
    await host.page.waitForTimeout(300);
    const key = await host.pane.evaluate(e => {
        const b = e.getBoundingClientRect(), mid = b.top + b.height / 2;
        return [...e.querySelectorAll('[data-tbc-chat-key]')].find(r => { const x = r.getBoundingClientRect(); return x.top <= mid && x.bottom >= mid; })!.getAttribute('data-tbc-chat-key');
    });
    const y = () => host.page.locator(`#tbc-clone__chzzkui [data-tbc-chat-key="${key}"]`).evaluate(e => Math.round(e.getBoundingClientRect().top));
    const before = await y();
    await host.feed(5);
    await host.page.waitForTimeout(500);
    expect(Math.abs(await y() - before)).toBeLessThanOrEqual(1);
});

test('새로고침해도 순서가 그대로다', covers('pane:order-restore'), async ({ open }) => {
    const host = await open('chzzk');
    await host.say('순서 하나', '순서 둘', '순서 셋');
    await expect(host.rows).toHaveCount(3);
    await host.page.waitForTimeout(2500); // 저장 간격
    await host.page.reload();
    await expect(host.rows).toHaveCount(3);
    await host.say('순서 넷');
    await expect(host.rows).toHaveCount(4);
    const ys = await Promise.all(['하나', '둘', '셋', '넷'].map(async t => (await host.row(`순서 ${t}`).boundingBox())!.y));
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
});

test('구분선이 맨 위를 뺀 모든 채팅에 있다', covers('pane:divider'), async ({ ext, open }) => {
    await ext.set({ chzzkCustomTemplate: 'on', chzzkTemplateStyle: { line: { divider: true } } });
    const host = await open('chzzk');
    await host.say('선 하나', '선 둘', '선 셋');
    await expect(host.rows).toHaveCount(3);
    const lines = await Promise.all(['하나', '둘', '셋'].map(t => host.row(`선 ${t}`).evaluate(e => getComputedStyle(e, '::after').content !== 'none')));
    expect(lines).toEqual([false, true, true]);
});

test('치지직의 마지막 줄 여백이 최신 채팅에 붙지 않는다', covers('pane:row-height'), async ({ open }) => {
    const host = await open('chzzk');
    // 2026-12-25 치지직 규칙. 원본에서는 가장 오래된 채팅이 마지막 줄이다
    await host.page.addStyleTag({ content: '._container_1li40_1 ._item_1li40_7:last-child::before { content: ""; height: 15px; display: block; }' });
    await host.say('높이 하나', '높이 둘', '높이 셋');
    await expect(host.rows).toHaveCount(3);
    const hs = await host.rows.evaluateAll(els => els.map(e => e.getBoundingClientRect().height));
    expect(new Set(hs).size, hs.join()).toBe(1);
});
