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
import { skeleton, variantsOf } from '../../scripts/canary/rare.ts';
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
                const make = (c: number, it = item, b = base): Packet => {
                    const t = Date.now();
                    return { ...b, cmd: c, bdy: [{ ...b.bdy[0], profile: null, extras: null, ...it, msgStatusType: 'NORMAL', msgTime: t, ctime: t, utime: t, msgTid: String(t) }] };
                };
                let used = cmd;
                let drawn = await inject(page, send, make(cmd), sheets);
                if (!drawn) drawn = await inject(page, send, make(used = cmd === 93101 ? 93102 : 93101), sheets);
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
                if (!drawn) continue;
                // 값을 하나씩 바꿔 모양이 달라지는 경우를 모은다. 발견한 채팅 하나로는 금액이나 단계에 따른 차이를 모른다
                const looks = new Set([skeleton(drawn.html)]), rules = new Set(drawn.css.split('\n'));
                answer.variants = [];
                answer.tried = [];
                for (const v of variantsOf(item)) {
                    at ??= await start();
                    const d = await inject(at.page, at.send, make(used, v.item, at.base), sheets);
                    if (!d && !await alive(at)) { await at.page.context().close(); at = undefined; }
                    answer.tried.push(d ? v.label : `${v.label} (${at ? '그리지 않음' : '오류로 멈춤'})`);
                    if (!d || !at || looks.has(skeleton(d.html))) continue;
                    looks.add(skeleton(d.html));
                    const shot = d.spot ? cardFile(kind, answer.variants.length + 1) : undefined;
                    if (shot) writeFileSync(join(LOOKS_DIR, shot), await at.page.screenshot({ clip: d.spot! }));
                    answer.variants.push({ label: v.label, html: d.html, css: d.css.split('\n').filter((l) => l && !rules.has(l)).join('\n'), shot });
                }
                writeJson('cards', state);
                console.log(`[card] ${kind} 변형 ${answer.tried.length}가지 중 모양이 다른 것 ${answer.variants.length}: ${answer.variants.map((v) => v.label).join(', ')}`);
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
