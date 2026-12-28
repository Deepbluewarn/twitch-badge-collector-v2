/**
 * 못 보던 채팅의 정답을 뽑는다. 소켓 카나리(canary.ts socket)가 새 종류를 남기면 띄운다.
 *
 * 카나리가 남긴 데이터(rare-packets.json, 사람을 가리키는 값은 지워져 있다)를 시험 브라우저의 치지직 화면에 넣어, 치지직이 그린
 * 카드의 그림, HTML, CSS를 watch/cards.json과 LOOKS_DIR에 남긴다. 그린 것은 사건 card:<종류>이고 notes 이슈로 열린다(issues.ts).
 * 렌더러에 구현한 뒤 scripts/canary/rare.ts HANDLED_RARE에 더하면 이슈가 닫힌다.
 *
 * 플래그: --url=<방송>, --packets=<파일> (시험용. 다른 데이터 파일)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { chromium } from 'playwright';
import { cardFile, cardFindings, pendingCards, type CardAnswer, type CardState, type RarePackets } from './card-judge.ts';
import { LIST, call, openInjectable, popularLives, wait, type Packet } from './look-browser.ts';
import { LOOK_SAMPLES, samplePacket } from './look-samples.ts';
import { LOOKS_DIR } from './looks-page.ts';
import { readJson, writeCheck, writeJson } from './state.ts';

const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const PACKETS = flag('packets') ?? join(homedir(), '.local/state/badge-collector/canary/rare-packets.json');

type Injectable = Awaited<ReturnType<typeof openInjectable>>;
type Page = Injectable['page'];
interface Drawn { html: string; css: string; spot: { x: number; y: number; width: number; height: number } | null }

/** 넣고 새로 생긴 줄을 기다린다 */
async function inject(page: Page, send: (p: unknown) => void, packet: unknown, sheets: string[]): Promise<Drawn | null> {
    await page.evaluate(call('tbcMark', LIST));
    send(packet);
    for (let i = 0; i < 12; i++) {
        await wait(250);
        if (!await page.evaluate<boolean>(call('tbcNew', LIST))) continue;
        // 그림이 뜨고 움직임이 끝난 뒤에 잰다
        await wait(700);
        return page.evaluate<Drawn | null>(call('tbcAnswer', LIST, sheets));
    }
    return null;
}

async function main(): Promise<void> {
    const now = Date.now();
    const packets: RarePackets = existsSync(PACKETS) ? JSON.parse(readFileSync(PACKETS, 'utf8')) : {};
    const state: CardState = readJson<CardState>('cards') ?? {};
    const pending = pendingCards(packets, state, now);
    if (pending.length) {
        mkdirSync(LOOKS_DIR, { recursive: true });
        const browser = await chromium.launch({ args: ['--mute-audio'] });
        try {
            const urls = flag('url')?.split(',') ?? await popularLives(3);
            const sheets: string[] = [], loads: Promise<unknown>[] = [];
            const start = async () => {
                let why: unknown;
                for (const url of urls) {
                    try {
                        const o = await openInjectable(browser, url, (p) => p.on('response', (r) => {
                            if (/\.css(\?|$)/.test(r.url())) loads.push(r.text().then((t) => { if (!sheets.includes(t)) sheets.push(t); }).catch(() => {}));
                        }));
                        await Promise.all(loads);
                        // 아는 채팅이 그려지지 않으면 넣는 방법이 깨진 것이다. "그리지 않는 데이터"로 잘못 적지 않는다
                        if (await alive(o)) return o;
                        await o.page.context().close();
                        why = new Error('일반 채팅 예시도 그려지지 않아 확인하지 못함');
                    } catch (e) { why = e; }
                }
                throw why;
            };
            const alive = ({ page, base, send }: Injectable) => inject(page, send, samplePacket(base, LOOK_SAMPLES[0], Date.now()), []);
            let at: Injectable | undefined;
            for (const kind of pending) {
                at ??= await start();
                const { page, base, send } = at, { cmd, item } = packets[kind];
                const make = (c: number): Packet => {
                    const t = Date.now();
                    return { ...base, cmd: c, bdy: [{ ...base.bdy[0], profile: null, extras: null, ...item, msgStatusType: 'NORMAL', msgTime: t, ctime: t, utime: t, msgTid: String(t) }] };
                };
                const drawn = await inject(page, send, make(cmd), sheets) ?? await inject(page, send, make(cmd === 93101 ? 93102 : 93101), sheets);
                // 치지직이 그리려다 오류가 나면 채팅창 전체가 멈춘다. 다음 종류는 새 페이지에서 한다
                const crashed = !drawn && !await alive(at);
                const answer: CardAnswer = { at: now, drawn: !!drawn, packet: { cmd, item }, ...(crashed ? { crashed } : {}), ...(drawn ? { html: drawn.html, css: drawn.css } : {}) };
                if (drawn?.spot) {
                    answer.shot = cardFile(kind);
                    writeFileSync(join(LOOKS_DIR, answer.shot), await page.screenshot({ clip: drawn.spot }));
                }
                state[kind] = answer;
                writeJson('cards', state);
                console.log(`[card] ${kind} ${drawn ? `그림 ${answer.shot ?? '없음'}, HTML ${drawn.html.length}자, CSS ${drawn.css.length}자` : crashed ? '그리다 멈춤' : '그리지 않음'}`);
                if (crashed) { await page.context().close(); at = undefined; }
            }
        } finally {
            await browser.close();
        }
    }
    const findings = cardFindings(state);
    writeCheck({ check: 'card', at: now, status: findings.length ? 'issue' : 'ok', findings });
}

main().then(() => process.exit(0)).catch((e) => {
    writeCheck({ check: 'card', at: Date.now(), status: 'error', findings: [], note: String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300) });
    console.error(`[card] ${new Date().toISOString()}`, e);
    process.exit(1);
});
