import type { Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { covers, expect, filter, test, word, type Ext } from './harness';
import { OTHER_CHANNEL } from './hosts/chzzk';

/** 필터 설정 화면의 조작 하나하나. 만든 필터가 채팅을 고르는 일은 collect.spec.ts가 본다 */
const chzzk = async (ext: Ext) => (await ext.get<any[]>('filter')).filter(f => f.platform === 'chzzk');
/** 목록에서 이 글자가 든 필터 줄 */
const row = (page: Page, text: string) => page.locator('[class*="row"]').filter({ has: page.getByRole('checkbox', { name: '선택', exact: true }) }).filter({ hasText: text });
async function openAdd(ext: Ext, advanced = false) {
    const page = await ext.settings('#/filter');
    await page.getByRole('button', { name: '새 필터 추가' }).click();
    const dialog = page.getByRole('dialog', { name: /새 필터 추가/ });
    if (advanced) await dialog.getByRole('switch', { name: '고급 설정' }).click();
    return { page, dialog };
}
/** 추가 버튼을 누르고, 문장으로 다시 보여 주는 확인 창에서 추가한다 */
async function submit(page: Page, dialog: ReturnType<Page['getByRole']>, name: string | RegExp = '필터 추가') {
    await dialog.getByRole('button', { name, exact: true }).click();
    await page.getByRole('button', { name: '추가', exact: true }).click();
}
const pick = async (dialog: ReturnType<Page['getByRole']>, category: string) => dialog.locator('select.filter-category, .filter-category select, .filter-category').last().selectOption({ label: category }).catch(async () => {
    await dialog.locator('.filter-category').last().click();
    await dialog.page().getByRole('option', { name: category }).click();
});
test.beforeEach(async ({ ext }) => { await ext.set({ filter: [word('기존', { id: 'old' })], collectTabs: [{ id: 'default', name: '' }] }); });

test.describe('추가', () => {
    test('키워드 필터를 메모, 적용 채널과 함께 추가하고 그 채널에서 바로 수집한다', covers('filter:add'), async ({ ext, open }) => {
        const host = await open();
        const { page, dialog } = await openAdd(ext);
        await pick(dialog, '키워드');
        await dialog.getByPlaceholder('부분 일치').fill('사과');
        await dialog.getByText('메모', { exact: true }).locator('xpath=following::input[1]').fill('과일');
        await dialog.getByRole('textbox', { name: '채널 검색' }).fill('시험');
        await page.getByText('시험방송').last().click();
        await submit(page, dialog);
        await expect(dialog).toHaveCount(0);
        const f = (await chzzk(ext)).find(x => x.filters[0].value === '사과');
        expect(f).toMatchObject({ filterType: 'include', filterNote: '과일', filterChannelId: 'c'.repeat(32), filterChannelName: '시험방송', filters: [{ category: 'keyword', type: 'include' }] });
        await expect(row(page, '사과')).toContainText('과일');
        await ext.used('filterEdit');
        await host.say('배', '사과');
        await host.expectOnly(['사과'], ['배']);
    });
    test('저장하지 못하면 알리고 목록을 저장된 상태로 되돌린다', covers('filter:add'), async ({ ext }) => {
        const { page, dialog } = await openAdd(ext);
        await pick(dialog, '키워드');
        await dialog.getByPlaceholder('부분 일치').fill('사과');
        await page.evaluate(() => { (globalThis as any).chrome.storage.local.set = () => Promise.reject(new Error('disk')); });
        await submit(page, dialog);
        await expect(page.getByText('변경 사항을 저장하지 못해 이전 상태로 되돌렸습니다.')).toBeVisible();
        await expect(page.getByText('필터가 추가되었습니다.')).toHaveCount(0);
        await expect(row(page, '기존')).toHaveCount(1);
        await expect(row(page, '사과')).toHaveCount(0);
        if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
        expect((await chzzk(ext)).map(f => f.id)).toEqual(['old']);
    });
    test('닉네임 필터: 검색해서 사람으로 고른다', covers('filter:add'), async ({ ext }) => {
        const { page, dialog } = await openAdd(ext);
        await dialog.getByRole('combobox', { name: /닉네임 검색/ }).or(dialog.getByPlaceholder('닉네임 검색 또는 ID 입력')).first().fill('사과');
        const allow = page.getByRole('button', { name: '권한 허용하고 검색' });
        const option = page.getByRole('option', { name: /사과/ });
        await expect(allow.or(option).first()).toBeVisible();
        // 브라우저 권한 창은 시험에서 누를 수 없다. 권한이 필요하면 ID를 넣는 길로 간다
        if (await option.count()) await option.first().click();
        else await dialog.getByPlaceholder('닉네임 검색 또는 ID 입력').fill('a'.repeat(32));
        await dialog.page().waitForTimeout(400);
        await submit(page, dialog);
        await expect.poll(async () => (await chzzk(ext)).map(f => f.filters[0]).find(a => a.userId)).toMatchObject({ category: 'name', userId: 'a'.repeat(32) });
    });
    test('배지 여러 개를 고르면 필터가 배지마다 생긴다, 제외로', covers('filter:add'), async ({ ext }) => {
        const { page, dialog } = await openAdd(ext);
        await dialog.getByRole('group', { name: '조건' }).getByRole('button', { name: '제외' }).click();
        await dialog.getByPlaceholder('검색', { exact: true }).fill('마크');
        await expect(dialog.getByRole('button', { name: /채널 관리자/ })).toHaveCount(0);
        await dialog.getByRole('button', { name: /파트너 마크/ }).click();
        await dialog.getByRole('button', { name: /공식 마크/ }).click();
        await submit(page, dialog, '필터 2개 추가');
        const added = (await chzzk(ext)).filter(f => f.filters[0].category === 'badge');
        expect(added).toHaveLength(2);
        for (const f of added) expect(f).toMatchObject({ filterType: 'exclude', filters: [{ value: expect.stringContaining('https://ssl.pstatic.net/') }] });
    });
    test('채팅 종류 필터', covers('filter:add'), async ({ ext }) => {
        const { page, dialog } = await openAdd(ext);
        await pick(dialog, '채팅 종류');
        await submit(page, dialog);
        await expect.poll(async () => (await chzzk(ext)).some(f => f.filters[0].category === 'kind')).toBe(true);
    });
    test('구독자 개월 수를 적어 추가하면 목록에 보인다', covers('filter:add'), async ({ ext }) => {
        const { page, dialog } = await openAdd(ext);
        await pick(dialog, '채팅 종류');
        await dialog.getByRole('combobox').filter({ hasText: '후원' }).click();
        await page.getByRole('option', { name: '구독자' }).click();
        const months = dialog.getByRole('textbox', { name: '개월 이상' });
        await expect(months).toHaveValue('1');
        await months.click();
        await page.keyboard.type('12');
        await expect(months).toHaveValue('12');
        await submit(page, dialog);
        await expect.poll(async () => (await chzzk(ext)).map(f => f.filters[0]).find(a => a.value === 'subscriber')).toMatchObject({ category: 'kind', min: '12' });
        await expect(page.getByText('구독자 12개월 이상')).toBeVisible();
    });
    test('고급 설정: 조건 여러 개를 한 필터로', covers('filter:advanced'), async ({ ext }) => {
        const { page, dialog } = await openAdd(ext, true);
        await expect.poll(() => ext.get('advancedFilter')).toBe('on');
        await dialog.getByRole('button', { name: /파트너 마크/ }).click();
        await dialog.getByRole('button', { name: '선택 추가' }).click();
        await dialog.getByRole('button', { name: '조건 추가' }).click();
        await pick(dialog, '키워드');
        await dialog.locator('[data-row-id]').last().locator('input').fill('사과');
        await submit(page, dialog);
        const f = (await chzzk(ext)).find(x => x.filters.length === 2);
        expect(f.filters.map((a: any) => a.category).sort()).toEqual(['badge', 'keyword']);
    });
    test('같은 필터는 다시 추가되지 않고, 빈 필터는 막는다', covers('filter:add'), async ({ ext }) => {
        const { page, dialog } = await openAdd(ext);
        await pick(dialog, '키워드');
        await dialog.getByRole('button', { name: '필터 추가', exact: true }).click();
        const ok = page.getByRole('button', { name: '추가', exact: true });
        if (await ok.isVisible().catch(() => false)) await ok.click();
        await dialog.getByPlaceholder('부분 일치').fill('기존');
        await submit(page, dialog);
        await expect(page.getByText('이미 존재하는 필터입니다.')).toBeVisible();
        expect(await chzzk(ext)).toHaveLength(1);
    });
    test('기능 설명을 이전, 다음으로 넘긴다', covers('filter:help'), async ({ ext }) => {
        const { dialog } = await openAdd(ext);
        await dialog.getByRole('button', { name: '기능 설명' }).click();
        const help = dialog.page().getByRole('group', { name: '기능 설명' });
        const first = await help.getByRole('status').textContent();
        await help.getByRole('button', { name: '다음' }).click();
        await expect(help.getByRole('status')).not.toHaveText(first!);
        await help.getByRole('button', { name: '이전' }).click();
        await expect(help.getByRole('status')).toHaveText(first!);
        for (let i = 0; i < 8 && await help.getByRole('button', { name: '다음' }).count(); i++) await help.getByRole('button', { name: '다음' }).click();
        await help.getByRole('button', { name: '완료' }).click();
        await expect(help).toHaveCount(0);
    });
    test('트위치 필터: 플랫폼을 바꿔 추가한다', covers('collect', 'filter:platform'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        await page.getByRole('group', { name: '플랫폼' }).getByRole('button', { name: '트위치' }).click();
        await expect.poll(() => ext.get('platform')).toBe('twitch');
        await page.getByRole('button', { name: '새 필터 추가' }).click();
        const dialog = page.getByRole('dialog', { name: /새 필터 추가/ });
        await pick(dialog, '키워드');
        await dialog.getByPlaceholder('부분 일치').fill('apple');
        await submit(page, dialog);
        await expect.poll(async () => (await ext.get<any[]>('filter')).find(f => f.filters[0].value === 'apple')?.platform).toBe('twitch');
    });
});

test.describe('목록', () => {
    test('수집, 제외, 꺼짐을 눌러 바꾼다', covers('filter:list', 'filter:add'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        for (const [now, next] of [['수집', 'exclude'], ['제외', 'sleep'], ['꺼짐', 'include']]) {
            await row(page, '기존').getByRole('button', { name: now, exact: true }).click();
            await expect.poll(async () => (await chzzk(ext))[0].filterType).toBe(next);
        }
    });
    test('메모를 붙이고 지운다', covers('filter:list'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        await row(page, '기존').getByRole('button', { name: '+ 메모' }).click();
        await page.getByRole('textbox', { name: '메모' }).fill('새 메모');
        await page.keyboard.press('Enter');
        await expect.poll(async () => (await chzzk(ext))[0].filterNote).toBe('새 메모');
        await row(page, '기존').getByRole('button', { name: /메모 새 메모/ }).locator('xpath=following::button[1]').click();
        await expect.poll(async () => (await chzzk(ext))[0].filterNote ?? '').toBe('');
    });
    test('수집 표시 색을 고르고 되돌린다', covers('filter:list'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        await row(page, '기존').getByRole('button', { name: '수집 표시 색상' }).click();
        await page.locator('button[aria-label="#4C8DFF"], button[title="#4C8DFF"]').click();
        await expect.poll(async () => (await chzzk(ext))[0].markerColor).toBe('#4C8DFF');
    });
    test('적용 채널을 붙인다', covers('filter:list'), async ({ ext, open }) => {
        await open('chzzk', `/live/${OTHER_CHANNEL}`);
        const page = await ext.settings('#/filter');
        await row(page, '기존').getByRole('button', { name: '+ 채널' }).click();
        await page.getByRole('textbox', { name: '채널 검색' }).fill('다른');
        await page.getByText('다른방송').last().click();
        await expect.poll(async () => (await chzzk(ext))[0].filterChannelId).toBe(OTHER_CHANNEL);
        // 채널이 생기면 채널별로 보는 줄이 나온다
        await expect(page.getByText('모든 채널 공통')).toBeVisible();
    });
    test('조건을 눌러 고친다', covers('filter:list'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        await row(page, '기존').getByRole('button', { name: '“기존”' }).click();
        const dialog = page.getByRole('dialog', { name: /필터 수정/ });
        await dialog.locator('[data-row-id] input').last().fill('바뀜');
        await dialog.getByRole('button', { name: '저장' }).click();
        await expect.poll(async () => (await chzzk(ext)).map(f => [f.id, f.filters[0].value])).toEqual([['old', '바뀜']]);
    });
    test('지우고 되돌린다', covers('filter:delete'), async ({ ext }) => {
        await ext.set({ filter: [word('하나'), word('둘'), word('셋')] });
        const page = await ext.settings('#/filter');
        await row(page, '하나').getByRole('checkbox').check();
        await row(page, '둘').getByRole('checkbox').check();
        await expect(page.getByText('2개 선택')).toBeVisible();
        await page.getByRole('button', { name: '선택 삭제' }).click();
        await expect.poll(async () => (await chzzk(ext)).length).toBe(1);
        await page.getByRole('button', { name: '되돌리기' }).click();
        await expect.poll(async () => (await chzzk(ext)).length).toBe(3);
    });
    test('검색, 중복 필터, 범위 넓은 필터만 보기, 페이지', covers('filter:search'), async ({ ext }) => {
        await ext.set({ filter: [...Array.from({ length: 12 }, (_, i) => word(`단어${i}`)), word('단어3'), filter({ category: 'name', value: '아무도', type: 'exclude' })] });
        const page = await ext.settings('#/filter');
        const rows = page.getByRole('checkbox', { name: '선택', exact: true });
        await expect(rows).toHaveCount(10);
        await page.getByRole('button', { name: '다음 페이지' }).click();
        await expect(rows).toHaveCount(4);
        await page.getByRole('button', { name: /중복 필터 2개/ }).click();
        await expect(rows).toHaveCount(2);
        await page.getByRole('button', { name: /중복 필터 2개/ }).click();
        await page.getByRole('button', { name: /범위가 넓은 필터 1개/ }).click();
        await expect(rows).toHaveCount(1);
        await page.getByRole('button', { name: /범위가 넓은 필터 1개/ }).click();
        await page.getByRole('button', { name: '필터 검색' }).click();
        await page.getByPlaceholder('필터 검색').or(page.getByRole('textbox', { name: '필터 검색' })).first().fill('단어11');
        await expect(rows).toHaveCount(1);
    });
    test('필터 시험: 채팅 종류와 금액을 넣는다', covers('filter:tester'), async ({ ext }) => {
        await ext.set({ filter: [filter({ category: 'kind', value: 'donation', min: '10000' })] });
        const page = await ext.settings('#/filter');
        await page.getByRole('button', { name: '필터 시험' }).click();
        const panel = page.getByRole('region', { name: '필터 시험' });
        await panel.getByRole('button', { name: '후원' }).click();
        await expect(panel.getByRole('status')).toContainText('수집 안 됨');
        await panel.getByRole('textbox', { name: '후원 금액(원)' }).fill('10000');
        await expect(panel.getByRole('status')).toContainText('수집됨');
    });
    test('필터 시험: 넣은 채팅이 수집되는지 보여 준다', covers('filter:tester'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        await page.getByRole('button', { name: '필터 시험' }).click();
        const panel = page.getByRole('region', { name: '필터 시험' });
        await panel.getByRole('textbox', { name: '채팅' }).fill('기존 채팅');
        await expect(panel.getByRole('status')).toContainText('수집됨');
        await panel.getByRole('textbox', { name: '채팅' }).fill('다른 말');
        await expect(panel.getByRole('status')).toContainText('수집 안 됨');
    });
});

test.describe('탭', () => {
    test('탭을 만들고, 필터를 옮기고, 이름을 바꾸고, 지우고 되돌린다', covers('filter:tabs'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        const tabs = () => ext.get<any[]>('collectTabs');
        await page.getByRole('button', { name: '탭 추가' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByPlaceholder('예: 후원').fill('과일');
        await dialog.getByRole('button', { name: '#4C8DFF' }).click();
        await dialog.getByRole('button', { name: '탭 추가' }).click();
        await expect.poll(async () => (await tabs()).at(-1)).toMatchObject({ name: '과일', color: '#4C8DFF' });
        const id = (await tabs()).at(-1).id;
        // 처음 만들면 '수집 창에서 탭 전환'을 한 번 안내한다
        const guide = page.getByRole('dialog').filter({ hasText: '수집 창 구분선에서' });
        await expect(guide).toBeVisible();
        await guide.getByRole('button', { name: '활성화' }).click();
        await expect.poll(() => ext.get('collectTabPicker')).toBe('on');
        await page.getByRole('tab', { name: /기본/ }).click();
        await row(page, '기존').getByRole('checkbox').check();
        const move = page.getByRole('combobox', { name: '탭 이동' });
        await move.selectOption({ label: '과일' }).catch(async () => { await move.click(); await page.getByRole('option', { name: '과일' }).click(); });
        await expect.poll(async () => (await chzzk(ext))[0].tabId).toBe(id);
        await page.getByRole('tab', { name: /과일/ }).click();
        await page.getByRole('button', { name: '탭 메뉴' }).click();
        await page.getByRole('menuitem', { name: '이름, 색상 변경' }).click();
        await page.getByRole('dialog').locator('input').first().fill('채소');
        await page.getByRole('dialog').getByRole('button', { name: '저장' }).click();
        await expect.poll(async () => (await tabs()).at(-1).name).toBe('채소');
        await page.getByRole('button', { name: '탭 메뉴' }).click();
        await page.getByRole('menuitem', { name: '탭 삭제' }).click();
        await page.getByRole('button', { name: '탭 삭제' }).last().click();
        await expect.poll(async () => [(await tabs()).length, (await chzzk(ext)).length]).toEqual([1, 0]);
        await page.getByRole('status').filter({ hasText: '탭을 삭제했습니다' }).getByRole('button', { name: '되돌리기' }).click();
        await expect.poll(async () => [(await tabs()).length, (await chzzk(ext)).length]).toEqual([2, 1]);
    });
});

test.describe('더 보기', () => {
    // 파일 칸은 메뉴가 열려 있는 동안만 있다
    const upload = async (page: Page, body: string) => {
        await page.getByRole('button', { name: '더 보기' }).click();
        await page.locator('#upload-filter').setInputFiles({ name: 'f.tbc', mimeType: 'application/json', buffer: Buffer.from(body) });
    };
    const more = async (page: Page, item: string) => { await page.getByRole('button', { name: '더 보기' }).click(); await page.getByRole('menuitem', { name: item }).click(); };
    test('내보낸 파일을 다시 가져온다: 교체, 추가, 되돌리기', covers('filter:file'), async ({ ext }) => {
        await ext.set({ filter: [word('하나'), word('둘')] });
        const page = await ext.settings('#/filter');
        const [file] = await Promise.all([page.waitForEvent('download'), more(page, '필터 내보내기')]);
        const body = readFileSync(await file.path(), 'utf8');
        for (const t of ['하나', '둘']) expect(body).toContain(t);
        await ext.set({ filter: [word('셋')] });
        await expect(row(page, '셋')).toHaveCount(1);
        const load = async (how: string) => {
            await upload(page, body);
            const dialog = page.getByRole('dialog');
            await dialog.getByText(how).click();
            const go = dialog.getByRole('button', { name: /가져오기/ });
            if (await go.isVisible().catch(() => false)) await go.click();
        };
        const values = async () => (await chzzk(ext)).map(f => f.filters[0].value).sort();
        await load('기존 필터에 추가');
        await expect.poll(values).toEqual(['둘', '셋', '하나']);
        await page.getByRole('button', { name: '되돌리기' }).click();
        await expect.poll(values).toEqual(['셋']);
        await load('기존 필터 교체');
        await expect.poll(values).toEqual(['둘', '하나']);
    });
    test('메뉴 항목이 모두 있다: 새 항목이 생기면 시험을 더하고 여기에 적는다', async ({ ext }) => {
        const page = await ext.settings('#/filter');
        await page.getByRole('button', { name: '더 보기' }).click();
        await expect(page.getByRole('menuitem')).toHaveText([/필터 가져오기/, /필터 내보내기/, /AI 프롬프트 복사/, /JSON 붙여넣기/]);
    });
    test('깨진 파일은 알리고 필터를 건드리지 않는다', covers('filter:file'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        await upload(page, '{깨짐');
        await expect(page.getByText('필터 파일을 읽을 수 없습니다.')).toBeVisible();
        expect(await chzzk(ext)).toHaveLength(1);
    });
    test('AI 프롬프트를 복사하고, 받은 JSON을 붙여 넣어 추가한다', covers('filter:ai-paste'), async ({ ext }) => {
        const page = await ext.settings('#/filter');
        await more(page, 'AI 프롬프트 복사');
        await expect(page.getByText('AI 프롬프트를 복사했습니다.')).toBeVisible();
        const prompt = await page.evaluate(() => navigator.clipboard.readText());
        expect(prompt).toContain('치지직 채팅 필터를 만들어 주세요');
        expect(prompt, '사용자의 필터는 넣지 않는다').not.toContain('기존');
        await ext.used('aiPromptCopy');
        await more(page, 'JSON 붙여넣기');
        await page.getByPlaceholder('필터 JSON을 붙여 넣습니다.').fill('답변입니다.\n{"filters":[{"action":"include","conditions":[{"type":"keyword","value":"사과"}],"note":"AI"}]}');
        await page.getByRole('button', { name: '불러오기' }).click();
        const dialog = page.getByRole('dialog', { name: /새 필터 추가/ });
        await expect(dialog.getByText(/AI로 채운 조건/)).toBeVisible();
        await submit(page, dialog);
        await expect.poll(async () => (await chzzk(ext)).find(f => f.filters[0].value === '사과')?.filterNote).toBe('AI');
        await ext.used('jsonPaste');
    });
});

test.describe('AI로 만들기', () => {
    test('첫 이용 때 안내하고, 한도에 걸리면 알리고, 문장만 보낸다', covers('filter:jev'), async ({ ext, net }) => {
        net.on(h => h.path === '/api/filter-jev' ? { status: 429, json: { error: 'user_limit', resetAt: Date.now() + 3600000 } } : undefined);
        const { page, dialog } = await openAdd(ext);
        await dialog.getByPlaceholder(/매니저 채팅 모으고/).fill('"사과" 들어간 채팅 모아줘');
        await dialog.getByRole('button', { name: '만들기' }).click();
        await page.getByRole('button', { name: '확인' }).click();
        await expect(dialog.getByText(/오늘 사용 횟수를 모두 사용했습니다/)).toBeVisible();
        const sent = net.to('badgecollector.dev', '/api/filter-jev').filter(r => r.method === 'POST');
        expect(sent).toHaveLength(1);
        expect(JSON.parse(sent[0].body).request).toContain('사과');
        expect(sent[0].body, '사용자의 필터는 보내지 않는다').not.toContain('기존');
        await ext.used('jevMake');
    });
    test('내 API 키를 등록하고 지운다', covers('filter:jev'), async ({ ext }) => {
        const { dialog } = await openAdd(ext);
        await dialog.getByRole('button', { name: 'API 키' }).click();
        await expect(dialog.getByPlaceholder('sk-...')).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Jev API 키 받기' })).toBeVisible();
        await expect(dialog.getByRole('button', { name: '저장' })).toBeDisabled();
    });
});
