/**
 * 같은 채팅을 치지직이 그린 것과 우리가 소켓 데이터로 그린 것을 나란히 견준다. 하루 한 번과 치지직 배포 직후.
 *
 *  1. 예시: 방송 페이지의 채팅 소켓에 예시(look-samples.ts)를 끼워 넣어 치지직 코드가 직접 그리게 한다. 며칠을 기다려야 할 드문
 *     카드도 매번 견준다. 시험 브라우저 안의 일이고 치지직 서버로는 아무것도 보내지 않는다.
 *  2. 실제 방송: 인기 방송 몇 곳의 진짜 채팅을 견준다. 예시에 없는 종류와, 예시가 실제와 달라진 것을 찾는다.
 *
 * 우리 렌더러(지금 master)를 같은 페이지에 넣어 원본과 같은 자리, 같은 너비로 그린 뒤 글자, 그림, 색, 크기를 잰다
 * (scripts/canary/look-page.ts, 판정 look-judge.ts). 확장은 올리지 않는다.
 *
 * 종류마다 마지막 결과를 watch/look.json에 남긴다. 드문 종류는 다시 나올 때까지 지난 결과가 이어진다.
 * 그림은 LOOKS_DIR에 종류마다 한 쌍, 현황판 /looks에서 본다. 사건은 look:<종류>
 *
 * 플래그: --url=<방송>[,<방송>...], --seconds=<실제 방송마다 보는 시간>
 */
import { buildSync } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { chromium, type Browser, type Page, type WebSocketRoute } from 'playwright';
import bundled from '../../src/platform/bundled-selectors.prod.json' with { type: 'json' };
import { judgeKind, lookFindings, type LookState, type Pair } from './look-judge.ts';
import { LOOK_SAMPLES, samplePacket } from './look-samples.ts';
import { LOOKS_DIR } from './looks-page.ts';
import { UA, fetchJson, readJson, writeCheck, writeJson } from './state.ts';

/** 페이지에 넘길 채팅. 안의 모양은 보지 않는다 */
interface Chat { id: string }
// 확장 코드는 ops의 타입 검사 밖이라 이름을 변수로 둔다 (live-check.ts와 같다)
const PARSER = '../../src/platform/chzzk-socket.ts';
const { parseChzzkPacket } = (await import(PARSER)) as { parseChzzkPacket: (packet: unknown) => Chat[] };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const LIST = bundled.platforms.chzzk.selectors.chatRoomLive;
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const SECONDS = Number(flag('seconds') ?? 60);
const STREAMS = 3;
/** 한 종류를 이만큼 견주면 그만 잰다 */
const PER_KIND = 8;
/** 이보다 적게 짝지어지면 확인 못 한 것이다 */
const MIN_PAIRS = 10;
/** 기준을 맞추는 동안은 현황판에만 남긴다 */
const ALERT_FROM = Date.parse('2027-01-04T00:00:00+09:00');

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const script = () => buildSync({
    entryPoints: [join(ROOT, 'scripts/canary/look-page.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', alias: { '@': join(ROOT, 'src') },
    define: { 'import.meta.env.MODE': '"production"', 'import.meta.env.DEV': 'false' },
}).outputFiles[0].text;
const call = <T>(fn: string, ...args: unknown[]) => `window.${fn}(${args.map((a) => JSON.stringify(a)).join(',')})` as unknown as T & string;

type Shots = Map<string, { host: Buffer; ours: Buffer }>;
interface Found { seen: Map<string, Pair[]>; shots: Shots }

async function open(browser: Browser, url: string, before: (page: Page) => Promise<void>): Promise<Page> {
    // 치지직의 CSP가 우리 스타일을 막지 않게
    const ctx = await browser.newContext({ bypassCSP: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul', viewport: { width: 1280, height: 860 }, userAgent: UA });
    const page = await ctx.newPage();
    await before(page);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector(LIST, { state: 'attached', timeout: 30_000 });
    await page.addStyleTag({ content: readFileSync(join(ROOT, 'src/render/chzzk-chat.css'), 'utf8') });
    await page.evaluate(script());
    return page;
}

async function shoot(page: Page, chat: Chat): Promise<{ host: Buffer; ours: Buffer } | undefined> {
    const spot = await page.evaluate<{ x: number; y: number; width: number; height: number } | null>(call('tbcLookSpot', LIST, chat.id));
    if (!spot) return undefined;
    const host = await page.screenshot({ clip: spot });
    if (!await page.evaluate<boolean>(call('tbcLookShow', LIST, chat))) return undefined;
    return { host, ours: await page.locator('#tbc-look-box').screenshot() };
}

/** 예시를 치지직이 그리게 하고 견준다. 치지직이 그리지 않은 예시의 이름을 돌려준다 */
async function samples(browser: Browser, url: string, { seen, shots }: Found): Promise<string[]> {
    let socket: WebSocketRoute | undefined, base: Parameters<typeof samplePacket>[0] | undefined, quiet = false;
    const page = await open(browser, url, (p) => p.routeWebSocket(/chat\.naver\.com/, (ws) => {
        const server = ws.connectToServer();
        socket = ws;
        ws.onMessage((m) => server.send(m));
        server.onMessage((m) => {
            let cmd = 0;
            try {
                const p = JSON.parse(String(m));
                cmd = p.cmd;
                if (cmd === 93101 && p.bdy?.[0]?.profile) base ??= p;
            } catch { /* JSON이 아닌 신호 */ }
            // 예시를 재는 동안 진짜 채팅이 줄을 밀어내지 않게
            if (!quiet || (cmd !== 93101 && cmd !== 93102)) ws.send(m);
        });
    }));
    const missing: string[] = [];
    try {
        for (const end = Date.now() + 60_000; !base; await wait(500)) if (Date.now() > end) throw new Error('방송 채팅이 없어 예시를 넣지 못함');
        quiet = true;
        await wait(1000);
        for (const s of LOOK_SAMPLES) {
            const packet = samplePacket(base, s, Date.now());
            const chat = parseChzzkPacket(packet)[0];
            socket!.send(JSON.stringify(packet));
            let pair: Pair | undefined;
            for (let i = 0; i < 20 && !pair; i++) {
                await wait(250);
                pair = (await page.evaluate<{ pairs: Pair[] }>(call('tbcLook', LIST, [chat]))).pairs[0];
            }
            if (!pair) { missing.push(s.name); continue; }
            // 처음 그린 직후는 그림과 움직임이 끝나지 않았을 수 있다
            await wait(500);
            pair = (await page.evaluate<{ pairs: Pair[] }>(call('tbcLook', LIST, [chat]))).pairs[0] ?? pair;
            const kind = `sample-${s.id}`;
            seen.set(kind, [{ ...pair, base: pair.kind, kind, name: s.name }]);
            const shot = await shoot(page, chat);
            if (shot) shots.set(kind, shot);
        }
    } finally {
        await page.context().close();
    }
    return missing;
}

async function watch(browser: Browser, url: string, { seen, shots }: Found): Promise<number> {
    const chats = new Map<string, Chat>();
    let total = 0;
    const page = await open(browser, url, async (p) => {
        p.on('websocket', (ws) => ws.on('framereceived', (f) => {
            try { for (const c of parseChzzkPacket(JSON.parse(String(f.payload)))) chats.set(c.id, c); } catch { /* 채팅이 아닌 신호 */ }
        }));
    });
    try {
        const done = new Set<string>();
        for (const end = Date.now() + SECONDS * 1000; Date.now() < end; await wait(1500)) {
            const fresh = [...chats.values()].filter((c) => !done.has(c.id)).slice(-80);
            const kinds = await page.evaluate<string[]>(call('kindOfTbcChat', fresh));
            // 흔한 종류는 정한 만큼만 잰다
            const want = fresh.filter((_, i) => (seen.get(kinds[i])?.length ?? 0) < PER_KIND);
            if (!want.length) continue;
            for (const p of (await page.evaluate<{ pairs: Pair[] }>(call('tbcLook', LIST, want))).pairs) {
                done.add(p.id);
                total++;
                const list = seen.get(p.kind) ?? [];
                if (list.length >= PER_KIND) continue;
                seen.set(p.kind, [...list, p]);
                if (shots.has(p.kind)) continue;
                const shot = await shoot(page, chats.get(p.id)!);
                if (shot) shots.set(p.kind, shot);
            }
        }
    } finally {
        await page.context().close();
    }
    return total;
}

async function main(): Promise<void> {
    const at = Date.now();
    const urls = flag('url')?.split(',') ?? (await fetchJson<{ content: { data: { channel: { channelId: string } }[] } }>(`https://api.chzzk.naver.com/service/v1/lives?size=${STREAMS}&sortType=POPULAR`)).content.data.map((d) => `https://chzzk.naver.com/live/${d.channel.channelId}`);
    const found: Found = { seen: new Map(), shots: new Map() }, { seen, shots } = found;
    const errors: string[] = [];
    const why = (e: unknown) => String((e as Error)?.message ?? e).split('\n')[0].slice(0, 200);
    let missing: string[] | undefined;
    const browser = await chromium.launch({ args: ['--mute-audio'] });
    try {
        for (const url of urls) {
            missing = await samples(browser, url, found).catch((e) => { errors.push(why(e)); return undefined; });
            if (missing) break;
        }
        console.log(`[look] 예시 ${LOOK_SAMPLES.length}, 그리지 않은 것 ${missing?.join(', ') || '없음'}${missing ? '' : ' (예시를 넣지 못함)'}`);
        // 브라우저 하나에서 방송들을 함께 본다
        await Promise.all(urls.map(async (url) => {
            const n = await watch(browser, url, found).catch((e) => { errors.push(why(e)); return 0; });
            console.log(`[look] ${url} 짝 ${n}`);
        }));
    } finally {
        await browser.close();
    }
    const total = [...seen.values()].flat().length;
    const state: LookState = readJson<LookState>('look') ?? { at, kinds: {} };
    mkdirSync(LOOKS_DIR, { recursive: true });
    for (const [kind, pairs] of seen) {
        const result = judgeKind(pairs[0].name, at, pairs);
        const shot = shots.get(kind);
        if (shot) {
            result.shots = { host: `${kind}-host.png`, ours: `${kind}-ours.png` };
            writeFileSync(join(LOOKS_DIR, result.shots.host), shot.host);
            writeFileSync(join(LOOKS_DIR, result.shots.ours), shot.ours);
        } else result.shots = state.kinds[kind]?.shots;
        state.kinds[kind] = result;
        console.log(`[look] ${result.name} ${pairs.length}건: ${Object.entries(result.diffs).map(([k, v]) => `${k} ${v.n}건 ${v.sample}`).join(' / ') || '같음'}`);
    }
    state.at = at;
    if (missing) state.missing = missing;
    writeJson('look', state);
    const findings = lookFindings(state, at, ALERT_FROM);
    const blind = !missing || total < MIN_PAIRS;
    // 확인 못 한 때는 사건을 닫지 않는다(incidents.ts)
    writeCheck({ check: 'look', at, status: blind ? 'unknown' : findings.length ? 'issue' : 'ok', findings: blind ? [] : findings, ...(blind ? { note: `짝지은 채팅 ${total}건${errors.length ? `, ${errors[0]}` : ''}` } : {}) });
}

main().then(() => process.exit(0)).catch((e) => {
    writeCheck({ check: 'look', at: Date.now(), status: 'error', findings: [], note: String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300) });
    console.error(`[look] ${new Date().toISOString()}`, e);
    process.exit(1);
});
