/**
 * 기능 전수 시험. 확장의 기능을 하나씩 실제로 조작해 확인한다 (tests/e2e, docs/e2e.md).
 *  - 실제 방송: 매번. 치지직을 새로 배포했을 때(deploy)와 6시간마다. 화면이 바뀌어 고장 난 기능을 찾는다
 *  - 가짜 페이지: 하루 한 번, 또는 리포가 바뀌었을 때. 목록의 모든 기능을 본다
 *
 * 지금 master를 빌드해 시험한다. 시험 코드가 확장 코드와 같은 때의 것이어야 해서다.
 * 스토어에 나간 버전이 수집하는지는 live, main 작업이 본다.
 *
 * 실패한 기능마다 위험 사건 하나(features:<실행>:<기능>). 두 번(실제 방송은 서로 다른 방송에서) 다 실패해야 실패로 본다.
 * 결과: watch/features.json, 보고서 checks/features.json
 */
import { execFileSync, spawnSync } from 'child_process';
import { existsSync, readFileSync, rmSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { judgeFeatures, type FeatureResult, type PlaywrightReport } from './features-judge.ts';
import { readJson, writeCheck, writeJson } from './state.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const DAY = 24 * 3_600_000;

export interface FeaturesState { at: number; commit: string; live?: FeatureResult; full?: FeatureResult; fullAt?: number; fullCommit?: string; combo?: number }

function run(live: boolean, combo = 0): FeatureResult {
    const out = join(ROOT, `.output/e2e-report-${live ? 'live' : 'full'}.json`);
    rmSync(out, { force: true });
    // cron에는 언어 설정이 없어 Chromium이 한글 파일 이름을 download로 바꾼다
    const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: 'C.UTF-8', E2E_REPORT: out, E2E_EXT: join(ROOT, '.output/e2e/chrome-mv3'), E2E_WORKERS: '2' };
    if (live) Object.assign(env, { E2E_LIVE: '1', E2E_COMBO: String(combo) }); else delete env.E2E_LIVE;
    const r = spawnSync('npx', ['playwright', 'test', '-c', 'tests/e2e/playwright.config.ts'], { cwd: ROOT, env, encoding: 'utf8', timeout: 25 * 60_000, maxBuffer: 1 << 26 });
    console.log(r.stdout?.split('\n').slice(-60).join('\n'), r.stderr ?? '');
    if (!existsSync(out)) throw new Error(`시험이 결과를 남기지 않음 (종료 코드 ${r.status}, ${r.signal ?? '신호 없음'})`);
    return judgeFeatures(JSON.parse(readFileSync(out, 'utf8')) as PlaywrightReport, live ? 'live' : 'full');
}

const head = () => execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
let built = '';
/** 빌드한 뒤에 확장이나 시험이 바뀌었는지. 문서나 감시 코드만 바뀐 것은 아니다 */
const moved = () => built !== head() && spawnSync('git', ['diff', '--quiet', built, 'HEAD', '--', '.', ':!docs', ':!ops', ':!*.md'], { cwd: ROOT }).status !== 0;
function build(): void {
    built = head();
    execFileSync('npx', ['tsx', 'tests/e2e/build.ts'], { cwd: ROOT, stdio: 'inherit' });
}
/** 도는 중에 pull이 새 시험을 가져오면 옛 빌드를 새 시험으로 보게 된다. 그때 난 실패는 새로 빌드해 한 번 더 본다 */
function runFresh(live: boolean, combo?: number): FeatureResult {
    if (moved()) build();
    const first = run(live, combo);
    if (!first.failed || !moved()) return first;
    console.log(`[features] 도는 중에 코드가 바뀜 (${built} → ${head()}). 다시 빌드해 시험`);
    build();
    return run(live, combo);
}

const at = Date.now();
const prev = readJson<FeaturesState>('features');
try {
    build();
    const commit = built;
    // 실제 방송의 설정 조합은 두 가지씩 돌아가며 본다. 통과했을 때만 넘어간다. 넘어가면 고치지 않은 사건이 닫힌다
    const stay = [...(prev?.live?.findings.map((f) => f.key) ?? []), ...(prev?.live?.unknownParts.map((u) => `features:${u.part}`) ?? [])].includes('features:live:combo');
    const combo = (prev?.combo ?? -1) + (stay ? 0 : 1);
    const state: FeaturesState = { ...prev, at, commit, combo, live: runFresh(true, Math.max(combo, 0)) };
    if (process.argv.includes('--full') || prev?.fullCommit !== commit || at - (prev?.fullAt ?? 0) > DAY) {
        Object.assign(state, { full: runFresh(false), fullAt: at, fullCommit: built });
    }
    if (!process.argv.includes('--dry-run')) writeJson('features', state);
    // 가짜 페이지 시험을 건너뛴 때는 지난 결과를 그대로 싣는다. 빼면 고치지 않은 사건이 닫힌다
    const results = [state.live, state.full].filter((r) => r !== undefined);
    const findings = results.flatMap((r) => r.findings);
    writeCheck({ check: 'features', at, status: findings.length ? 'issue' : 'ok', findings, unknownParts: results.flatMap((r) => r.unknownParts) });
    console.log(`[features] ${new Date(at).toISOString()} ${commit} ${results.map((r) => `${r.run} 통과 ${r.passed}, 실패 ${r.failed}, 확인 못 함 ${r.unknown}`).join(' / ')}`);
} catch (e) {
    writeCheck({ check: 'features', at, status: 'error', findings: [], note: String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300) });
    console.error(`[features] ${new Date(at).toISOString()}`, e);
    process.exit(1);
}
