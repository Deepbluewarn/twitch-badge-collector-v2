import type { Page } from '@playwright/test';
import { covers, everything, expect, switchOf, test, type Ext, type Host } from './harness';
import type { Hit } from './server';

/** 채팅 스타일 화면. 바꾼 모양이 열린 방송의 수집 창에 나타나는지까지 본다 */
async function start(ext: Ext, open: (p?: "chzzk") => Promise<Host>) {
    await ext.set({ filter: [everything()] });
    const host = await open();
    const page = await ext.settings('#/template');
    await page.getByRole('button', { name: '채팅 스타일 사용' }).click();
    await expect.poll(() => ext.get('chzzkCustomTemplate')).toBe('on');
    return { host, page };
}
const choose = async (page: Page, name: string, option: string) => {
    const s = page.getByRole('combobox', { name });
    await s.selectOption({ label: option }).catch(async () => { await s.click(); await page.getByRole('option', { name: option }).click(); });
};
test('켜면 수집 창이 템플릿으로 그려진다', covers('template'), async ({ ext, open }) => {
    const { host, page } = await start(ext, open);
    await host.chat({ nick: '홍길동', text: '템플릿 채팅' });
    const chat = host.pane.locator('.tbc-chat');
    await expect(chat).toContainText('홍길동');
    await expect(chat).toContainText('템플릿 채팅');
    // 끄면 켜는 버튼과 설명만 남고 AI 입력도 없다
    await switchOf(page, '채팅 스타일 사용').click();
    await expect(page.getByText('자유자재로 변경할 수 있습니다.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'AI로 스타일 변경' })).toHaveCount(0);
    await expect.poll(() => ext.get('chzzkCustomTemplate')).toBe('off');
});
test('스타일 선택(말풍선)', covers('template:preset', 'template'), async ({ ext, open }) => {
    const { host, page } = await start(ext, open);
    await host.chat({ text: '먼저 온 채팅' });
    await expect(host.pane.locator('.tbc-chat')).toHaveCount(1);
    const look = (text: string) => host.pane.locator('.tbc-chat', { hasText: text }).first().evaluate(e => [e, ...e.querySelectorAll('*')].map(x => getComputedStyle(x).backgroundColor + getComputedStyle(x).fontSize + getComputedStyle(x).borderRadius).join());
    const before = await look('먼저 온 채팅');
    await choose(page, '스타일 선택', '말풍선');
    await expect.poll(async () => (await ext.get('chzzkTemplateStyle'))?.bubble?.radius).toBe(14);
    await host.page.waitForTimeout(300);
    // 이미 그린 채팅도 새 배치로 다시 그린다
    await expect(host.pane.locator('.tbc-chat', { hasText: '먼저 온 채팅' }).locator('.tbc-chat-bubble')).toHaveCount(1);
    expect(await look('먼저 온 채팅')).not.toBe(before);
    await host.chat({ text: '말풍선 채팅' });
    await expect(host.pane.locator('.tbc-chat-bubble')).toHaveCount(2);
    await ext.used('templateEdit');
});
test('모든 모양을 골라 저장할 수 있다', covers('template:preset'), async ({ ext, open }) => {
    const { page } = await start(ext, open);
    const now = async () => JSON.stringify([await ext.get('chzzkTemplates'), await ext.get('chzzkTemplateStyle')]);
    const seen = new Set<string>();
    for (const name of ['큰 글자', '간결한 표시', '말풍선', '좁은 간격', '방송 화면용', '기본']) {
        await choose(page, '스타일 선택', name);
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
    const box = page.getByRole('region', { name: '본문' });
    await expect(box).toBeVisible();
    const italic = box.getByText('기울임').locator('xpath=following-sibling::*[1]').getByRole('switch');
    await italic.click();
    await expect.poll(() => host.pane.locator('.tbc-chat *').evaluateAll(els => els.some(e => getComputedStyle(e).fontStyle === 'italic'))).toBe(true);
    await box.getByRole('button', { name: '기본값으로 초기화' }).click();
    await expect.poll(() => host.pane.locator('.tbc-chat *').evaluateAll(els => els.some(e => getComputedStyle(e).fontStyle === 'italic'))).toBe(false);
});
test('스타일 코드를 복사해 다른 모양에 적용한다', covers('template:share'), async ({ ext, open }) => {
    const { page } = await start(ext, open);
    const look = async () => [await ext.get('chzzkTemplates'), await ext.get('chzzkTemplateStyle')];
    await choose(page, '스타일 선택', '좁은 간격');
    await page.waitForTimeout(500);
    const saved = JSON.stringify(await look());
    await page.getByRole('button', { name: '공유' }).click();
    await page.getByRole('button', { name: '스타일 코드 복사' }).click();
    await expect(page.getByText('복사했습니다.')).toBeVisible();
    const code = await page.evaluate(() => navigator.clipboard.readText());
    expect(code).toMatch(/^TBC2:/);
    await page.getByRole('button', { name: '취소' }).click();
    await choose(page, '스타일 선택', '기본');
    await expect.poll(async () => JSON.stringify(await look())).not.toBe(saved);
    await page.getByRole('button', { name: '공유' }).click();
    const box = page.getByRole('textbox', { name: '스타일 코드 적용' });
    await box.fill('틀린 코드');
    await page.getByRole('button', { name: '적용', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('코드가 올바르지 않습니다.');
    await box.fill(code);
    await page.getByRole('button', { name: '적용', exact: true }).click();
    await expect.poll(async () => JSON.stringify(await look())).toBe(saved);
});
test('HTML을 직접 고쳐 저장하면 방송에 나타나고, 문법 오류는 저장을 막는다', covers('template:html'), async ({ ext, open }) => {
    const { host, page } = await start(ext, open);
    await page.getByText('HTML 편집').click();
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
test('조건 분기를 골라 블라인드 채팅만 다르게 그린다', covers('template:html'), async ({ ext, open }) => {
    const { page } = await start(ext, open);
    await page.getByRole('button', { name: 'HTML 편집' }).click();
    const list = page.locator('.cm-tooltip-autocomplete li');
    await page.locator('.cm-line', { hasText: '{{{messageHtml}}}' }).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.getByRole('button', { name: '값 삽입' }).click();
    await list.filter({ hasText: '조건 분기' }).click();
    await list.filter({ hasText: '운영자가 가렸을 때' }).click();
    // 커서가 첫 칸(맞을 때)에 있다. Tab으로 둘째 칸(아닐 때)으로 간다
    await page.keyboard.type('<i class="yes">!</i>');
    await page.keyboard.press('Tab');
    await page.keyboard.type('<i class="no">?</i>');
    const blinded = page.locator('.tbc-styled .tbc-chat', { hasText: '블라인드 처리된' });
    await expect(blinded.locator('.yes')).toHaveCount(1);
    await expect(blinded.locator('.no')).toHaveCount(0);
    await expect(blinded.locator('.tbc-chat-text')).toHaveCount(1);
    await expect(page.locator('.tbc-styled .tbc-chat', { hasText: '스트리머' }).locator('.no')).toHaveCount(1);
    // {{로도 열리고, 한글로 찾는다
    await page.keyboard.type('{{닉네');
    await expect(list.first()).toContainText('닉네임');
    // 편집기는 목록이 뜬 직후 75ms 동안의 Enter를 고르기로 보지 않는다
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await expect(page.locator('.tbc-styled .tbc-chat', { hasText: '스트리머' }).first()).toContainText('?스트리머');
    // 저장하지 않은 HTML이 있으면 AI가 배치를 바꾸지 않는다
    const ask = page.getByRole('region', { name: 'AI로 스타일 변경' });
    await ask.getByRole('button', { name: '말풍선 배치' }).click();
    await expect(ask.getByRole('status')).toContainText('직접 편집한 HTML의 배치는 변경할 수 없습니다.');
    await page.getByRole('button', { name: '저장', exact: true }).click();
    expect((await ext.get('chzzkTemplates')).chat).toContain('{{^blinded}}');
});
test('부분 목록에서 숨기고 끌어서 순서를 바꾼다', covers('template:parts'), async ({ ext, open }) => {
    const { host, page } = await start(ext, open);
    await host.chat({ nick: '홍길동', text: '목록 시험' });
    const row = (name: string) => page.locator('[draggable="true"]', { hasText: name });
    await row('닉네임').dragTo(row('시각'));
    await expect.poll(() => host.pane.locator('.tbc-chat').first().evaluate(e => !!(e.querySelector('.tbc-chat-nick')!.compareDocumentPosition(e.querySelector('.tbcv2-chat-time')!) & 4))).toBe(true);
    await page.getByRole('button', { name: '닉네임 표시' }).click();
    await expect(host.pane.locator('.tbc-chat-nick').first()).toBeHidden();
    // 좁은 창에서도 옆으로 넘치지 않는다
    for (const width of [1100, 900, 600]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
    }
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
    await page.getByRole('button', { name: '어두운 테마' }).click();
    const dark = await bg();
    await page.getByRole('button', { name: '밝은 테마' }).click();
    await expect.poll(bg).not.toBe(dark);
});

/** 중계 서버인 척 답한다. 절마다 [부분, 항목, 2차 답]. 1차(부분과 항목)와 2차(값)를 요청의 step으로 가른다 */
const jev = (h: Hit, ...picks: [part: string, prop: string, detail: Record<string, string | number>][]) => {
    const first = Object.assign({}, ...picks.map(([part, prop], i) => ({ [`c${i}part_${part}`]: { noul: 0.95 }, [`c${i}prop_${prop}`]: { noul: 0.95 } })));
    const second = Object.assign({}, ...picks.flatMap(([, prop, d], i) => Object.entries(d).map(([k, v]) => ({ [`c${i}${prop}_${k}`]: typeof v === 'number' ? { score: v } : { choice: v } }))));
    const body = h.method === 'POST' ? JSON.parse(h.body) : {};
    // 다음 요청을 바로 할 수 있게 쿨타임은 주지 않는다
    return { status: 200, json: { ...(body.step === 2 ? { answers: second } : { answers: first, remaining: 19, resetAt: Date.now() + 3_600_000 }) } };
};
const ASK = '/api/filter-jev';

test('AI로 스타일 변경: 설정 화면에서 바꾸고 되돌린다', covers('template:ask'), async ({ ext, open, net }) => {
    net.on(h => h.path === ASK ? jev(h, ['nick', 'size', { go: 'up', deg: 2 }], ['window', 'bg', { hue: 'black' }]) : undefined);
    const { host, page } = await start(ext, open);
    await host.chat({ nick: '홍길동', text: '크기 시험' });
    const size = () => host.pane.locator('.tbc-chat-nick').first().evaluate(e => parseFloat(getComputedStyle(e).fontSize));
    const before = await size();
    const ask = page.getByRole('region', { name: 'AI로 스타일 변경' });
    await ask.getByRole('textbox').fill('닉네임 크게, 배경은 검은색');
    await ask.getByRole('button', { name: '변경', exact: true }).click();
    expect(net.to('badgecollector.dev', ASK), '안내를 확인하기 전에는 보내지 않는다').toHaveLength(0);
    await ask.getByRole('button', { name: '확인' }).click();
    await expect(ask.getByRole('status')).toContainText('변경했습니다.');
    await expect.poll(size).toBeGreaterThan(before);
    const sent = net.to('badgecollector.dev', ASK).filter(r => r.method === 'POST');
    expect(sent.map(r => JSON.parse(r.body).step)).toEqual([1, 2]);
    expect(JSON.parse(sent[0].body).style).toEqual(['닉네임 크게', '배경은 검은색']);
    expect(JSON.parse(sent[1].body).details).toEqual([[0, 'size'], [1, 'bg']]);
    await ext.used('styleAsk');
    await ask.getByRole('button', { name: '변경 취소' }).click();
    await expect.poll(size).toBe(before);
});
test('AI로 스타일 변경: 수집 창에서 마우스를 올리면 버튼이 나오고, 꺼져 있던 스타일이 켜진다 @live', covers('template:ask'), async ({ ext, open, net }) => {
    net.on(h => h.path === ASK ? jev(h, ['nick', 'size', { go: 'up', deg: 2 }]) : undefined);
    await ext.set({ filter: [everything()], styleJevNotice: true });
    const host = await open('chzzk');
    await host.feed(2);
    const button = host.root.getByRole('button', { name: 'AI로 스타일 변경' });
    await host.page.mouse.move(0, 0);
    await expect(button).toHaveCSS('opacity', '0');
    await host.pane.hover();
    await expect(button).toHaveCSS('opacity', '1');
    await button.click();
    const ask = host.root.getByRole('region', { name: 'AI로 스타일 변경' });
    await ask.getByRole('textbox').fill('닉네임 크게');
    await ask.getByRole('textbox').press('Enter');
    await expect(ask.getByRole('status')).toContainText('변경했습니다.');
    // 이미 그려져 있던 채팅도 스타일로 다시 그린다
    await expect(host.pane.locator('.tbc-chat').first()).toBeVisible();
    expect(await ext.get('styleJevHistory')).toHaveLength(1);
    expect(await ext.get('chzzkCustomTemplate')).toBe('on');
    // 입력창이 최신 채팅을 가리지 않는다
    const [list, panel] = [await host.pane.boundingBox(), await ask.boundingBox()];
    expect(list!.y + list!.height).toBeLessThanOrEqual(panel!.y);
    // 사이 8px + 입력창 테두리와 안쪽 여백 13px. 이보다 크면 빈자리가 남는다
    expect(panel!.y - (list!.y + list!.height)).toBeLessThan(23);
    await ask.getByRole('textbox').press('Escape');
    await expect(ask).toHaveCount(0);
});
test('AI로 스타일 변경: 예시 버튼은 서버를 부르지 않고 바로 적용한다', covers('template:ask'), async ({ ext, open, net }) => {
    const { host, page } = await start(ext, open);
    await host.chat({ nick: '홍길동', text: '예시 시험' });
    const ask = page.getByRole('region', { name: 'AI로 스타일 변경' });
    await ask.getByRole('button', { name: '말풍선 배치' }).click();
    await expect(host.pane.locator('.tbc-chat-bubble').first()).toBeVisible();
    await expect(ask.getByRole('textbox')).toBeFocused();
    await ask.getByRole('button', { name: '변경 취소' }).click();
    await expect(host.pane.locator('.tbc-chat-bubble')).toHaveCount(0);
    expect(net.to('badgecollector.dev', ASK)).toHaveLength(0);
});
test('AI로 스타일 변경: 팝업에서 바꾸면 열린 설정 화면이 따라간다', covers('template:ask'), async ({ ext, open, net }) => {
    net.on(h => h.path === ASK ? jev(h, ['window', 'layout', { go: 'bubble' }]) : undefined);
    await ext.set({ styleJevNotice: true });
    const { host, page } = await start(ext, open);
    const popup = await ext.popup(host.page);
    await popup.getByRole('button', { name: '채팅 스타일' }).click();
    await popup.getByRole('textbox').fill('말풍선으로');
    await popup.getByRole('textbox').press('Enter');
    await expect(popup.getByRole('status')).toContainText('변경했습니다.');
    await expect(page.locator('.tbc-chat-bubble').first()).toBeVisible();
});
test('AI로 스타일 변경: 배지와 닉네임을 숨기고 순서를 바꾼 뒤 차례로 되돌린다', covers('template:ask'), async ({ ext, open, net }) => {
    let picks: Parameters<typeof jev> extends [Hit, ...infer P] ? P : never = [['badge', 'show', { go: 'hide' }], ['nick', 'show', { go: 'hide' }]];
    net.on(h => h.path === ASK ? jev(h, ...picks) : undefined);
    await ext.set({ styleJevNotice: true });
    const { host, page } = await start(ext, open);
    await host.chat({ nick: '홍길동', text: '숨김 시험' });
    const nick = host.pane.locator('.tbc-chat-nick').first();
    await expect(nick).toBeVisible();
    const ask = page.getByRole('region', { name: 'AI로 스타일 변경' });
    const say = async (text: string) => { await ask.getByRole('textbox').fill(text); await ask.getByRole('textbox').press('Enter'); await expect(ask.getByRole('textbox')).toHaveValue(''); };
    await say('배지는 가려줘. 닉네임도 없애줘');
    await expect(nick).toBeHidden();
    await expect(host.pane.locator('.tbc-chat-text').first()).toBeVisible();
    picks = [['nick', 'order', { what: 'nick', to: 'below' }]];
    await say('닉네임을 본문 아래로');
    // 옮긴 닉네임은 다시 보이고, 이미 있던 채팅에서 본문보다 아래에 있다
    const top = (sel: string) => host.pane.locator(sel).first().evaluate(e => e.getBoundingClientRect().top);
    await expect(nick).toBeVisible();
    expect(await top('.tbc-chat-nick')).toBeGreaterThan(await top('.tbc-chat-text'));
    // 화면을 새로 열어도 되돌릴 수 있고, 되돌리라는 말은 서버로 가지 않는다
    await page.reload();
    const count = net.to('badgecollector.dev', ASK).length;
    await ask.getByRole('button', { name: '변경 취소' }).click();
    await expect(nick).toBeHidden();
    await say('원래대로');
    await expect(nick).toBeVisible();
    expect(net.to('badgecollector.dev', ASK)).toHaveLength(count);
    await expect(ask.getByRole('button', { name: '변경 취소' })).toHaveCount(0);
});
test('부분 설정에서 닉네임을 숨기고 순서를 바꾼다', covers('template:parts'), async ({ ext, open }) => {
    const { host, page } = await start(ext, open);
    await host.chat({ nick: '홍길동', text: '순서 시험' });
    const nick = host.pane.locator('.tbc-chat-nick').first();
    await page.locator('.tbc-chat-nick').first().click();
    const box = page.getByRole('region', { name: '닉네임' });
    await box.getByRole('button', { name: '뒤로 이동' }).click();
    await expect.poll(() => host.pane.locator('.tbc-chat').first().evaluate(e => !!(e.querySelector('.tbc-chat-text')!.compareDocumentPosition(e.querySelector('.tbc-chat-nick')!) & 4))).toBe(true);
    await box.getByText('표시', { exact: true }).click();
    await expect(nick).toBeHidden();
});
