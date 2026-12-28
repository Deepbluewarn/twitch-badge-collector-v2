/**
 * 스토어에 나가 있는 확장의 기능 시험. 실제 방송에서 도는 시험(@live)만 한다. 6시간마다, 치지직이 배포했을 때.
 * features는 지금 master를 시험하므로 사용자가 쓰는 버전에서만 고장 난 기능은 여기서 보인다.
 *
 * 시험 코드도 그 버전의 것을 쓴다. master의 시험은 아직 나가지 않은 기능까지 본다.
 * 그 버전의 코드가 master와 같으면 features가 이미 본 것이라 건너뛴다.
 *
 * 결과: watch/store-features.json, 보고서 checks/store-features.json (사건 features:store:<기능>)
 */
import { execFileSync, spawnSync } from 'child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { judgeFeatures, type PlaywrightReport } from './features-judge.ts';
import { releaseExtension, storeVersion } from './release.ts';
import { CACHE_DIR, writeCheck, writeJson } from './state.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = join(CACHE_DIR, 'src');
/** 확장이 달라질 수 있는 파일과 시험 */
const CODE = ['src', 'public', 'tests/e2e', 'wxt.config.ts', 'package-lock.json'];

const sameAsMaster = (tag: string) => spawnSync('git', ['diff', '--quiet', tag, 'HEAD', '--', ...CODE], { cwd: ROOT }).status === 0;

/** 그 버전의 소스. 시험만 쓰므로 node_modules는 지금 것을 같이 쓴다 */
function checkout(version: string): string {
    const dir = join(SRC, version);
    if (existsSync(join(dir, 'tests/e2e'))) return dir;
    rmSync(SRC, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const tar = execFileSync('git', ['archive', `v${version}`], { cwd: ROOT, maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', dir], { input: tar });
    cpSync(join(ROOT, '.wxt'), join(dir, '.wxt'), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
    if (!readdirSync(join(dir, 'tests/e2e')).length) throw new Error(`v${version}에 기능 시험이 없음`);
    return dir;
}

const at = Date.now();
const check = 'store-features';
try {
    const version = storeVersion();
    if (!version) {
        writeCheck({ check, at, status: 'unknown', note: '스토어 버전을 읽지 못함 (info 작업)', findings: [] });
    } else if (sameAsMaster(`v${version}`)) {
        writeCheck({ check, at, status: 'ok', note: `v${version}은 master와 같아 features가 본다`, findings: [] });
        console.log(`[store-features] ${new Date(at).toISOString()} ${version} master와 같아 건너뜀`);
    } else {
        const dir = checkout(version);
        const ext = await releaseExtension(version);
        const out = join(dir, 'e2e-report.json');
        rmSync(out, { force: true });
        const env = { ...process.env, LC_ALL: 'C.UTF-8', E2E_LIVE: '1', E2E_REPORT: out, E2E_EXT: ext.dir, E2E_WORKERS: '2' };
        const r = spawnSync('npx', ['playwright', 'test', '-c', 'tests/e2e/playwright.config.ts'], { cwd: dir, env, encoding: 'utf8', timeout: 25 * 60_000, maxBuffer: 1 << 26 });
        console.log(r.stdout?.split('\n').slice(-60).join('\n'), r.stderr ?? '');
        if (!existsSync(out)) throw new Error(`시험이 결과를 남기지 않음 (종료 코드 ${r.status}, ${r.signal ?? '신호 없음'})`);
        const result = judgeFeatures(JSON.parse(readFileSync(out, 'utf8')) as PlaywrightReport, 'store');
        writeJson(check, { at, version, ...result });
        writeCheck({ check, at, status: result.findings.length ? 'issue' : 'ok', findings: result.findings, unknownParts: result.unknownParts });
        console.log(`[store-features] ${new Date(at).toISOString()} v${version} 통과 ${result.passed}, 실패 ${result.failed}, 확인 못 함 ${result.unknown}`);
    }
} catch (e) {
    writeCheck({ check, at, status: 'error', findings: [], note: String((e as Error)?.message ?? e).split('\n')[0].slice(0, 300) });
    console.error(`[store-features] ${new Date(at).toISOString()}`, e);
    process.exit(1);
}
