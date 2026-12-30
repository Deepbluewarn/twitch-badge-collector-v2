/**
 * E2E 하네스. 스토어 빌드와 같은 확장을 빈 프로필의 Chromium에 올리고 기능을 하나씩 실제로 조작한다.
 *
 * - 가짜 페이지(기본): 푸시와 릴리스 전. 모든 주소가 로컬 서버(server.ts)로 간다.
 * - 실제 방송(E2E_LIVE=1): 치지직 배포를 감지했을 때와 주기적으로. '@live'가 붙은 시험만, 로그인 없이 읽기만 한다.
 *   우리 서버(통계, Jev 중계)와 Jev API는 이때도 로컬 서버로 돌려 실제로 나가지 않는다.
 */
import { featureId, type FeatureId } from './features';
import { test as base, expect, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FakeInternet } from './server';
import { LIVE_CHANNEL } from './hosts/chzzk';

export const LIVE = !!process.env.E2E_LIVE;
export { expect, LIVE_CHANNEL };
/** 헤드리스 표시가 없는 이름. ops/watch/state.ts와 같다 */
export const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
export type Platform = 'chzzk' | 'twitch';

export interface ChatInput {
    uid?: string; login?: string; nick?: string; text?: string; badges?: unknown; badgeIds?: string[]; emojis?: Record<string, string>;
    /** 치지직: 1 일반, 10 후원, 11 구독, 12 구독 선물 */
    type?: number; amount?: number; bits?: number; emoteOnly?: boolean; time?: number; playerTime?: number; native?: boolean; socket?: boolean;
    /** 채널을 옮기기 전의 소켓으로 보낸다 */
    old?: boolean;
    /** 줄에 적힌 채널. 없으면 채팅창의 채널 */
    from?: string;
}

let fed = 0;

/** 확장 저장소와 페이지를 다루는 손잡이 */
export class Ext {
    constructor(readonly ctx: BrowserContext, readonly id: string, private sw: Worker) {}

    /** MV3 서비스 워커는 쉬면 죽는다. 확장 페이지를 하나 열어 두지 않고, 죽었으면 다시 깨운 것을 쓴다 */
    private async worker(): Promise<Worker> {
        return this.sw = this.ctx.serviceWorkers().find(w => w.url().includes(this.id)) ?? this.sw;
    }
    /**
     * 설치 때의 일이 끝나기를 기다린다. 기본값을 넣은 뒤 배지 목록을 받아 필터를 한 번 더 쓰므로, 그 전에 시험 필터를
     * 넣으면 덮인다. 저장소가 0.3초 동안 조용하면 끝난 것으로 본다.
     */
    async installed(net: FakeInternet) {
        await expect.poll(async () => !!(await this.get('filter')) && !!(await this.get('collectedChatMarker')), { timeout: 15000 }).toBe(true);
        if (!LIVE) await expect.poll(() => net.to('cdn.jsdelivr.net').some(r => r.path.includes('chzzk-badges.json')), { timeout: 15000 }).toBe(true);
        await this.evaluate(quiet => new Promise<void>(done => {
            const { local } = (globalThis as any).chrome.storage;
            let t = setTimeout(end, quiet);
            function end() { local.onChanged.removeListener(again); done(); }
            function again() { clearTimeout(t); t = setTimeout(end, quiet); }
            local.onChanged.addListener(again);
        }), LIVE ? 2000 : 300);
    }
    async get<T = any>(key: string): Promise<T> {
        return (await this.worker()).evaluate(async k => (await (globalThis as any).chrome.storage.local.get(k))[k], key) as Promise<T>;
    }
    async set(values: Record<string, unknown>) {
        await (await this.worker()).evaluate(v => (globalThis as any).chrome.storage.local.set(v), values);
    }
    /** 이용 기록(익명 통계)에 이 표시가 남았는지. 기능을 실제로 쓴 뒤 부른다 */
    async used(flag: string) { await expect.poll(async () => (await this.get('usageStats:today'))?.[flag], { message: `이용 기록 ${flag}` }).toBe(1); }
    async evaluate<T, A>(fn: (a: A) => T | Promise<T>, arg?: A): Promise<T> { return (await this.worker()).evaluate(fn as any, arg as any) as Promise<T>; }

    async settings(hash = '#/general'): Promise<Page> {
        const page = await this.ctx.newPage();
        await page.goto(`chrome-extension://${this.id}/setting.html${hash}`);
        return page;
    }
    /**
     * 툴바 팝업. 시험에서는 탭으로 열리므로 '지금 보는 탭'이 팝업 자신이 된다. 그 물음에만 방송 탭을 돌려준다.
     */
    async popup(host?: Page): Promise<Page> {
        const page = await this.ctx.newPage();
        if (host) {
            await page.addInitScript(url => {
                const tabs = (globalThis as any).chrome.tabs;
                const real = tabs.query.bind(tabs);
                tabs.query = (q: any, cb?: any) => {
                    const p = q?.active ? real({}).then((all: any[]) => all.filter(t => t.url === url)) : real(q);
                    return cb ? void p.then(cb) : p;
                };
            }, host.url());
        }
        await page.goto(`chrome-extension://${this.id}/popup.html`);
        return page;
    }
}

/** 방송 페이지 하나와 수집 창 */
export class Host {
    constructor(readonly page: Page, readonly type: Platform) {}

    get pane() { return this.page.locator(`#tbc-clone__${this.type}ui`); }
    get rows() { return this.pane.locator('[data-tbc-chat-key]'); }
    /** 보이는 수집 채팅(다른 탭의 채팅은 숨겨져 있다) */
    row(text: string) { return this.rows.filter({ hasText: text }); }
    get handle() { return this.page.locator('#tbc-resize-handle'); }
    get root() { return this.page.locator(`#${this.type}-container`); }

    chat(o: ChatInput = {}): Promise<string> { return this.page.evaluate(c => (window as any).fake.chat(c), o as any); }
    /** 채팅이 n개 넘게 새로 올라오게 한다. 가짜 페이지는 만들어 넣고, 실제 방송은 올라올 때까지 기다린다. 새 줄의 글자를 돌려준다 */
    async feed(n = 4): Promise<string[]> {
        if (!LIVE) {
            const words = ['안녕하세요', '방송 재밌다', 'ㅋㅋㅋㅋ', '오늘 메뉴 추천', '좋은 하루'];
            for (let i = 0; i < n; i++) await this.chat({ nick: `시청자${i}`, login: `viewer${i}`, uid: String(i).repeat(32).slice(0, 32), text: `${words[i % 5]} ${++fed}` });
        }
        return this.page.evaluate(async ([type, count, live]) => {
            const w = window as any;
            const box = () => document.querySelector<HTMLElement>(`#tbc-${type}-chat-list-wrapper`) ?? document.querySelector<HTMLElement>(type === 'chzzk' ? '[class*="_wrapper_"]:has(> [class*="_list_bottom_"]), [class*="_list_"]:has(> [class*="_list_bottom_"])' : '.scrollable-area, .video-chat__message-list-wrapper');
            const known = w.__fedRows ??= new WeakSet();
            const texts: string[] = [];
            const start = Date.now();
            let first = live;
            while (texts.length < (count as number) && Date.now() - start < 60000) {
                for (const el of box()?.querySelectorAll('[data-tbc-chat-key]') ?? []) {
                    if (known.has(el) || !el.getAttribute('data-tbc-chat-key')) continue;
                    known.add(el);
                    if (!first) texts.push(el.textContent ?? '');
                }
                first = false;
                await new Promise(r => setTimeout(r, 100));
            }
            return texts;
        }, [this.type, n, LIVE] as const);
    }
    async say(...texts: string[]) { for (const text of texts) await this.chat({ text }); }

    /** 이 채팅이 수집되고, 앞서 보낸 안 될 채팅은 수집되지 않았다. 수집된 것이 보인 뒤라 앞의 것도 처리가 끝난 때다 */
    async expectOnly(yes: string[], no: string[]) {
        for (const t of yes) await expect(this.row(t), `수집되어야 하는 채팅: ${t}`).toHaveCount(1);
        await this.page.waitForTimeout(150);
        for (const t of no) await expect(this.row(t), `수집되면 안 되는 채팅: ${t}`).toHaveCount(0);
    }
    /** 원본 채팅창의 채팅 줄 */
    original(text: string) {
        const box = this.type === 'chzzk' ? '#tbc-chzzk-chat-list-wrapper' : '#tbc-twitch-chat-list-wrapper';
        const rows = this.type === 'chzzk' ? `${box} > *` : `${box} .chat-scrollable-area__message-container > *, .video-chat__message-list-wrapper > *`;
        return this.page.locator(rows).filter({ hasText: text });
    }
}

type Fixtures = {
    net: FakeInternet; ext: Ext;
    /** 방송 페이지를 연다. 수집 창이 붙을 때까지 기다린다(wait: false면 기다리지 않는다) */
    open: (platform?: Platform, path?: string, opt?: { init?: string; wait?: boolean }) => Promise<Host>; storage: Record<string, unknown> };

export const test = base.extend<Fixtures, { server: FakeInternet }>({
    server: [async ({}, use) => {
        const s = new FakeInternet(LIVE);
        await s.start();
        await use(s);
        await s.stop();
    }, { scope: 'worker' }],
    net: async ({ server }, use) => { server.reset(); await use(server); },
    /** 설치가 끝난 뒤 더할 저장 값. test.use({ storage: {...} }) */
    storage: [{}, { option: true }],
    ext: async ({ net, storage }, use, info) => {
        const dir = process.env.E2E_EXT_DIR!;
        const profile = mkdtempSync(join(tmpdir(), 'tbc-e2e-'));
        const ctx = await chromium.launchPersistentContext(profile, {
            channel: 'chromium', headless: true, locale: 'ko-KR', viewport: { width: 1280, height: 860 }, acceptDownloads: true, ...(LIVE ? { userAgent: UA } : {}), proxy: { server: net.proxyUrl },
            permissions: ['clipboard-read', 'clipboard-write'],
            args: [
                `--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--lang=ko', '--mute-audio', '--ignore-certificate-errors',
            ],
        });
        const errors: string[] = [];
        ctx.on('weberror', e => errors.push(String(e.error().stack ?? e.error())));
        try {
            const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
            const ext = new Ext(ctx, sw.url().split('/')[2], sw);
            await ext.installed(net);
            if (Object.keys(storage).length) await ext.set(storage);
            await use(ext);
            if (info.status !== info.expectedStatus) {
                for (const [i, p] of ctx.pages().entries()) await p.screenshot({ path: info.outputPath(`page-${i}.png`) }).catch(() => {});
            }
            // 조작은 됐더라도 확장 코드가 예외를 냈으면 실패다. 실제 방송에서는 치지직 자신의 오류를 뺀다
            const ours = errors.filter(e => !LIVE || e.includes('chrome-extension://'));
            expect(ours, '페이지에서 난 예외').toEqual([]);
        } finally {
            await ctx.close();
            rmSync(profile, { recursive: true, force: true });
        }
    },
    open: async ({ ext }, use, info) => {
        await use(async (platform = 'chzzk', path, { init, wait = true } = {}) => {
            const page = await ext.ctx.newPage();
            if (init) await page.addInitScript(init);
            if (LIVE) {
                // 다시 돌 때는 다음 방송으로. 조용하거나 막 끝난 방송일 수 있다
                const urls = (process.env[`E2E_LIVE_${platform.toUpperCase()}${path ? '_VOD' : ''}`] ?? '').split(',').filter(Boolean);
                info.skip(!urls.length, `${platform} 방송을 찾지 못함`);
                const url = urls[info.retry % urls.length];
                info.annotations.push({ type: 'url', description: url });
                await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
            } else await page.goto(platform === 'chzzk' ? `https://chzzk.naver.com${path ?? `/live/${LIVE_CHANNEL}`}` : `https://www.twitch.tv${path ?? '/streamer'}`);
            const host = new Host(page, platform);
            if (!LIVE) await page.waitForFunction(() => (window as any).fake?.ready !== false);
            if (wait) await expect(host.pane, '수집 창').toBeAttached();
            return host;
        });
    },
});

/** 이 시험이 맡은 기능(features.ts의 id). 빠진 기능이 없는지는 features.test.ts가 본다 */
export const covers = (...ids: (FeatureId | (string & {}))[]) => ({ annotation: ids.map(id => ({ type: 'covers', description: featureId(id) })) });

/** 이름표가 있는 설정 줄의 스위치. 이름표 뒤에 플랫폼 표시가 붙는 줄이 있다 */
export const switchOf = (page: Page, label: string) =>
    page.getByText(new RegExp(`^${label}`)).last().locator('xpath=ancestor::*[.//*[@role="switch"]][1]').getByRole('switch');

// 필터 만들기

let n = 0;
type Atom = { category: 'badge' | 'name' | 'keyword' | 'kind'; value: string; type?: 'include' | 'exclude' | 'sleep'; userId?: string; badgeName?: string; min?: string };
export function filter(atoms: Atom | Atom[], rest: Record<string, unknown> = {}) {
    return { id: `f${++n}`, platform: 'chzzk', filterType: 'include', filterNote: '', ...rest,
        filters: [atoms].flat().map(a => ({ id: `a${++n}`, type: 'include', ...a })) };
}
export const word = (value: string, rest: Record<string, unknown> = {}) => filter({ category: 'keyword', value }, rest);
/** 모든 채팅을 수집하는 필터 */
export const everything = (platform: Platform = 'chzzk') => filter({ category: 'name', value: '아무도아님', type: 'exclude' }, { platform });
