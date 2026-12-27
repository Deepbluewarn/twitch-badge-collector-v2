/**
 * 필터 'AI로 만들기' 중계(badgecollector.dev/api/filter-jev) 판정. 중계가 Analytics Engine(tbc_filter_jev)에 남긴
 * 결과(blob1 outcome, blob3 Jev 응답 코드)를 본다. 판정은 입출력 없는 순수 함수, 조회는 fetchJev.
 *
 *  - 최근 1시간 Jev 호출 실패(jev_error): 실패만 있으면 깨짐, 실패가 많으면 위험
 *  - 오늘(한도 날, UTC) 전체 한도에 닿음(global_limit): 모두가 막히므로 위험
 *  - 오늘 IP 한도에 닿음(ip_limit): 통신사 공유 IP(LTE) 사용자가 막히는지 보려는 참고
 */
import { sql } from '../usage-report.ts';
import type { CheckReport, Finding } from './incidents.ts';

/** 이보다 적은 실패는 보지 않는다 (한두 번은 Jev 쪽 순간 오류) */
export const MIN_ERRORS = 3;
/** 실패 / (성공 + 실패) */
export const RISK_ERROR_SHARE = 0.3;

export interface JevRow {
    outcome: string;
    /** Jev 응답 코드 (jev_error만) */
    status: string;
    n: number;
}

const sum = (rows: JevRow[], outcome: string) => rows.filter((r) => r.outcome === outcome).reduce((n, r) => n + r.n, 0);

/** hour: 최근 1시간, day: 오늘 한도 날 */
export function judgeJev(hour: JevRow[], day: JevRow[], at: number): CheckReport {
    const findings: Finding[] = [];
    const errors = sum(hour, 'jev_error');
    const ok = sum(hour, 'ok') + sum(hour, 'edit_request') + sum(hour, 'style_ok');
    if (errors >= MIN_ERRORS && errors / (ok + errors) >= RISK_ERROR_SHARE) {
        const codes = hour.filter((r) => r.outcome === 'jev_error').sort((a, b) => b.n - a.n).map((r) => `${r.status || '연결 실패'} ${r.n}건`);
        findings.push({
            key: 'jev:error',
            level: ok ? 'risk' : 'broken',
            title: `AI로 만들기 Jev 호출 실패 ${errors}건, 성공 ${ok}건 (최근 1시간)`,
            lines: [`응답 코드: ${codes.join(', ')}`, '확인: TypeSafe 상태, 사이트 JEV_API_KEY, functions/api/filter-jev.ts'],
        });
    }
    const global = sum(day, 'global_limit');
    if (global) {
        findings.push({
            key: 'jev:global',
            level: 'risk',
            title: `AI로 만들기 전체 한도 도달, 오늘 거절 ${global}건`,
            lines: ['한국 시각 9시(UTC 0시)까지 모든 사용자가 막힌다. 한도는 functions/api/filter-jev.ts GLOBAL_TOKENS'],
        });
    }
    const ip = sum(day, 'ip_limit');
    if (ip) {
        findings.push({
            key: 'jev:ip',
            level: 'info',
            title: `AI로 만들기 IP 한도 거절 오늘 ${ip}건`,
            lines: [`같은 날 사용자 한도 거절 ${sum(day, 'user_limit')}건. IP 한도가 사용자 한도보다 잦으면 통신사 공유 IP를 의심`],
        });
    }
    return { check: 'jev', at, status: findings.length ? 'issue' : 'ok', findings };
}

export async function fetchJev(): Promise<{ hour: JevRow[]; day: JevRow[] }> {
    const q = (where: string) =>
        sql(`SELECT blob1 AS outcome, blob3 AS status, SUM(_sample_interval) AS n FROM tbc_filter_jev WHERE ${where} GROUP BY outcome, status`);
    const today = new Date().toISOString().slice(0, 10);
    const [hour, day] = await Promise.all([q(`timestamp > NOW() - INTERVAL '1' HOUR`), q(`index1 = '${today}'`)]);
    const rows = (rs: Record<string, string | number>[]) => rs.map((r) => ({ outcome: String(r.outcome), status: String(r.status), n: Number(r.n) }));
    return { hour: rows(hour), day: rows(day) };
}
