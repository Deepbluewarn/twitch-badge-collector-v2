/**
 * 확장 익명 사용 통계를 모아 현황판에 넘긴다 (ops/usage-report.ts). 5분마다.
 * 기록은 늦게 오므로 어제 숫자도 며칠 동안 바뀐다.
 *
 * 같이 실제 사용자 수집 비율을 판정해 보고서(checks/collect.json)를 남긴다 (collect.ts).
 * AI로 만들기 중계의 실패와 한도 거절도 판정한다 (checks/jev.json, jev.ts).
 * AI로 만들기 이용 분석(결과, 결정, 사용량 분포)을 현황판에 넘긴다 (jev-usage.json, ../jev-usage.ts).
 */
import { kstDate } from '../common.ts';
import { fetchCollect, fetchUsage } from '../usage-report.ts';
import { collectTarget, judgeCollect } from './collect.ts';
import { fetchJev, judgeJev } from './jev.ts';
import { fetchJevUsage } from '../jev-usage.ts';
import { attempt, isError, writeCheck, writeJson } from './state.ts';

const result = await attempt(() => fetchUsage(kstDate(Date.now() - 86_400_000)));
writeJson('usage', result);
console.log(`[usage] ${new Date().toISOString()} ${'error' in result ? result.error : `${result.days}일치`}`);

const now = Date.now();
const target = collectTarget(kstDate(now), new Date(now + 9 * 3_600_000).getUTCHours());
const collect = await attempt(fetchCollect);
const report = isError(collect) ? { check: 'collect', at: now, status: 'error' as const, note: collect.error, findings: [] } : judgeCollect(collect.rows, target, now, collect.releasedAt);
writeCheck(report);
console.log(`[collect] ${target} ${report.status}${report.note ? ` (${report.note})` : ''} ${report.findings.map((f) => f.title).join(', ')}`);

const jev = await attempt(fetchJev);
const jevReport = isError(jev) ? { check: 'jev', at: now, status: 'error' as const, note: jev.error, findings: [] } : judgeJev(jev.hour, jev.day, now);
writeCheck(jevReport);
console.log(`[jev] ${jevReport.status}${jevReport.note ? ` (${jevReport.note})` : ''} ${jevReport.findings.map((f) => f.title).join(', ')}`);

const jevUsage = await attempt(fetchJevUsage);
writeJson('jev-usage', jevUsage);
console.log(`[jev-usage] ${isError(jevUsage) ? jevUsage.error : `${jevUsage.days.length}일치`}`);

if ('error' in result || isError(collect) || isError(jev) || isError(jevUsage)) process.exit(1);
