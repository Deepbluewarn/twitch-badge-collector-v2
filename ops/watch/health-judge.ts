/**
 * 감시 작업이 겉으로는 성공하면서 실제로는 아무것도 확인하지 못하는 경우의 판정. 입출력 없는 순수 함수만 둔다.
 *
 *  - judgeServices    꺼졌거나 등록이 지워진 상주 서비스 (heartbeat.ts)
 *  - harvestAge       harvester는 떠 있는데 새 채팅이 들어오지 않음 (new-badges.ts)
 *  - judgeInfo        스토어, GA를 읽지 못함 (info.ts)
 *  - judgePublishRuns 실행한 배포 작업이 도중에 실패함 (publish-result.ts)
 */
import type { CheckReport, Finding } from './incidents.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** 등록이 지워진 서비스의 상태. 2026-10-25에 harvester가 이렇게 멈췄다 */
export const UNREGISTERED = '등록 없음';

export function judgeServices(services: { name: string; state: string }[]): Finding[] {
    return services.filter((s) => s.state !== 'active').map((s) => ({
        key: `heartbeat:service:${s.name}`,
        level: 'risk',
        title: `서비스 ${s.name}: ${s.state}`,
        lines: [s.state === UNREGISTERED ? `서비스 파일을 다시 설치: ops/systemd/${s.name}.service` : `systemctl --user status ${s.name}`],
    }));
}

/** 인기 방송 30곳에 붙어 있어 채팅이 이만큼 끊기는 일은 없다 */
export const HARVEST_STALE_MS = HOUR;

/** 마지막 채팅이 너무 오래됐으면 그 사실을, 아니면 undefined */
export function harvestAge(lastSeen: number[], now: number): string | undefined {
    const last = lastSeen.reduce((a, b) => Math.max(a, b), 0);
    if (now - last < HARVEST_STALE_MS) return undefined;
    return last ? `harvester가 ${Math.round((now - last) / MIN)}분째 배지를 수집하지 못함` : 'harvester 데이터에 배지가 없음';
}

/** 부분마다 읽지 못한 이유. 읽었으면 undefined */
export function judgeInfo(parts: Record<string, string | undefined>, at: number): CheckReport {
    const unknownParts = Object.entries(parts).flatMap(([part, note]) => (note ? [{ part, note }] : []));
    return { check: 'info', at, status: 'ok', findings: [], ...(unknownParts.length ? { unknownParts } : {}) };
}

export interface WorkflowRun {
    event: string;
    status: string;
    conclusion: string | null;
    display_title: string;
    created_at: string;
    html_url: string;
}

const PASSED = new Set(['success', 'skipped', 'cancelled', 'neutral']);
/** GitHub 예약은 ovm이 이 안에 직접 실행했으면 Chrome을 건너뛰고 성공으로 끝난다 (scheduled-publish.yml) */
const SPARE_MS = 12 * HOUR;

/** 같은 작업(제목)마다 가장 최근에 끝난 실행을 본다. 아무 일도 하지 않은 예비 실행의 성공으로 앞의 실패를 덮지 않는다 */
export function judgePublishRuns(workflows: Record<string, WorkflowRun[]>, at: number): CheckReport {
    const findings: Finding[] = [];
    for (const [file, runs] of Object.entries(workflows)) {
        const time = (r: WorkflowRun) => Date.parse(r.created_at);
        const spare = (r: WorkflowRun) => r.event === 'schedule' && r.conclusion === 'success'
            && runs.some((x) => x.event === 'workflow_dispatch' && x.display_title === r.display_title && time(r) > time(x) && time(r) - time(x) < SPARE_MS);
        const latest = new Map<string, WorkflowRun>();
        for (const r of runs.filter((x) => x.status === 'completed' && !spare(x)).sort((a, b) => time(b) - time(a))) {
            if (!latest.has(r.display_title)) latest.set(r.display_title, r);
        }
        for (const [title, r] of latest) {
            if (PASSED.has(r.conclusion ?? '')) continue;
            findings.push({ key: `publish-result:${file}:${title}`, level: 'risk', title: `스토어 배포 작업 실패: ${title}`, lines: [`결과: ${r.conclusion ?? '모름'}`, r.html_url] });
        }
    }
    return { check: 'publish-result', at, status: findings.length ? 'issue' : 'ok', findings };
}
