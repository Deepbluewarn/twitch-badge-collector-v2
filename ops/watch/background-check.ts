/**
 * 하루 세 번: 방송 탭을 뒤로 숨겨 30분 두고 채팅이 빠짐없이 수집되는지 지금 master로 본다. 35분쯤 걸린다.
 * 시험은 scripts/background-collect-test.mjs가 하고 여기서는 띄우고 판정한다(background-judge.ts).
 * 결과: watch/background.json에 최근 KEEP번, 보고서 checks/background.json
 *
 * 시험용: --minutes=1, --ext=<확장 폴더>, --dry-run(보고서와 기록을 쓰지 않음)
 */
import { execFileSync, spawnSync } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { judgeBackground, type BackgroundRun } from './background-judge.ts';
import { readJson, writeCheck, writeJson } from './state.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const KEEP = 90;
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const at = Date.now();
const tmp = mkdtempSync(join(tmpdir(), 'tbc-bgc-'));
try {
    const ext = flag('ext') ?? join(ROOT, '.output/e2e/chrome-mv3');
    if (!flag('ext')) execFileSync('npx', ['tsx', 'tests/e2e/build.ts'], { cwd: ROOT, stdio: 'inherit' });
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const out = join(tmp, 'result.json');
    // SIGINT로 멈춰야 시험이 브라우저를 닫고 프로필을 지운다
    const r = spawnSync('node', ['scripts/background-collect-test.mjs', ext, '--minutes', flag('minutes') ?? '10,20,30', '--out', out, '--no-sandbox'], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], timeout: 45 * 60_000, killSignal: 'SIGINT' });
    if (!existsSync(out)) throw new Error(`시험이 결과를 남기지 않음 (종료 코드 ${r.status}, ${r.signal ?? '신호 없음'})`);
    const run = JSON.parse(readFileSync(out, 'utf8')) as BackgroundRun;
    if (!process.argv.includes('--dry-run')) writeJson('background', { runs: [{ ...run, commit }, ...(readJson<{ runs: BackgroundRun[] }>('background')?.runs ?? [])].slice(0, KEEP) });
    writeCheck(judgeBackground({ ...run, at }));
} catch (e) {
    writeCheck({ check: 'background', at, status: 'error', findings: [], note: String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300) });
    console.error(`[background] ${new Date(at).toISOString()}`, e);
    process.exitCode = 1;
} finally {
    rmSync(tmp, { recursive: true, force: true });
}
