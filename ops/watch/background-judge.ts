/** 숨긴 탭 수집 시험(background-check.ts)의 판정. 입출력 없는 순수 함수만 둔다 */
import type { CheckReport, Finding } from './incidents.ts';

/** scripts/background-collect-test.mjs --out의 results 하나. 숨긴 때부터 그 시각까지 합친 값 */
export interface BackgroundResult {
    minutes: number;
    tab: string;
    channel: string;
    sent: number;
    lostPane: number;
    lostArchive: number;
    socketClosed: number;
    hidden: boolean;
}
export interface BackgroundRun { at: number; version: string; results: BackgroundResult[]; resumed: Record<string, boolean | null> }

/** 이보다 많이 빠지면 유실로 본다. 스크립트의 MAX_LOSS와 같은 값 */
export const MAX_LOSS = 0.001;
/** 1분에 이만큼도 안 왔으면 확인 못 한 것으로 본다 */
const MIN_PER_MINUTE = 10;
const LABEL = { pane: '수집 창에 일부 채팅이 없음', archive: '보관함에 일부 채팅이 없음', stopped: '다시 앞으로 가져온 뒤 새 채팅이 수집되지 않음' };

export function judgeBackground(run: BackgroundRun): CheckReport {
    const findings: Finding[] = [];
    const unknownParts: { part: string; note: string }[] = [];
    const tabs = [...new Set(run.results.map((r) => r.tab))];
    for (const tab of tabs) {
        const all = run.results.filter((r) => r.tab === tab);
        const last = all.at(-1)!;
        const shown = all.some((r) => !r.hidden);
        if (shown || last.sent < last.minutes * MIN_PER_MINUTE) {
            unknownParts.push({ part: tab, note: shown ? '탭이 숨겨지지 않음' : `방송 채팅이 적음 (${last.minutes}분에 ${last.sent}개)` });
            continue;
        }
        // 화면 경로는 숨긴 탭에서 채팅이 빠지는 것이 당연하다. 치지직이 숨긴 탭의 화면을 다 그리지 않는다. 그래서 소켓이 주
        // 경로이고, 화면 경로는 소켓을 못 쓸 때의 예비다. 고칠 대상이 아니라 참고로만 남긴다(2027-01-01)
        const level = tab === '소켓 경로' ? 'risk' : 'info';
        const add = (problem: keyof typeof LABEL, lines: string[]) => findings.push({
            key: `background:${problem}:${tab}`, part: tab, level,
            title: `숨긴 탭 수집 시험 (${tab}): ${LABEL[problem]}`,
            lines: [...lines, '재현: scripts/background-collect-test.mjs'],
        });
        for (const [problem, lost] of [['pane', 'lostPane'], ['archive', 'lostArchive']] as const) {
            if (last[lost] > last.sent * MAX_LOSS) add(problem, [`${last.sent}개 중 ${last[lost]}개`, all.map((r) => `${r.minutes}분 ${r[lost]}/${r.sent}`).join(', ')]);
        }
        if (run.resumed[tab] === false) add('stopped', [`${last.minutes}분 숨긴 뒤`]);
    }
    if (!tabs.length || unknownParts.length === tabs.length) return { check: 'background', at: run.at, status: 'unknown', note: unknownParts[0]?.note ?? '결과 없음', findings };
    return { check: 'background', at: run.at, status: findings.length ? 'issue' : 'ok', findings, ...(unknownParts.length ? { unknownParts } : {}) };
}
