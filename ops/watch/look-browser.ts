/** 치지직 방송 페이지를 열고 우리 렌더러를 넣는다. 채팅 소켓에 데이터를 끼워 넣을 수도 있다 (look-check.ts, card-check.ts) */
import { buildSync } from 'esbuild';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import type { Browser, Page, WebSocketRoute } from 'playwright';
import bundled from '../../src/platform/bundled-selectors.prod.json' with { type: 'json' };
import { UA, fetchJson } from './state.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const LIST = bundled.platforms.chzzk.selectors.chatRoomLive;
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const call = <T>(fn: string, ...args: unknown[]) => `window.${fn}(${args.map((a) => JSON.stringify(a)).join(',')})` as unknown as T & string;

const script = () => buildSync({
    entryPoints: [join(ROOT, 'scripts/canary/look-page.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': join(ROOT, 'src') },
    define: { 'import.meta.env.MODE': '"production"', 'import.meta.env.DEV': 'false' },
}).outputFiles[0].text;

export async function popularLives(n: number): Promise<string[]> {
    const { content } = await fetchJson<{ content: { data: { channel: { channelId: string } }[] } }>(`https://api.chzzk.naver.com/service/v1/lives?size=${n}&sortType=POPULAR`);
    return content.data.map((d) => `https://chzzk.naver.com/live/${d.channel.channelId}`);
}

export async function open(browser: Browser, url: string, before: (page: Page) => Promise<void>): Promise<Page> {
    // 치지직의 CSP가 우리 스타일을 막지 않게
    const ctx = await browser.newContext({ bypassCSP: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul', viewport: { width: 1280, height: 860 }, userAgent: UA });
    const page = await ctx.newPage();
    try {
        await before(page);
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page.waitForSelector(LIST, { state: 'attached', timeout: 30_000 });
        await page.addStyleTag({ content: readFileSync(join(ROOT, 'src/render/chzzk-chat.css'), 'utf8') });
        await page.evaluate(script());
        return page;
    } catch (e) {
        await ctx.close();
        throw e;
    }
}

export type Packet = { bdy: Record<string, unknown>[] } & Record<string, unknown>;

/** 채팅 소켓에 끼워 넣을 수 있는 페이지. base는 실제로 받은 채팅 하나. 돌려준 뒤로 진짜 채팅은 화면에 가지 않는다 */
export async function openInjectable(browser: Browser, url: string, before?: (page: Page) => void): Promise<{ page: Page; base: Packet; send: (packet: unknown) => void }> {
    let socket: WebSocketRoute | undefined, base: Packet | undefined, quiet = false;
    const page = await open(browser, url, async (p) => {
        before?.(p);
        await p.routeWebSocket(/chat\.naver\.com/, (ws) => {
            const server = ws.connectToServer();
            socket = ws;
            ws.onMessage((m) => server.send(m));
            server.onMessage((m) => {
                let cmd = 0;
                try {
                    const x = JSON.parse(String(m));
                    cmd = x.cmd;
                    if (cmd === 93101 && x.bdy?.[0]?.profile) base ??= x;
                } catch { /* JSON이 아닌 신호 */ }
                // 재는 동안 진짜 채팅이 줄을 밀어내지 않게
                if (!quiet || (cmd !== 93101 && cmd !== 93102)) ws.send(m);
            });
        });
    });
    try {
        for (const end = Date.now() + 60_000; !base; await wait(500)) if (Date.now() > end) throw new Error('방송 채팅이 없어 예시를 넣지 못함');
        quiet = true;
        await wait(1000);
        return { page, base, send: (packet) => socket!.send(JSON.stringify(packet)) };
    } catch (e) {
        await page.context().close();
        throw e;
    }
}
