/**
 * 'AI로 만들기' 이용 분석(docs/adr/0003-jev-usage-events.md). Analytics Engine tbc_filter_jev의 make, decision 기록과
 * 1차 요청의 "오늘 몇 번째"(double5)를 날짜(UTC, 중계 서버의 하루)별로 정리한다.
 * 읽기는 fetchJevUsage, 정리는 입출력 없는 summarizeJev. 일일 리포트(stats-report.ts)와 현황판(watch/usage.ts)이 쓴다.
 *
 * 사용량 분포: 설치가 그날 k번째 만들기를 하면 double5 = k인 1차 기록이 정확히 하나 생긴다.
 * 그래서 double5 = k인 줄의 수가 "그날 k번 이상 만든 설치 수"다. 설치를 가리지 않고 분포를 센다.
 */
import { sql, type SqlRow } from './usage-report.ts';

export const DAYS = 8;
/** 분포를 볼 횟수. 20은 하루 한도(사이트 functions/api/filter-jev.ts CLIENT_DAILY) */
export const STEPS = [1, 3, 5, 10, 20] as const;
const OUTCOMES = ['filled', 'hint', 'unclear', 'error'] as const;
const DECISIONS = ['added', 'cancelled', 'abandoned', 'remade'] as const;

export interface JevDay {
    day: string;
    makes: number;
    outcome: Record<(typeof OUTCOMES)[number], number>;
    /** 만들지 않은 이유 코드별 수(한 번에 여럿일 수 있다) */
    hints: Record<string, number>;
    decision: Record<(typeof DECISIONS)[number], number>;
    /** 추가 중 AI가 채운 것을 고친 것 */
    edited: number;
    /** k번 이상 만든 설치 수 */
    installs: Record<number, number>;
    /** 만들기 한 번 평균 */
    avgCalls: number;
    avgMs: number;
}
export interface JevUsage { at: number; days: JevDay[] }

const num = (v: string | number | undefined) => Number(v ?? 0) || 0;
const empty = (day: string): JevDay => ({
    day, makes: 0,
    outcome: { filled: 0, hint: 0, unclear: 0, error: 0 },
    hints: {},
    decision: { added: 0, cancelled: 0, abandoned: 0, remade: 0 },
    edited: 0, installs: {}, avgCalls: 0, avgMs: 0,
});

/** rows: make(day, outcome, hints, n, calls, ms), decision(day, decision, n, edited), steps(day, k, n) */
export function summarizeJev(make: SqlRow[], decision: SqlRow[], steps: SqlRow[], at: number): JevUsage {
    const byDay = new Map<string, JevDay>();
    const get = (day: string) => byDay.get(day) ?? byDay.set(day, empty(day)).get(day)!;
    const sums = new Map<string, { calls: number; ms: number }>();
    for (const r of make) {
        const d = get(String(r.day));
        const n = num(r.n);
        const o = String(r.outcome) as keyof JevDay['outcome'];
        if (!(o in d.outcome)) continue;
        d.outcome[o] += n;
        d.makes += n;
        for (const h of String(r.hints ?? '').split(',').filter(Boolean)) d.hints[h] = (d.hints[h] ?? 0) + n;
        const s = sums.get(d.day) ?? { calls: 0, ms: 0 };
        s.calls += num(r.calls);
        s.ms += num(r.ms);
        sums.set(d.day, s);
    }
    for (const d of byDay.values()) {
        const s = sums.get(d.day);
        if (s && d.makes) { d.avgCalls = s.calls / d.makes; d.avgMs = s.ms / d.makes; }
    }
    for (const r of decision) {
        const d = get(String(r.day));
        const k = String(r.decision) as keyof JevDay['decision'];
        if (!(k in d.decision)) continue;
        d.decision[k] += num(r.n);
        if (k === 'added') d.edited += num(r.edited);
    }
    for (const r of steps) get(String(r.day)).installs[num(r.k)] = num(r.n);
    return { at, days: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)) };
}

export async function fetchJevUsage(now = Date.now()): Promise<JevUsage> {
    const since = `timestamp > NOW() - INTERVAL '${DAYS}' DAY`;
    const [make, decision, steps] = await Promise.all([
        sql(`SELECT index1 AS day, blob3 AS outcome, blob4 AS hints, SUM(_sample_interval) AS n,
             SUM(double3 * _sample_interval) AS calls, SUM(double4 * _sample_interval) AS ms
             FROM tbc_filter_jev WHERE blob1 = 'make' AND ${since} GROUP BY day, outcome, hints`),
        sql(`SELECT index1 AS day, blob3 AS decision, SUM(_sample_interval) AS n, SUM(double2 * _sample_interval) AS edited
             FROM tbc_filter_jev WHERE blob1 = 'decision' AND ${since} GROUP BY day, decision`),
        // 1차 성공 기록만(Jev 오류는 횟수를 돌려놓아 같은 k가 다시 나온다)
        sql(`SELECT index1 AS day, double5 AS k, SUM(_sample_interval) AS n
             FROM tbc_filter_jev WHERE blob1 IN ('ok', 'edit_request') AND double1 = 1.0 AND double5 IN (${STEPS.map((k) => k.toFixed(1)).join(', ')}) AND ${since}
             GROUP BY day, k`),
    ]);
    return summarizeJev(make, decision, steps, now);
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '-');
const HINT_LABEL: Record<string, string> = {
    edit: '수정 요청', quote: '값 모름', action: '모으기/제외 모름', badge: '없는 배지', tab: '없는 탭',
    parts: '필터 5개 이상', channel: '채널 모름', channelManual: '트위치 채널', term: '닉네임/채널 모름',
};
export const hintLabel = (h: string) => HINT_LABEL[h] ?? h;

/** 일일 리포트 한 줄. 그날 만들기가 없으면 빈 문자열 */
export function jevLine(u: JevUsage, day: string): string {
    const d = u.days.find((x) => x.day === day);
    if (!d || !d.makes) return '';
    const top = Object.entries(d.hints).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([h, n]) => `${hintLabel(h)} ${n}`).join(', ');
    const added = d.decision.added;
    return `AI로 만들기 ${d.makes}번: 채움 ${pct(d.outcome.filled, d.makes)}, 만들지 않음 ${pct(d.outcome.hint, d.makes)}${top ? `(${top})` : ''}, `
        + `조건 없음 ${pct(d.outcome.unclear, d.makes)}, 오류 ${pct(d.outcome.error, d.makes)}`
        + ` / 채운 것 중 추가 ${pct(added, d.outcome.filled)}(고쳐서 ${added ? pct(d.edited, added) : '-'}), 취소 ${d.decision.cancelled}, 떠남 ${d.decision.abandoned}`
        + ` / 설치 ${d.installs[1] ?? 0}곳, 5번 이상 ${d.installs[5] ?? 0}, 한도 ${d.installs[20] ?? 0}`;
}
