import { readFileSync } from 'fs';
import { covers, everything, expect, LIVE_CHANNEL, switchOf, test } from './harness';
import { OTHER_CHANNEL } from './hosts/chzzk';

const BADGE = 'https://ssl.pstatic.net/static/nng/glive/icon/manager.png';
const ME = 'e'.repeat(32);

test('보관함은 꺼져 있고, 켜면 수집한 채팅만 보관한다', covers('archive'), async ({ ext, open }) => {
    const { word } = await import('./harness');
    await ext.set({ filter: [word('사과')] });
    const host = await open();
    await host.say('사과 끄고');
    await expect(host.rows).toHaveCount(1);
    const page = await ext.settings('#/archive');
    await expect(page.getByText('보관된 채팅이 없습니다.')).toBeVisible();
    await switchOf(page, '보관하기').click();
    await expect.poll(async () => (await ext.get('chatArchive'))?.enabled).toBe(true);
    await page.waitForTimeout(200);
    await host.say('사과 켜고', '배');
    await expect(async () => { await page.getByRole('button', { name: '새로고침' }).click(); await expect(page.getByText('시험방송')).toBeVisible({ timeout: 500 }); }).toPass({ timeout: 10000 });
    await page.getByText('시험방송').click();
    await expect(page.getByText('사과 켜고')).toBeVisible();
    await expect(page.getByText('배', { exact: true })).toHaveCount(0);
    await ext.used('archiveOpen');
});
test('채널을 옮긴 뒤 앞 채널에서 늦게 온 채팅은 앞 채널에 보관한다', covers('archive:channel-move'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chatArchive: { enabled: true, days: 30 } });
    const host = await open();
    await host.say('앞 채널');
    await host.page.evaluate(id => (window as any).fake.go(`/live/${id}`), OTHER_CHANNEL);
    await host.chat({ text: '늦게 온 앞 채널', old: true, native: false });
    await host.say('새 채널');
    const kept = () => ext.evaluate(() => new Promise<string[]>(done => {
        const req = indexedDB.open('tbc-chat-archive');
        req.onsuccess = () => {
            const all = req.result.transaction('chats').objectStore('chats').getAll();
            all.onsuccess = () => { req.result.close(); done(all.result.map((c: any) => `${c.channel.split(':')[1]} ${c.text}`).sort()); };
        };
    }));
    await expect.poll(kept, { timeout: 10000 }).toEqual([`${LIVE_CHANNEL} 늦게 온 앞 채널`, `${LIVE_CHANNEL} 앞 채널`, `${OTHER_CHANNEL} 새 채널`].sort());
});
test('보관 기간을 바꾼다', covers('archive:days'), async ({ ext }) => {
    const page = await ext.settings('#/archive');
    const days = page.getByRole('combobox', { name: '보관 기간' });
    await days.selectOption({ label: '90일' }).catch(async () => { await days.click(); await page.getByRole('option', { name: '90일' }).click(); });
    await expect.poll(async () => (await ext.get('chatArchive'))?.days).toBe(90);
});
test.describe('보관된 채팅', () => {
    test.beforeEach(async ({ ext }) => { await ext.set({ filter: [everything()], chatArchive: { enabled: true, days: 30 } }); });
    async function filled({ ext, open }: any) {
        const host = await open();
        await host.chat({ nick: '홍길동', text: '사과 이야기', badges: [BADGE] });
        await host.chat({ nick: '김철수', text: '바나나 이야기' });
        await host.chat({ nick: '이영희', text: '=1+1' });
        await expect(host.rows).toHaveCount(3);
        const page = await ext.settings('#/archive');
        await expect(async () => { await page.getByRole('button', { name: '새로고침' }).click(); await expect(page.getByText('채팅 3개')).toBeVisible({ timeout: 500 }); }).toPass({ timeout: 10000 });
        await page.getByText('시험방송').click();
        await expect(page.getByText('사과 이야기')).toBeVisible();
        return { host, page };
    }
    test('검색하고 배지로 거른다', covers('archive:search'), async ({ ext, open }) => {
        const { page } = await filled({ ext, open });
        await page.getByRole('textbox', { name: '닉네임, 채팅 검색' }).fill('김철수');
        await expect(page.getByText('사과 이야기')).toHaveCount(0);
        await expect(page.getByText('바나나 이야기')).toBeVisible();
        await ext.used('archiveSearch');
        await page.getByRole('textbox', { name: '닉네임, 채팅 검색' }).fill('');
        await page.getByRole('group', { name: '배지로 거르기' }).getByRole('button').first().click();
        await expect(page.getByText('바나나 이야기')).toHaveCount(0);
        await expect(page.getByText('사과 이야기')).toBeVisible();
    });
    test('TXT, CSV로 내보낸다', covers('archive:export'), async ({ ext, open }) => {
        const { page } = await filled({ ext, open });
        for (const kind of ['TXT', 'CSV']) {
            const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: kind }).click()]);
            expect(file.suggestedFilename()).toMatch(new RegExp(`시험방송.*\\.${kind.toLowerCase()}$`));
            const body = readFileSync(await file.path(), 'utf8');
            for (const t of ['홍길동', '사과 이야기', '바나나 이야기']) expect(body).toContain(t);
            if (kind === 'CSV') expect(body, '엑셀이 수식으로 읽지 않게').not.toMatch(/,"?=1\+1/);
        }
        await ext.used('archiveExport');
    });
    test('고른 채팅을 이미지로 저장한다', covers('archive:capture'), async ({ ext, open }) => {
        const { page } = await filled({ ext, open });
        await page.getByRole('button', { name: '캡처' }).click();
        await page.getByText('사과 이야기').click();
        const save = page.getByRole('button', { name: '이미지로 저장' });
        await expect(save).toBeEnabled();
        await save.click();
        await expect.poll(async () => ext.evaluate(async () => (await (globalThis as any).chrome.downloads.search({ limit: 1, orderBy: ['-startTime'] }))[0]?.mime ?? null), { timeout: 10000 }).toBe('image/png');
    });
    test('나중에 가려진 채팅은 보관한 글도 지운다', covers('archive:blind'), async ({ ext, open }) => {
        const host = await open();
        const time = Date.now();
        await host.chat({ uid: ME, time, text: '나쁜 말' });
        await host.chat({ text: '좋은 말' });
        await host.page.waitForTimeout(2300);
        await host.page.evaluate(([u, t]) => (window as any).fake.blind(u, t), [ME, time] as const);
        await host.page.waitForTimeout(2300);
        const page = await ext.settings('#/archive');
        await page.getByText('시험방송').click();
        await expect(page.getByText('좋은 말')).toBeVisible();
        await expect(page.getByText('나쁜 말')).toHaveCount(0);
        await expect(page.getByText('가려진 채팅')).toBeVisible();
    });
    test('새로고침 전에 보관한 채팅도 나중에 가려지면 글을 지운다', covers('archive:blind'), async ({ ext, open }) => {
        const host = await open();
        const time = Date.now();
        await host.chat({ uid: ME, time, text: '나쁜 말' });
        await host.chat({ text: '좋은 말' });
        await host.page.waitForTimeout(2300);
        await host.page.reload();
        await host.page.waitForFunction(() => (window as any).fake?.ready);
        await expect(host.pane).toHaveCount(1);
        await host.page.evaluate(([u, t]) => (window as any).fake.blind(u, t), [ME, time] as const);
        await host.page.waitForTimeout(2300);
        const page = await ext.settings('#/archive');
        await page.getByText('시험방송').click();
        await expect(page.getByText('좋은 말')).toBeVisible();
        await expect(page.getByText('나쁜 말')).toHaveCount(0);
        await expect(page.getByText('가려진 채팅')).toBeVisible();
    });
    test('채널을 지운다, 보관함을 비운다', covers('archive:delete'), async ({ ext, open }) => {
        const { page } = await filled({ ext, open });
        await page.getByRole('button', { name: '이 채널 삭제' }).click();
        await page.getByRole('dialog').getByRole('button', { name: '삭제' }).click();
        await expect(page.getByText('보관된 채팅이 없습니다.')).toBeVisible();
        const again = await filled({ ext, open });
        await again.page.goto(again.page.url().replace(/#.*/, '#/archive'));
        await again.page.getByText('보관함 비우기').click();
        await again.page.getByRole('dialog').getByRole('button', { name: '삭제' }).click();
        await expect(again.page.getByText('보관된 채팅이 없습니다.')).toBeVisible();
    });
});
test('내 채팅: 로그인한 사람의 채팅만 필터와 관계없이 기록한다', covers('mychats'), async ({ ext, open, net }) => {
    net.on(h => h.path.includes('/user/getUserStatus') ? { json: { code: 200, content: { loggedIn: true, userIdHash: ME } } } : undefined);
    await ext.set({ filter: [] });
    const page = await ext.settings('#/my-chats');
    await switchOf(page, '기록하기').click();
    await page.waitForTimeout(300);
    const host = await open();
    await host.page.evaluate(() => (window as any).fake.me());
    await host.page.waitForTimeout(200);
    await host.chat({ uid: ME, nick: '나', text: '내가 쓴 채팅' });
    await host.chat({ text: '남이 쓴 채팅' });
    await expect(async () => { await page.getByRole('button', { name: '새로고침' }).click(); await expect(page.getByText('시험방송')).toBeVisible({ timeout: 500 }); }).toPass({ timeout: 10000 });
    await page.getByText('시험방송').click();
    await expect(page.getByText('내가 쓴 채팅')).toBeVisible();
    await expect(page.getByText('남이 쓴 채팅')).toHaveCount(0);
});
