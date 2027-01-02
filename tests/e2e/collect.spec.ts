import { LIVE_CHANNEL, covers, everything, expect, filter, test, word } from './harness';
import { OTHER_CHANNEL } from './hosts/chzzk';

/** 필터가 채팅을 고르는 일. 조건 종류마다, 수집 경로마다 */
const BADGE = 'https://ssl.pstatic.net/static/nng/glive/icon/manager.png';
const SMILE = { smile: 'https://ssl.pstatic.net/emoji.png' };
const MOD = '3267646d-33f0-4b17-b3df-f923a41db1d0';

for (const [mode, flag] of [['소켓', '1'], ['HTML', '0']] as const) {
    test.describe(`치지직 ${mode} 경로`, () => {
        const init = `try { localStorage.setItem('tbc:socket-render','${flag}') } catch {}`;
        const cases: [string, ReturnType<typeof filter>[], object, object, string[]][] = [
            ['키워드', [word('사과')], { text: '사과 먹자' }, { text: '바나나 먹자' }, ['collect:filters']],
            ['닉네임', [filter({ category: 'name', value: '홍길동' })], { nick: '홍길동', text: '맞음' }, { nick: '홍길동2', text: '아님' }, ['collect:filters']],
            ['사람(ID)', [filter({ category: 'name', value: '옛이름', userId: 'e'.repeat(32) })], { uid: 'e'.repeat(32), nick: '새이름', text: '맞음' }, { nick: '옛이름', text: '아님' }, ['collect:filters']],
            ['배지', [filter({ category: 'badge', value: BADGE, badgeName: '매니저' })], { badges: [BADGE], text: '맞음' }, { text: '아님' }, ['collect:filters']],
            ['종류: 후원', [filter({ category: 'kind', value: 'donation' })], { type: 10, amount: 1000, text: '후원합니다' }, { text: '일반' }, ['collect:filters']],
            ['종류: 후원 금액 이상', [filter({ category: 'kind', value: 'donation', min: '10000' })], { type: 10, amount: 10000, text: '만 원 후원' }, { type: 10, amount: 9000, text: '구천 원 후원' }, ['collect:kind-min']],
            ['종류: 구독자', [filter({ category: 'kind', value: 'subscriber' })], { months: 1, text: '구독자 채팅' }, { type: 11, text: '비구독자 채팅' }, ['collect:kind-min']],
            ['종류: 구독 개월 이상', [filter({ category: 'kind', value: 'subscriber', min: '12' })], { months: 12, text: '열두 달' }, { months: 11, text: '열한 달' }, ['collect:kind-min']],
            ['종류: 구독 알림', [filter({ category: 'kind', value: 'subscription' })], { type: 11, text: '구독했습니다' }, { text: '일반' }, ['collect:filters']],
            ['종류: 이모티콘만', [filter({ category: 'kind', value: 'emote_only' })], { nick: '이모티콘님', text: '{:smile:}', emojis: SMILE }, { text: '글자 {:smile:}', emojis: SMILE }, ['collect:filters']],
            ['조건이 여럿이면 모두 맞아야', [filter([{ category: 'keyword', value: '사과' }, { category: 'name', value: '홍길동' }])], { nick: '홍길동', text: '사과 둘다' }, { text: '사과 하나만' }, []],
            ['불일치 조건', [filter([{ category: 'keyword', value: '사과' }, { category: 'name', value: '홍길동', type: 'exclude' }])], { text: '사과 맞음' }, { nick: '홍길동', text: '사과 아님' }, []],
            ['제외 필터가 수집보다 앞선다', [word('사과'), word('독', { filterType: 'exclude' })], { text: '맛있는 사과' }, { text: '독 사과' }, ['collect:filters']],
            ['꺼짐 필터는 쓰이지 않는다', [word('사과', { filterType: 'sleep' }), word('배')], { text: '배 먹자' }, { text: '사과 먹자' }, ['collect:filters']],
            ['적용 채널이 다르면 쓰이지 않는다', [word('사과', { filterChannelId: OTHER_CHANNEL }), word('배', { filterChannelId: LIVE_CHANNEL })], { text: '배 먹자' }, { text: '사과 먹자' }, ['collect:filters']],
            ['다른 플랫폼 필터는 쓰이지 않는다', [word('사과', { platform: 'twitch' }), word('배')], { text: '배 먹자' }, { text: '사과 먹자' }, []],
        ];
        for (const [name, filters, yes, no, ids] of cases) {
            test(name, covers('collect:filters', ...ids.filter(i => i === 'collect:kind-min')), async ({ ext, open }) => {
                await ext.set({ filter: filters });
                const host = await open('chzzk', undefined, { init });
                await expect(host.pane).toBeVisible();
                await host.chat(no);
                await host.chat(yes);
                await expect(host.rows).toHaveCount(1);
                const { nick, text } = yes as { nick?: string; text: string };
                await expect(host.rows).toContainText(text.startsWith('{') ? nick! : text);
                await host.page.waitForTimeout(1300); // 원본을 기다렸다 직접 그리는 시간(1.2초)이 지나도 하나
                await expect(host.rows).toHaveCount(1);
            });
        }
    });
}

test('치지직: 원본 줄이 없어도 소켓으로 받은 채팅을 직접 그린다', covers('collect:socket-only'), async ({ ext, open }) => {
    await ext.set({ filter: [word('사과')] });
    const host = await open();
    await host.chat({ text: '사과 소켓만', native: false });
    await host.expectOnly(['사과 소켓만'], []);
});
test('치지직: 소켓 신호가 없어도 원본 줄로 수집한다', covers('collect:html-fallback'), async ({ ext, open }) => {
    await ext.set({ filter: [word('사과')] });
    const host = await open('chzzk', undefined, { init: `Object.defineProperty(window, 'WebSocket', { value: class extends EventTarget {} })` });
    await host.chat({ text: '사과 원본만', socket: false });
    await host.expectOnly(['사과 원본만'], []);
});
// 확장보다 먼저 그려진 채팅. 소켓 탭의 기록을 달라고 하지 않았고, 화면의 줄에는 표시를 붙이지 않아 모두 빠졌다 (2027-01-01)
for (const [name, platform, path, before] of [
    ['치지직 소켓 경로', 'chzzk', undefined, ''],
    ['치지직 HTML 경로', 'chzzk', undefined, `Object.defineProperty(window, 'WebSocket', { value: class extends EventTarget {} });`],
    ['치지직 다시보기', 'chzzk', '/video/123', ''],
    ['트위치', 'twitch', undefined, ''],
    ['트위치 다시보기', 'twitch', '/videos/123', ''],
] as const) test(`${name}: 페이지를 열 때 이미 화면에 있던 채팅도 필터를 적용해 수집한다`, covers('collect:on-screen'), async ({ ext, open }) => {
    await ext.set({ filter: [word('사과', { platform })] });
    const host = await open(platform, path, { init: `${before} document.addEventListener('DOMContentLoaded', () => {
        fake.connect?.();
        ['사과 하나', '배', '사과 둘'].forEach((text, i) => fake.chat({ text, now: true, uid: String(i).repeat(32), playerTime: i }));
    })` });
    await expect(host.rows).toHaveCount(2);
    await host.chat({ text: '사과 셋' });
    await expect(host.rows).toHaveCount(3);
    await host.page.waitForTimeout(1500);
    expect((await host.rows.allTextContents()).map(t => /사과 .*/.exec(t)?.[0].trim())).toEqual(['사과 하나', '사과 둘', '사과 셋']);
});
test('치지직: 운영자가 가린 채팅은 수집 창에서도 가린다', covers('collect:blind'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    const uid = 'e'.repeat(32), time = Date.now();
    await host.chat({ uid, time, text: '나쁜 말', native: false });
    await expect(host.row('나쁜 말')).toHaveCount(1);
    await host.page.evaluate(([u, t]) => (window as any).fake.blind(u, t), [uid, time] as const);
    await expect(host.row('나쁜 말')).toHaveCount(0);
    await expect(host.rows).toHaveCount(1);
});
for (const [name, init] of [['소켓', undefined], ['HTML 경로', `try { localStorage.setItem('tbc:socket-render','0') } catch {}`]] as const)
    test(`치지직 ${name}: 클린봇이 가린 채팅은 누르면 원문이 보이고, 원문 표시로 바꾸면 보는 중에도, 새로고침 뒤에도 바로 보인다`, covers('collect:cleanbot'), async ({ ext, open }) => {
        await ext.set({ filter: [everything()], chatPersistence: 'on' });
        const host = await open('chzzk', undefined, { init });
        await host.page.evaluate(() => { const f = (window as any).fake; f.chat({ text: '나쁜 말', status: 'CBOTBLIND' }); f.chat({ text: '보통 말' }); });
        const body = host.pane.getByText('나쁜 말');
        await expect(host.rows).toHaveCount(2);
        await expect(body).toBeHidden();
        await host.pane.getByText('클린봇이 부적절한 표현을 감지했습니다').click();
        await expect(body).toBeVisible();
        await ext.set({ chzzkCleanbot: 'show' });
        await expect(host.pane.locator('details')).toHaveCount(0);
        await expect(body).toBeVisible();
        await host.page.waitForTimeout(2500); // 저장 간격(2초)
        await host.page.reload();
        await expect(body).toBeVisible();
        await ext.set({ chzzkCleanbot: 'fold' });
        await expect(body).toBeHidden();
        await expect(host.rows).toHaveCount(2);
    });
test('치지직에서 클린봇을 꺼 둔 사용자는 원문 표시로 시작하고, 그 뒤에는 치지직 설정을 따라가지 않는다', covers('collect:cleanbot'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chatPersistence: 'on' });
    const host = await open('chzzk', undefined, { init: `try { localStorage.getItem('cleanbot') ?? localStorage.setItem('cleanbot', 'false') } catch {}` });
    await host.page.evaluate(() => (window as any).fake.chat({ text: '나쁜 말', status: 'CBOTBLIND' }));
    const body = host.pane.getByText('나쁜 말');
    await expect(body).toBeVisible();
    await host.page.waitForTimeout(2500); // 저장 간격(2초)
    await host.page.evaluate(() => localStorage.setItem('cleanbot', 'true'));
    await host.page.reload();
    await expect(body).toBeVisible();
    // 직접 고른 값은 치지직에서 꺼 두었어도 그대로다
    await ext.set({ chzzkCleanbot: 'fold' });
    await host.page.evaluate(() => localStorage.setItem('cleanbot', 'false'));
    await host.page.reload();
    await expect(host.rows).toHaveCount(1);
    await expect(body).toBeHidden();
});
test('치지직 HTML 경로: 수집한 뒤에 가려진 채팅을 따라 가리고, 클린봇이 가린 것은 누르면 원문이 보인다', covers('collect:blind', 'collect:cleanbot'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open('chzzk', undefined, { init: `try { localStorage.setItem('tbc:socket-render','0') } catch {}` });
    const a = 'e'.repeat(32), b = 'f'.repeat(32), time = Date.now();
    await host.chat({ uid: a, time, text: '운영자가 가릴 말' });
    await host.chat({ uid: b, time: time + 1, text: '클린봇이 가릴 말' });
    await host.say('괜찮은 말');
    await expect(host.rows).toHaveCount(3);
    await host.page.evaluate(([a, b, t]) => { const f = (window as any).fake; f.blind(a, t); f.blind(b, Number(t) + 1, 'CBOTBLIND'); }, [a, b, time] as const);
    await expect(host.row('운영자가 가릴 말')).toHaveCount(0);
    await expect(host.row('블라인드 처리된 메시지입니다')).toHaveCount(1);
    const body = host.pane.getByText('클린봇이 가릴 말');
    await expect(body).toBeHidden();
    await host.pane.getByText('클린봇이 부적절한 표현을 감지했습니다').click();
    await expect(body).toBeVisible();
    await expect(host.row('괜찮은 말')).toHaveCount(1);
});
test('치지직: 새로고침 전에 수집한 채팅도 나중에 가려지면 가린다', covers('collect:blind'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    const first = 'e'.repeat(32), second = 'f'.repeat(32), time = Date.now();
    await host.chat({ uid: first, time, nick: '원본줄', text: '나쁜 말 하나' });
    await host.chat({ uid: second, time: time + 1, nick: '직접그림', text: '나쁜 말 둘', native: false });
    await host.say('괜찮은 말');
    await expect(host.rows).toHaveCount(3);
    await host.page.waitForTimeout(2500); // 저장 간격(2초)
    await host.page.reload();
    await expect(host.row('나쁜 말')).toHaveCount(2);
    await host.page.waitForFunction(() => (window as any).fake?.ready);
    await host.page.evaluate(([a, b, t]) => { (window as any).fake.blind(a, t); (window as any).fake.blind(b, Number(t) + 1); }, [first, second, time] as const);
    await expect(host.row('나쁜 말')).toHaveCount(0);
    await expect(host.row('블라인드 처리된 메시지입니다')).toHaveCount(2);
    await expect(host.row('원본줄')).toHaveCount(1);
    await expect(host.row('괜찮은 말')).toHaveCount(1);
    // 저장본도 가려져, 다시 새로고침해도 원문이 돌아오지 않는다
    await host.page.waitForTimeout(2500);
    await host.page.reload();
    await expect(host.row('블라인드 처리된 메시지입니다')).toHaveCount(2);
    await expect(host.row('나쁜 말')).toHaveCount(0);
});
test('치지직: 이미 수집한 채팅의 작성자를 차단하면 접고, 차단을 풀면 되돌린다', covers('collect:block-list'), async ({ ext, open, net }) => {
    const uid = 'e'.repeat(32);
    let blocked: string[] = [];
    net.on(h => h.path.includes('/privateUserBlocks/allUserIdHash') ? { json: { code: 200, content: blocked } } : undefined);
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.chat({ uid, nick: '영희', text: '차단 전 원본' });
    await host.chat({ uid, nick: '영희', text: '차단 전 직접', native: false });
    await host.say('다른 사람');
    await expect(host.rows).toHaveCount(3);
    const text = host.pane.getByText('차단 전 원본'), notice = host.pane.getByText('차단한 사용자의 채팅입니다');
    await expect(text).toBeVisible();
    blocked = [uid];
    await host.page.evaluate(() => (window as any).fake.blocks());
    await expect(notice).toHaveCount(2);
    await expect(text).toBeHidden();
    await expect(host.pane.getByText('차단 전 직접')).toBeHidden();
    await expect(host.row('영희')).toHaveCount(2);
    await expect(host.pane.getByText('다른 사람')).toBeVisible();
    await host.pane.locator('details', { hasText: '차단 전 원본' }).locator('summary').click();
    await expect(text).toBeVisible();
    blocked = [];
    await host.page.evaluate(() => (window as any).fake.blocks());
    await expect(notice).toHaveCount(0);
    await expect(text).toBeVisible();
    await expect(host.pane.getByText('차단 전 직접')).toBeVisible();
});
test('치지직: 원본을 기다리는 사이 차단 목록이 오면 넣지 않는다', covers('collect:block-list'), async ({ ext, open, net }) => {
    const uid = 'e'.repeat(32);
    net.on(h => h.path.includes('/privateUserBlocks/allUserIdHash') ? { json: { code: 200, content: [uid] } } : undefined);
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.chat({ uid, nick: '영희', text: '목록보다 먼저', native: false });
    await host.page.evaluate(() => (window as any).fake.blocks());
    await host.say('다른 사람');
    await expect(host.row('다른 사람')).toHaveCount(1);
    await host.page.waitForTimeout(1800);
    await expect(host.row('영희')).toHaveCount(0);
});
test('치지직: 차단한 사람의 채팅은 수집하지 않는다', covers('collect:block-list'), async ({ ext, open, net }) => {
    const blocked = 'e'.repeat(32);
    net.on(h => h.path.includes('/privateUserBlocks/allUserIdHash') ? { json: { code: 200, content: [blocked] } } : undefined);
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.page.evaluate(() => (window as any).fake.blocks());
    // 치지직은 차단한 사람의 줄을 그리지 않는다
    await host.chat({ uid: blocked, text: '차단한 사람', native: false });
    await host.say('다른 사람');
    await expect(host.row('다른 사람')).toHaveCount(1);
    await host.page.waitForTimeout(1500);
    await expect(host.row('차단한 사람')).toHaveCount(0);
});
test('치지직: 다른 채널로 이동하면 앞 채널의 채팅을 비우고 새 채널을 수집한다', covers('collect:channel-move'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.say('앞 채널');
    await expect(host.row('앞 채널')).toHaveCount(1);
    await host.page.evaluate(id => (window as any).fake.go(`/live/${id}`), OTHER_CHANNEL);
    await expect(host.row('앞 채널')).toHaveCount(0);
    await expect(host.pane).toHaveCount(1);
    await host.say('새 채널');
    await host.expectOnly(['새 채널'], ['앞 채널']);
});
test('치지직: 다른 채널로 이동한 뒤 앞 채널의 채팅이 새 채널의 수집 창에 들어가지 않는다', covers('collect:channel-move'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    await host.say('앞 채널');
    await expect(host.row('앞 채널')).toHaveCount(1);
    // 원본이 그려지기를 기다리는 동안 채널을 옮긴다
    await host.chat({ text: '옮기기 직전', native: false });
    await host.page.evaluate(id => (window as any).fake.go(`/live/${id}`), OTHER_CHANNEL);
    await expect(host.row('앞 채널')).toHaveCount(0);
    // 앞 채널의 소켓은 닫히기 전까지 채팅이 더 온다
    await host.chat({ text: '늦게 온 앞 채널', old: true, native: false });
    await host.say('새 채널');
    await expect(host.row('새 채널')).toHaveCount(1);
    // 원본을 기다리는 시간(1.2초)이 지나도 들어오지 않아야 한다
    await host.page.waitForTimeout(2000);
    await expect(host.row('옮기기 직전')).toHaveCount(0);
    await expect(host.row('늦게 온 앞 채널')).toHaveCount(0);
    await expect(host.row('새 채널')).toHaveCount(1);
});
test('치지직: 떠나기 직전에 수집한 채팅과 가림도 돌아왔을 때 남아 있다', covers('collect:channel-move', 'persistence', 'collect:blind'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open();
    const uid = 'e'.repeat(32), time = Date.now();
    await host.chat({ uid, time, text: '나쁜 말' });
    await expect(host.row('나쁜 말')).toHaveCount(1);
    await host.page.waitForTimeout(2500); // 저장 간격(2초)
    await host.page.evaluate(([u, t]) => (window as any).fake.blind(u, t), [uid, time] as const);
    await host.say('떠나기 직전');
    await expect(host.row('떠나기 직전')).toHaveCount(1);
    await expect(host.row('블라인드 처리된 메시지입니다')).toHaveCount(1);
    const go = (id: string) => host.page.evaluate(i => (window as any).fake.go(`/live/${i}`), id);
    await go(OTHER_CHANNEL);
    await expect(host.rows).toHaveCount(0);
    await host.say('다른 채널');
    await expect(host.row('다른 채널')).toHaveCount(1);
    await go(LIVE_CHANNEL);
    await expect(host.row('떠나기 직전')).toHaveCount(1);
    await expect(host.row('블라인드 처리된 메시지입니다')).toHaveCount(1);
    await expect(host.rows).toHaveCount(2);
});
test('치지직 HTML 경로: 주소가 바뀐 뒤 그려진 앞 채널의 줄은 들어가지 않고, 다른 채널이 적힌 정상 채팅은 들어간다', covers('collect:channel-move'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open('chzzk', undefined, { init: `try { localStorage.setItem('tbc:socket-render','0') } catch {}` });
    await host.say('앞 채널');
    await expect(host.row('앞 채널')).toHaveCount(1);
    await host.page.evaluate(id => history.pushState({}, '', `/live/${id}`), OTHER_CHANNEL);
    await expect(host.rows).toHaveCount(0);
    await host.page.waitForTimeout(400);
    await host.say('늦은 앞 채널');
    await host.chat({ text: '새 채널', from: OTHER_CHANNEL });
    await host.chat({ text: '적힌 채널이 다른 채팅', from: 'e'.repeat(32) });
    await host.expectOnly(['새 채널', '적힌 채널이 다른 채팅'], ['늦은 앞 채널']);
});
for (const persist of ['on', 'off']) for (const mode of ['floating', 'inline']) {
    test(`치지직: 표시 방식을 ${mode}로 바꾸는 순간 채널을 옮겨도 섞이지 않는다 (채팅 유지 ${persist})`, covers('collect:channel-move', 'setting:displayMode'), async ({ ext, open }) => {
        await ext.set({ filter: [everything()], chatPersistence: persist, displayMode: mode === 'floating' ? 'inline' : 'floating' });
        const host = await open();
        await host.say('앞 하나', '앞 둘');
        await expect(host.rows).toHaveCount(2);
        // 옛 창이 걷히는 순간 옮긴다
        await host.page.evaluate(id => {
            const pane = document.querySelector('#tbc-clone__chzzkui')!;
            new MutationObserver((_, o) => {
                if (pane.isConnected) return;
                o.disconnect();
                (window as any).fake.go(`/live/${id}`);
                (window as any).moved = true;
            }).observe(document, { childList: true, subtree: true });
        }, OTHER_CHANNEL);
        await ext.set({ displayMode: mode });
        await host.page.waitForFunction(() => (window as any).moved);
        await expect(host.pane).toBeAttached();
        await host.page.waitForTimeout(1000);
        await host.say('새 채널');
        await host.page.waitForTimeout(1300);
        await host.expectOnly(['새 채널'], ['앞 하나', '앞 둘']);
    });
}
// 방송을 옮겨도 호스트가 앞 방송의 줄을 바로 지우지 않을 때가 있다. 화면에 있는 줄을 다시 읽어도 처음 적은 채널을 따른다
test('치지직 다시보기: 다른 영상으로 옮긴 뒤 화면에 남은 앞 영상의 줄이 들어가지 않는다', covers('collect:vod', 'collect:channel-move'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    const host = await open('chzzk', '/video/111');
    await host.say('첫 영상');
    await expect(host.row('첫 영상')).toHaveCount(1);
    await host.page.evaluate(() => history.pushState({}, '', '/video/222'));
    await expect(host.rows).toHaveCount(0);
    await host.page.waitForTimeout(500);
    await host.say('둘째 영상');
    await host.expectOnly(['둘째 영상'], ['첫 영상']);
});
for (const persist of ['on', 'off']) test(`치지직: 홈에 들렀다 같은 방송으로 돌아오면 채팅이 남아 있고, 다시 받은 채팅이 두 번 들어가지 않는다 (채팅 유지 ${persist})`, covers('collect:channel-move', 'persistence'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()], chatPersistence: persist });
    const host = await open();
    const first = { text: '떠나기 전', uid: 'a'.repeat(32), time: Date.now() };
    await host.chat(first);
    await expect(host.rows).toHaveCount(1);
    await host.page.evaluate(() => { history.pushState({}, '', '/'); document.getElementById('root')!.innerHTML = '<main>치지직</main>'; });
    await host.page.waitForTimeout(1500);
    await host.page.evaluate(path => (window as any).fake.go(path), `/live/${LIVE_CHANNEL}`);
    await host.chat(first);
    await host.chat({ text: '돌아온 뒤' });
    await expect(host.pane).toBeVisible();
    await expect(host.rows).toHaveCount(2);
    await host.page.waitForTimeout(1500);
    await host.expectOnly(['떠나기 전', '돌아온 뒤'], []);
    await expect(host.rows).toHaveCount(2);
});

test('치지직: 페이지 이동 없이 채팅방이 다시 그려져도 수집한다', covers('collect:room-redraw'), async ({ ext, open }) => {
    await ext.set({ filter: [everything()] });
    // 소켓을 막아 원본 줄로만 수집한다. 페이지 쪽 관찰자도 새 채팅방에 다시 붙어야 한다
    const host = await open('chzzk', undefined, { init: `localStorage.setItem('tbc:socket-render', '0')` });
    await host.say('다시 그리기 전');
    await expect(host.row('다시 그리기 전')).toHaveCount(1);
    // 방송이 끝나 채팅방이 없어졌다가 다시 생긴다
    await host.page.evaluate(() => { document.getElementById('root')!.innerHTML = ''; });
    await host.page.waitForTimeout(2500);
    await host.page.evaluate(() => (window as any).fake.mount());
    await expect(host.pane).toHaveCount(1);
    await host.page.waitForTimeout(1500);
    await host.say('다시 그린 뒤');
    await expect(host.row('다시 그린 뒤')).toHaveCount(1);
});
test('치지직 다시보기 수집, 되감으면 비운다', covers('collect:vod'), async ({ ext, open }) => {
    await ext.set({ filter: [word('사과')] });
    const host = await open('chzzk', '/video/12345');
    await host.say('사과 하나', '바나나');
    await host.expectOnly(['사과 하나'], ['바나나']);
    await ext.used('vod');
    await host.page.evaluate(() => {
        const v = document.querySelector('video')!;
        v.currentTime = 100;
        v.dispatchEvent(new Event('timeupdate'));
        v.currentTime = 10;
        v.dispatchEvent(new Event('seeking'));
    });
    await expect(host.rows).toHaveCount(0);
});

test.describe('트위치', () => {
    const tw = { platform: 'twitch' };
    const cases: [string, ReturnType<typeof filter>, object, object][] = [
        ['키워드', word('apple', tw), { text: 'apple yes' }, { text: 'banana' }],
        ['닉네임', filter({ category: 'name', value: '닉' }, tw), { nick: '닉', text: 'yes' }, { text: 'no' }],
        ['아이디', filter({ category: 'name', value: 'loginid' }, tw), { login: 'loginid', text: 'yes' }, { text: 'no' }],
        ['배지', filter({ category: 'badge', value: MOD, badgeName: 'Moderator' }, tw), { badgeIds: [MOD], badges: { moderator: '1' }, text: 'yes' }, { text: 'no' }],
        ['종류: 구독 알림', filter({ category: 'kind', value: 'subscription' }, tw), { type: 15, text: 'yes' }, { text: 'no' }],
        ['종류: 비트', filter({ category: 'kind', value: 'bits' }, tw), { bits: 100, text: 'yes' }, { text: 'no' }],
        ['종류: 비트 수 이상', filter({ category: 'kind', value: 'bits', min: '100' }, tw), { bits: 100, text: 'yes' }, { bits: 50, text: 'no' }],
        ['종류: 구독 개월 이상', filter({ category: 'kind', value: 'subscriber', min: '12' }, tw), { badges: { subscriber: '9' }, dynamic: { subscriber: '13' }, text: 'yes' }, { badges: { subscriber: '9' }, dynamic: { subscriber: '11' }, text: 'no' }],
        ['종류: 이모티콘만', filter({ category: 'kind', value: 'emote_only' }, tw), { emoteOnly: true, text: 'yes' }, { text: 'no' }],
        ['적용 채널', word('a', { ...tw, filterChannelId: 'streamer' }), { text: 'a yes' }, { text: 'no' }],
    ];
    for (const [name, f, yes, no] of cases) {
        test(name, covers('collect', ...(name.endsWith('이상') ? ['collect:kind-min'] : [])), async ({ ext, open }) => {
            await ext.set({ filter: [f, word('a', { ...tw, filterChannelId: 'other' })] });
            const host = await open('twitch');
            await expect(host.pane).toBeVisible();
            await host.chat(no);
            await host.chat(yes);
            await expect(host.rows).toHaveCount(1);
            await expect(host.rows).toContainText('yes');
            await ext.used('twitch');
        });
    }
    test('주소가 바뀐 뒤 그려진 앞 채널의 줄은 들어가지 않고, 합동 방송의 다른 채널 채팅은 들어간다', covers('collect:channel-move'), async ({ ext, open }) => {
        await ext.set({ filter: [everything('twitch')] });
        const host = await open('twitch', '/Streamer');
        await host.chat({ text: '앞 채널', from: 'streamer' });
        await expect(host.row('앞 채널')).toHaveCount(1);
        await host.page.evaluate(() => history.pushState({}, '', '/other'));
        await expect(host.rows).toHaveCount(0);
        await host.page.waitForTimeout(500);
        await host.chat({ text: '늦은 앞 채널', from: 'streamer' });
        await host.chat({ text: '새 채널', from: 'other' });
        await host.chat({ text: '합동 방송', from: 'guest' });
        await host.expectOnly(['새 채널', '합동 방송'], ['늦은 앞 채널']);
    });

    test('다시보기', covers('collect:vod'), async ({ ext, open }) => {
        await ext.set({ filter: [word('apple', tw)] });
        const host = await open('twitch', '/videos/123');
        await host.say('apple yes', 'banana');
        await host.expectOnly(['apple yes'], ['banana']);
    });
    test('다른 다시보기로 옮기면 앞 영상의 채팅을 비운다', covers('collect:vod', 'collect:channel-move'), async ({ ext, open }) => {
        await ext.set({ filter: [everything('twitch')] });
        const host = await open('twitch', '/videos/111');
        await host.say('첫 영상');
        await expect(host.row('첫 영상')).toHaveCount(1);
        await host.page.evaluate(() => history.pushState({}, '', '/videos/222'));
        await expect(host.row('첫 영상')).toHaveCount(0);
        // 주소가 바뀌면 채팅 목록을 다시 찾는 데 0.1초쯤 걸리고, 그사이 올라온 줄은 아직 놓친다(notes #104)
        await host.page.waitForTimeout(500);
        await host.say('둘째 영상');
        await host.expectOnly(['둘째 영상'], ['첫 영상']);
    });
    test('채팅만 띄운 창에서도 그 채널로 판정하고 보관한다', covers('collect:filters', 'archive'), async ({ ext, open }) => {
        await ext.set({
            filter: [word('apple', { ...tw, filterChannelId: 'streamer' }), word('banana', { ...tw, filterChannelId: 'other' })],
            chatArchive: { enabled: true, days: 30 },
        });
        const host = await open('twitch', '/popout/streamer/chat');
        await host.say('banana', 'apple yes');
        await host.expectOnly(['apple yes'], ['banana']);
        const kept = () => ext.evaluate(() => new Promise<string[]>(done => {
            const req = indexedDB.open('tbc-chat-archive');
            req.onsuccess = () => {
                const all = req.result.transaction('chats').objectStore('chats').getAll();
                all.onsuccess = () => { req.result.close(); done(all.result.map((c: any) => `${c.channel} ${c.text}`)); };
            };
        }));
        await expect.poll(kept, { timeout: 10000 }).toEqual(['twitch:streamer:live apple yes']);
    });
});
test('치지직 다시보기: 채널용 필터와 그 필터만 있는 탭을 그 채널의 영상에 적용하고, 다른 채널의 영상으로 옮기면 적용하지 않는다', covers('collect:vod-channel'), async ({ ext, open, net }) => {
    const mine = 'c'.repeat(32), other = 'd'.repeat(32);
    net.on(h => {
        const no = /\/service\/v3\.1\/videos\/(\d+)$/.exec(h.path.split('?')[0])?.[1];
        return no ? { json: { code: 200, content: { videoNo: Number(no), channel: { channelId: no === '222' ? other : mine } } } } : undefined;
    });
    await ext.set({
        collectTabs: [{ id: 'default', name: '' }, { id: 't2', name: '채널 탭' }],
        filter: [word('공통'), word('사과', { filterChannelId: mine, filterChannelName: '시험방송' }), word('포도', { filterChannelId: mine, tabId: 't2' })],
    });
    const host = await open('chzzk', '/video/111');
    await host.say('공통 하나', '사과 하나', '배 하나');
    await host.expectOnly(['공통 하나', '사과 하나'], ['배 하나']);
    const popup = await ext.popup(host.page);
    await popup.getByRole('button', { name: /수집 창 탭/ }).click();
    await expect(popup.getByRole('option', { name: '채널 탭' })).toBeVisible();
    await popup.close();
    await host.page.evaluate(() => (window as any).fake.go('/video/222'));
    await host.page.waitForTimeout(1500);
    await host.say('공통 둘', '사과 둘');
    await host.expectOnly(['공통 둘'], ['사과 둘']);
    // 이미 받은 영상 정보는 치지직이 다시 부르지 않을 수 있다. 돌아와도 적용한다
    await host.page.evaluate(() => (window as any).fake.go('/video/111'));
    await host.page.waitForTimeout(1500);
    await host.say('사과 셋');
    await host.expectOnly(['사과 셋'], []);
});

for (const style of ['off', 'on'] as const) test(`시각이 뒤집혀 온 채팅도 온 순서대로 수집한다 (채팅 스타일 ${style})`, covers('collect:arrival-order'), async ({ ext, open }) => {
    await ext.set({ filter: [everything('chzzk')], chzzkCustomTemplate: style });
    const host = await open('chzzk');
    const now = Date.now();
    for (const [i, late] of [1500, 0, 100, 900, 200].entries()) await host.chat({ text: `차례 ${i + 1}`, time: now + late });
    for (let i = 1; i <= 5; i++) await expect(host.row(`차례 ${i}`)).toBeVisible();
    const ys = await Promise.all([1, 2, 3, 4, 5].map(async i => (await host.row(`차례 ${i}`).boundingBox())!.y));
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
});
