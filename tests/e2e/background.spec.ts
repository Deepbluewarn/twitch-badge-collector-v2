import { chromium } from '@playwright/test';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Host, LIVE_CHANNEL, covers, everything, expect, filter, test, word } from './harness';
import { OTHER_CHANNEL } from './hosts/chzzk';

/** 화면이 없는 일: 설치, OTA, 배지 목록, 통계 */
test('설치하면 기본 필터, 탭, 설정이 들어간다', covers('install'), async ({ ext }) => {
    const filters = await ext.get<any[]>('filter');
    for (const p of ['chzzk', 'twitch']) expect(filters.filter(f => f.platform === p).length, p).toBeGreaterThan(0);
    expect((await ext.get<any[]>('collectTabs')).map(t => t.name)).toEqual(['', '후원']);
    expect(await ext.get('maximumNumberChats')).toBe(100);
    expect(await ext.get('captureChatsPerImage')).toBe(200);
});
test('설치 전부터 열려 있던 방송에서 새로고침 없이 수집한다', covers('install:open-tab'), async ({ net }) => {
    const profile = mkdtempSync(join(tmpdir(), 'tbc-e2e-install-'));
    const ctx = await chromium.launchPersistentContext(profile, {
        channel: 'chromium', headless: true, locale: 'ko-KR', viewport: { width: 1280, height: 860 }, proxy: { server: net.proxyUrl },
        ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging', '--lang=ko', '--mute-audio', '--ignore-certificate-errors'],
    });
    try {
        const hosts: Host[] = [];
        for (const [type, url] of [['chzzk', `https://chzzk.naver.com/live/${LIVE_CHANNEL}`], ['twitch', 'https://www.twitch.tv/streamer']] as const) {
            const page = await ctx.newPage();
            await page.goto(url);
            await page.waitForFunction(() => (window as any).fake?.ready !== false);
            hosts.push(new Host(page, type));
        }
        const cdp = await ctx.browser()!.newBrowserCDPSession();
        const started = ctx.waitForEvent('serviceworker');
        await cdp.send('Extensions.loadUnpacked' as any, { path: process.env.E2E_EXT_DIR! } as any);
        const sw = await started;
        for (const h of hosts) await expect(h.pane, h.type).toHaveCount(1);
        await sw.evaluate(f => (globalThis as any).chrome.storage.local.set({ filter: f }), [everything(), everything('twitch')]);
        for (const h of hosts) {
            await h.page.waitForTimeout(500);
            await h.say('설치한 뒤');
            await expect(h.row('설치한 뒤'), h.type).toHaveCount(1);
        }
        // 새로고침하면 보통 때처럼 하나만 뜬다
        await hosts[0].page.reload();
        await expect(hosts[0].pane).toHaveCount(1);
        await hosts[0].say('새로고침 뒤');
        await expect(hosts[0].row('새로고침 뒤')).toHaveCount(1);
    } finally {
        await ctx.close();
        rmSync(profile, { recursive: true, force: true });
    }
});
test('확장이 업데이트되어 창이 바뀌는 순간 채널을 옮겨도 섞이지 않는다', covers('collect:channel-move', 'install:open-tab'), async ({ net }) => {
    const profile = mkdtempSync(join(tmpdir(), 'tbc-e2e-update-'));
    const ctx = await chromium.launchPersistentContext(profile, {
        channel: 'chromium', headless: true, locale: 'ko-KR', viewport: { width: 1280, height: 860 }, proxy: { server: net.proxyUrl },
        ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging', '--lang=ko', '--mute-audio', '--ignore-certificate-errors'],
    });
    try {
        const cdp = await ctx.browser()!.newBrowserCDPSession();
        const load = () => cdp.send('Extensions.loadUnpacked' as any, { path: process.env.E2E_EXT_DIR! } as any);
        const started = ctx.waitForEvent('serviceworker');
        await load();
        const sw = await started;
        await new Promise(r => setTimeout(r, 2000)); // 설치 때 넣는 기본 필터가 시험 필터를 덮지 않게
        await sw.evaluate(f => (globalThis as any).chrome.storage.local.set({ filter: f }), [everything(), everything('twitch')]);
        const hosts: Host[] = [];
        for (const [type, url, to] of [['chzzk', `https://chzzk.naver.com/live/${LIVE_CHANNEL}`, `/live/${OTHER_CHANNEL}`], ['twitch', 'https://www.twitch.tv/streamer', '/other']] as const) {
            const page = await ctx.newPage();
            await page.goto(url);
            const h = new Host(page, type);
            await expect(h.pane, type).toHaveCount(1);
            await h.say('앞 하나', '앞 둘');
            await expect(h.rows, type).toHaveCount(2);
            // 옛 창이 걷히는 순간 옮긴다
            await page.evaluate(path => {
                const w = window as any, pane = document.querySelector('[id^="tbc-clone__"]')!;
                new MutationObserver((_, o) => {
                    if (pane.isConnected) return;
                    o.disconnect();
                    if (w.fake.go) w.fake.go(path); else history.pushState({}, '', path);
                    w.moved = true;
                }).observe(document, { childList: true, subtree: true });
            }, to);
            hosts.push(h);
        }
        await load();
        for (const h of hosts) {
            await h.page.waitForFunction(() => (window as any).moved);
            await expect(h.pane, h.type).toHaveCount(1);
            await h.page.waitForTimeout(1500);
            await h.chat({ text: '새 채널', from: h.type === 'chzzk' ? OTHER_CHANNEL : 'other' });
            await h.expectOnly(['새 채널'], ['앞 하나', '앞 둘']);
        }
    } finally {
        await ctx.close();
        rmSync(profile, { recursive: true, force: true });
    }
});
test('기본 필터로 스트리머 채팅과 후원이 수집된다', covers('install'), async ({ ext, open, net }) => {
    void net;
    const f = (await ext.get<any[]>('filter')).find(x => x.platform === 'chzzk' && x.filterType === 'include' && x.filters[0].category === 'badge' && !x.tabId);
    const host = await open();
    await host.chat({ text: '일반' });
    await host.chat({ text: '배지 있음', badges: [f.filters[0].value] });
    await host.expectOnly(['배지 있음'], ['일반']);
});
test('OTA로 받은 선택자를 열린 방송에 적용한다', covers('ota'), async ({ ext, open, net }) => {
    const { readFileSync } = await import('fs');
    const manifest = JSON.parse(readFileSync(new URL('../../src/platform/bundled-selectors.prod.json', import.meta.url), 'utf8'));
    manifest.rev += 1000;
    manifest.platforms.chzzk.selectors.chatRoomLive = '#renamed-list';
    net.on(h => h.path.includes('bundled-selectors.prod.json') ? { json: manifest } : undefined);
    await ext.set({ filter: [everything()], 'tbcv2-selectors-fetched-at': 0 });
    // 서비스 워커가 다시 깰 때 오래됐으면 받는다. 시험에서는 저장된 목록을 바꿔 같은 길(storage 변경)을 탄다
    const fresh = await ext.evaluate(async () => (await fetch('https://cdn.jsdelivr.net/gh/x/y@master/src/platform/bundled-selectors.prod.json')).json());
    expect(fresh.rev).toBe(manifest.rev);
    await ext.set({ 'tbcv2-selectors-manifest': manifest });
    const host = await open('chzzk', undefined, { wait: false });
    await host.page.waitForTimeout(500);
    await expect(host.pane).toHaveCount(0); // 옛 선택자는 쓰지 않는다
    await host.page.evaluate(() => { document.querySelector('[class*="_list_bottom_"]')!.parentElement!.id = 'renamed-list'; });
    await expect(host.pane).toBeAttached();
});
test('설치할 때 OTA 선택자와 배지 목록을 받아 온다', covers('ota'), async ({ ext, net }) => {
    await expect.poll(() => ext.get('tbcv2-selectors-fetched-at')).toBeGreaterThan(Date.now() - 60000);
    for (const f of ['bundled-selectors', 'chzzk-badges.json']) expect(net.to('cdn.jsdelivr.net').some(r => r.path.includes(f)), f).toBe(true);
});
test('지난 날의 통계를 보내고, 개인을 알 수 있는 값은 싣지 않는다', covers('stats'), async ({ ext, net, open }) => {
    await ext.set({ filter: [word('비밀키워드'), filter({ category: 'name', value: '비밀닉네임' })] });
    const host = await open();
    await host.say('비밀키워드');
    await ext.used('collected');
    const today = await ext.get('usageStats:today');
    const d = new Date(Date.now() - 86400000);
    await ext.set({ 'usageStats:today': { ...today, date: [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-') } });
    await ext.settings(); // 새 표시가 오면 지난 날 기록을 보낸다
    await expect.poll(() => net.to('badgecollector.dev', '/api/ping').length).toBeGreaterThan(0);
    const { records } = JSON.parse(net.to('badgecollector.dev', '/api/ping')[0].body);
    expect(records.find((r: any) => r.kind === 'day')).toMatchObject({ chzzk: 1, collected: 1, twitch: 0 });
    for (const secret of ['비밀', LIVE_CHANNEL]) expect(JSON.stringify(records)).not.toContain(secret);
    await expect.poll(async () => (await ext.get<any[]>('usageStats:outbox'))?.length).toBe(0);
});
test('통계를 끄면 기록하지도 보내지도 않는다', covers('stats'), async ({ ext, net, open }) => {
    await ext.set({ filter: [everything()], anonymousStats: 'off' });
    const host = await open();
    await host.feed(2);
    await expect(host.rows).toHaveCount(2);
    await ext.settings();
    await host.page.waitForTimeout(600);
    expect(await ext.get('usageStats:today')).toBeUndefined();
    expect(net.to('badgecollector.dev')).toEqual([]);
});
test('꺼진 채널에서는 툴바 아이콘이 바뀐다', covers('off-icon'), async ({ ext, open }) => {
    // 아이콘 그림은 읽을 수 없어, 그리는 함수가 불렸는지로 본다
    await ext.evaluate(() => { const a = (globalThis as any).chrome.action; (globalThis as any).__icons = 0; const real = a.setIcon.bind(a); a.setIcon = (...x: any[]) => { (globalThis as any).__icons++; return real(...x); }; });
    await open();
    const n = () => ext.evaluate(() => (globalThis as any).__icons as number);
    await ext.set({ disabledChannels: { [`chzzk:${LIVE_CHANNEL}`]: { name: 'x', at: 1 } } });
    await expect.poll(n).toBeGreaterThan(0);
});
