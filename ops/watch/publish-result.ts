/**
 * 스토어 배포 작업(GitHub Actions)이 끝까지 성공했는지 본다. heartbeat가 10분마다 부른다.
 * publish.ts는 배포를 시작시키기만 하므로 그 뒤의 실패(스토어 거절, 토큰 만료)는 여기서만 보인다.
 * 토큰: ops.env GITHUB_ACTIONS_TOKEN. 공개 리포라 없어도 읽히지만 시간당 60번 제한이 있다.
 */
import { judgePublishRuns, type WorkflowRun } from './health-judge.ts';
import { REPO, attempt, fetchJson, isError, writeCheck } from './state.ts';

const WORKFLOWS = ['scheduled-publish.yml', 'publish.yml'];

export async function checkPublishResult(now: number): Promise<void> {
    const token = process.env.GITHUB_ACTIONS_TOKEN;
    const runs = await attempt(async () => Object.fromEntries(await Promise.all(WORKFLOWS.map(async (file) => {
        const body = await fetchJson<{ workflow_runs: WorkflowRun[] }>(`https://api.github.com/repos/${REPO}/actions/workflows/${file}/runs?per_page=20`, {
            headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            signal: AbortSignal.timeout(20_000),
        });
        return [file, body.workflow_runs] as const;
    }))));
    writeCheck(isError(runs)
        ? { check: 'publish-result', at: now, status: 'unknown', note: runs.error, findings: [] }
        : judgePublishRuns(runs, now));
}
