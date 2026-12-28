/**
 * 매일 새벽: 스토어에 나가 있는 버전에서 지금 master로 실제 Chrome 업데이터를 거쳐 올라가는지 본다.
 * 릴리스 전에 손으로 하던 시험(CLAUDE.md)을 날마다 돌려, 릴리스 날이 아니라 커밋한 다음 날 고장을 알게 한다.
 * 시험은 scripts/real-update-test.mjs가 하고 여기서는 띄우고, 부르고, 판정한다(update-judge.ts).
 * 소켓 켬과 끔, 채팅 유지 켬과 끔의 네 가지. 결과: watch/update.json, 보고서 checks/update.json
 *
 * 시험용: --only=<0..3> 한 가지만, --old=<폴더> 옛 버전, --new=<폴더> 새 버전
 */
import { execFileSync, spawn } from 'child_process';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { releaseExtension, storeVersion } from './release.ts';
import { fetchJson, writeCheck, writeJson } from './state.ts';
import { judgeUpdate, problemsOf, type TabState, type UpdateRun } from './update-judge.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const PORT = 8777;
/** 업데이트 전에 이만큼 쌓여야 사라졌는지 알 수 있다 */
const MIN_CHATS = 15;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface State { version: string; tabs: (TabState & { error?: string })[] }
const call = <T>(path: string) => fetchJson<T>(`http://127.0.0.1:${PORT}${path}`, { signal: AbortSignal.timeout(90_000) });

/** 조건에 맞을 때까지 2초마다 본다. 끝내 안 맞으면 undefined */
async function until(ms: number, ok: (t: TabState) => boolean): Promise<TabState | undefined> {
    for (const end = Date.now() + ms; Date.now() < end; await wait(2000)) {
        const t = (await call<State>('/state')).tabs[0];
        if (t && !t.error && ok(t)) return t;
    }
    return undefined;
}

async function one(old: { dir: string; version: string }, next: string, socket: boolean, persist: boolean, url: string): Promise<UpdateRun> {
    const run: UpdateRun = { name: `소켓 ${socket ? '켬' : '끔'}, 채팅 유지 ${persist ? '켬' : '끔'}`, socket, from: old.version, to: '' };
    // 시험 스크립트는 프로필과 CRX를 임시 폴더에 남긴다. 날마다 쌓이지 않게 따로 두고 지운다
    // 경로가 길면 Chromium이 프로필 잠금 소켓을 못 만들어 뜨지 않는다(108자 제한)
    const tmp = mkdtempSync(join(tmpdir(), 'tbc-up-'));
    const child = spawn('node', ['scripts/real-update-test.mjs', old.dir, next, '--socket', socket ? 'on' : 'off', '--persist', persist ? 'on' : 'off', '--url', url, '--port', String(PORT), '--all', '--headless', '--no-sandbox'], { cwd: ROOT, env: { ...process.env, TMPDIR: tmp }, stdio: ['ignore', 'pipe', 'pipe'] });
    const closed = new Promise<void>((r) => child.once('close', () => r()));
    let log = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (b: Buffer) => { log += b; process.stdout.write(b); });
    try {
        for (const end = Date.now() + 90_000; !log.includes('준비 끝'); await wait(500)) {
            if (child.exitCode !== null || Date.now() > end) throw new Error(`시험 브라우저가 준비되지 않음: ${/^\w*Error: .+$/m.exec(log)?.[0] ?? log.trim().split('\n').at(-1)}`);
        }
        run.to = /: [\d.]+ → ([\d.]+)/.exec(log)?.[1] ?? '';
        run.before = await until(90_000, (t) => t.pane >= MIN_CHATS);
        if (!run.before) throw new Error('방송 채팅이 적음');
        const updated = await call<State>('/update');
        const after = updated.tabs[0];
        if (!after || after.error) throw new Error(after?.error ?? '방송 탭 없음');
        run.after = { ...after, version: updated.version };
        const seen = new Set([...run.before.keys, ...after.keys]);
        run.resumed = !!(await until(60_000, (t) => t.keys.some((k) => !seen.has(k))));
        await call('/reload');
        await until(60_000, (t) => t.pane >= MIN_CHATS);
        run.gap = (await call<{ record: { changes: string[] }[] }>('/gap')).record[0]?.changes;
    } catch (e) {
        run.error = String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300);
    } finally {
        child.kill('SIGINT');
        await Promise.race([closed, wait(10_000)]);
        await wait(1000);
        rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    }
    return run;
}

async function main(): Promise<void> {
    const at = Date.now();
    const oldDir = flag('old');
    const version = oldDir ? (JSON.parse(readFileSync(join(oldDir, 'manifest.json'), 'utf8')) as { version: string }).version : storeVersion();
    if (!version) return writeCheck({ check: 'update', at, status: 'unknown', note: '스토어 버전을 읽지 못함 (info 작업)', findings: [] });
    const old = oldDir ? { dir: oldDir, version } : await releaseExtension(version);
    const next = flag('new') ?? join(ROOT, '.output/e2e/chrome-mv3');
    if (!flag('new')) execFileSync('npx', ['tsx', 'tests/e2e/build.ts'], { cwd: ROOT, stdio: 'inherit' });
    // 1위는 채팅이 너무 빨라 수집 창이 바로 상한에 걸린다
    const lives = (await fetchJson<{ content: { data: { channel: { channelId: string } }[] } }>('https://api.chzzk.naver.com/service/v1/lives?size=20&sortType=POPULAR')).content.data.slice(9).map((d) => `https://chzzk.naver.com/live/${d.channel.channelId}`);
    if (!lives.length) throw new Error('볼 방송이 없음');
    const cases = [[false, true], [true, true], [false, false], [true, false]].filter((_, i) => flag('only') === undefined || Number(flag('only')) === i);
    const runs: UpdateRun[] = [];
    for (const [socket, persist] of cases) {
        let run = await one(old, next, socket, persist, lives[runs.length % lives.length]);
        // 조용한 방송일 수 있다. 확인 못 했거나 이상하면 다른 방송에서 한 번 더 본다
        const first = problemsOf(run);
        if (first.unknown || first.problems.length) run = await one(old, next, socket, persist, lives[(runs.length + 4) % lives.length]);
        runs.push(run);
        console.log(`[update] ${run.name} v${run.from} → v${run.to} 전 ${run.before?.pane ?? '-'} 후 ${run.after?.pane ?? '-'} ${JSON.stringify(problemsOf(run))} ${run.gap?.join(' / ') ?? ''}`);
    }
    writeJson('update', { at, runs: runs.map(({ before, after, ...r }) => ({ ...r, before: before?.pane, after: after?.pane })) });
    writeCheck(judgeUpdate(runs, at));
}

main().then(() => process.exit(0)).catch((e) => {
    writeCheck({ check: 'update', at: Date.now(), status: 'error', findings: [], note: String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300) });
    console.error(`[update] ${new Date().toISOString()}`, e);
    process.exit(1);
});
