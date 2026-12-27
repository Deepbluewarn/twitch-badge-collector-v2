/**
 * 매일 새벽 4시: GitHub의 배포 작업(.github/workflows/scheduled-publish.yml)을 실행한다.
 * GitHub 예약은 몇 시간씩 늦게 돌아(2026-12, 6시 47분에서 10시 7분) ovm이 정각에 실행하고, 예약은 예비로 둔다.
 * 낼 것이 없는 날에도 실행한다. 무엇을 낼지는 배포 작업이 정한다(대기 중인 Chrome 게시, 배포 비율 올리기, Firefox 제출).
 *
 * 토큰: ~/.config/badge-collector/ops.env GITHUB_ACTIONS_TOKEN (fine-grained, 이 리포만, Actions 읽기와 쓰기)
 * 만료 7일 전부터 위험 사건(publish:token-expiring)으로 알린다.
 * 실패하면 위험 사건(publish:dispatch)으로 남긴다. 그날은 늦게라도 GitHub 예약이 낸다.
 * --dry-run: 토큰으로 배포 작업을 읽어 보기만 한다.
 */
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { DRY_RUN } from '../common.ts';
import { REPO, writeCheck } from './state.ts';

const OPS_ENV = join(homedir(), '.config/badge-collector/ops.env');
if (existsSync(OPS_ENV)) process.loadEnvFile(OPS_ENV);
const WORKFLOW = `https://api.github.com/repos/${REPO}/actions/workflows/scheduled-publish.yml`;
const TRIES = 3;

/** 돌려주는 값은 토큰 만료 시각(응답 헤더, 예: 2027-03-27 14:25:33 UTC). 모르면 null */
async function call(url: string, init: RequestInit = {}): Promise<number | null> {
    const token = process.env.GITHUB_ACTIONS_TOKEN;
    if (!token) throw new Error('GITHUB_ACTIONS_TOKEN이 없음');
    const res = await fetch(url, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'badge-collector-ops' },
        signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw Object.assign(new Error(`GitHub 응답 ${res.status}: ${(await res.text()).slice(0, 200)}`), { status: res.status });
    const expires = Date.parse(res.headers.get('github-authentication-token-expiration') ?? '');
    return Number.isNaN(expires) ? null : expires;
}

async function dispatch(): Promise<number | null> {
    for (let i = 1; ; i++) {
        try {
            return await call(`${WORKFLOW}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'master' }) });
        } catch (e) {
            // GitHub 서버 오류(5xx)일 때만 다시 한다. 응답을 못 받았으면 이미 시작됐을 수 있고, 두 번 돌면 배포 비율이 두 번 오른다
            const status = (e as { status?: number }).status;
            if (i >= TRIES || !status || status < 500) throw e;
            await new Promise((r) => setTimeout(r, 20_000));
        }
    }
}

async function main(): Promise<void> {
    if (DRY_RUN) {
        const expires = await call(WORKFLOW);
        console.log(`[publish] 토큰으로 배포 작업을 읽음, 토큰 만료 ${expires ? new Date(expires).toISOString() : '모름'} (실행 권한은 실제로 돌려야 확인된다)`);
        return;
    }
    const at = Date.now();
    try {
        const expires = await dispatch();
        const left = expires === null ? null : Math.floor((expires - at) / 86_400_000);
        const expiring = left !== null && left <= 7;
        writeCheck({ check: 'publish', at, status: expiring ? 'issue' : 'ok', note: '배포 작업을 실행함', findings: expiring ? [{
            key: 'publish:token-expiring', level: 'risk', title: `새벽 배포 토큰이 ${left}일 뒤 만료`,
            lines: ['새 토큰: GitHub fine-grained, twitch-badge-collector-v2만, Actions 읽기와 쓰기', 'ovm ~/.config/badge-collector/ops.env의 GITHUB_ACTIONS_TOKEN을 바꾼다'],
        }] : [] });
        console.log(`[publish] ${new Date(at).toISOString()} 배포 작업을 실행함`);
    } catch (e) {
        writeCheck({ check: 'publish', at, status: 'issue', note: '배포 작업을 실행하지 못함', findings: [{
            key: 'publish:dispatch', level: 'risk', title: '새벽 4시 배포 작업을 실행하지 못함. GitHub 예약이 늦게 실행한다',
            lines: [String(e), 'ovm ~/.config/badge-collector/ops.env의 GITHUB_ACTIONS_TOKEN (Actions 읽기와 쓰기, 만료 확인)'],
        }] });
        throw e;
    }
}

main().catch((err) => {
    console.error('[publish]', err);
    process.exit(1);
});
