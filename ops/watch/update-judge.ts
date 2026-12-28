/** 실제 업데이트 시험(update-check.ts)의 판정. 입출력 없는 순수 함수만 둔다. 기준은 CLAUDE.md "릴리스 전 실제 업데이트 시험" */
import type { CheckReport, Finding } from './incidents.ts';
import { isSocketKey } from './live-path.ts';

/** real-update-test.mjs /state의 방송 탭 하나 */
export interface TabState { pane: number; stale: number; notice: boolean; keys: string[] }

export interface UpdateRun {
    /** 예: 소켓 켬, 채팅 유지 끔 */
    name: string;
    socket: boolean;
    from: string;
    to: string;
    error?: string;
    before?: TabState;
    /** 업데이트 12초 뒤 */
    after?: TabState & { version: string };
    /** 업데이트 뒤에 새 채팅이 수집됐는지 */
    resumed?: boolean;
    /** /gap이 남긴 변화. 예: "1200ms 모아보기 35 안내 띠" */
    gap?: string[];
}

/** 수집 창의 채팅 수가 이쯤이면 오래된 채팅은 저절로 지워진다 */
const NEAR_CAP = 95;
/** 끊긴 뒤 이동안은 채팅이 그대로여야 한다 */
const HOLD_MS = 6000;

const LABEL = {
    version: '새 버전으로 업데이트되지 않음',
    pane: '업데이트 뒤 수집 창이 하나가 아님',
    lost: '업데이트하면 수집한 채팅이 사라짐',
    notice: '업데이트가 끝났는데 새로고침 안내가 표시됨',
    stopped: '업데이트 뒤 새 채팅이 수집되지 않음',
    gap: '확장이 멈춘 동안 수집한 채팅이 사라짐',
    'gap-notice': '확장이 멈췄는데 새로고침 안내가 표시되지 않음',
};
export type UpdateProblem = keyof typeof LABEL;

export function parseGap(changes: string[]): { t: number; n: number; notice: boolean }[] {
    return changes.flatMap((c) => {
        const m = /^(\d+)ms 모아보기 (창 없음|\d+)( 안내 띠)?$/.exec(c);
        return m ? [{ t: Number(m[1]), n: m[2] === '창 없음' ? 0 : Number(m[2]), notice: !!m[3] }] : [];
    });
}

export function problemsOf(run: UpdateRun): { problems: UpdateProblem[]; unknown?: string } {
    const { before, after } = run;
    if (run.error) return { problems: [], unknown: run.error };
    if (!before || !after) return { problems: [], unknown: '결과 없음' };
    if (!run.socket && before.keys.some(isSocketKey)) return { problems: [], unknown: '소켓이 꺼지지 않음' };
    const problems: UpdateProblem[] = [];
    if (after.version !== run.to) return { problems: ['version'] };
    if (after.stale || !after.pane) problems.push('pane');
    const left = new Set(after.keys);
    if (before.keys.filter((k) => !left.has(k)).length > 1 && after.pane < NEAR_CAP) problems.push('lost');
    if (after.notice) problems.push('notice');
    if (!run.resumed) problems.push('stopped');
    const gap = parseGap(run.gap ?? []);
    if (!gap.length) return { problems, unknown: problems.length ? undefined : '빈틈 기록 없음' };
    if (gap.some((g) => g.t <= HOLD_MS && g.n < gap[0].n - 1)) problems.push('gap');
    if (!gap.some((g) => g.notice)) problems.push('gap-notice');
    return { problems };
}

export function judgeUpdate(runs: UpdateRun[], at: number): CheckReport {
    const findings: Finding[] = [];
    const unknownParts: { part: string; note: string }[] = [];
    for (const run of runs) {
        const { problems, unknown } = problemsOf(run);
        if (unknown) unknownParts.push({ part: run.name, note: unknown });
        for (const p of problems) findings.push({
            key: `update:${p}:${run.name}`,
            part: run.name,
            level: 'risk',
            title: `실제 업데이트 시험 (${run.name}): ${LABEL[p]}`,
            lines: [`v${run.from}에서 v${run.to}로`, '재현: scripts/real-update-test.mjs (CLAUDE.md "릴리스 전 실제 업데이트 시험")'],
            evidence: { before: run.before?.pane, after: run.after?.pane, gap: run.gap },
        });
    }
    if (runs.length && unknownParts.length === runs.length) return { check: 'update', at, status: 'unknown', note: unknownParts[0].note, findings };
    return { check: 'update', at, status: findings.length ? 'issue' : 'ok', findings, ...(unknownParts.length ? { unknownParts } : {}) };
}
