/**
 * '문장으로 만들기'(src/filter/jev/plan.ts) 정확도 시험. 진짜 Jev를 부른다.
 *
 *   TYPESAFE_API_KEY=... npx tsx scripts/jev/filter-eval.ts [out.json]
 *   TRACE=1 ONLY='스트리머가 친|3위' ...   예문 몇 개만, Jev 답까지 찍기
 *   SET=odd ...                            묶음 하나만(tuned, holdout, more, odd, fresh)
 *
 * 예문: 2026-10-31 시험(cases.ts)의 필터 예문 + 채팅 종류와 필터 여럿 예문(아래 MORE) + 엉뚱한 입력(odd-cases.ts) + 다듬지 않은 새 예문(fresh-cases.ts).
 * 결과 필터 전체가 기대와 같아야 맞음(순서는 보지 않는다). out.json에는 예문마다 Jev에 물은 질문, 답, 응답한 모델 버전도 남긴다(cut-sweep.ts가 읽는다).
 * 따옴표가 있으면 따옴표 안 값만, 없으면 낱말 묶음에서 고른다. 안내가 뜨는 문장은 일부만 만들지 않고 아무것도 만들지 않는다.
 * 틀린 것 중 필터를 만든 것(엉뚱한 필터)과 만들지 않은 것을 나눠 센다.
 */
import { writeFileSync } from 'node:fs';
import { CASES, SETS, pool, run, usage } from './eval-core';

const results = await pool(CASES, 4, c => run(c));
for (const set of SETS) {
    const rs = results.filter(r => r.set === set);
    if (rs.length) console.log(`${set}: ${rs.filter(r => r.ok).length}/${rs.length}, 엉뚱한 필터 ${rs.filter(r => !r.ok && r.got.length).length}`);
}
for (const r of results.filter(r => !r.ok)) console.log(`✗ [${r.set}] ${r.text}\n   기대 ${JSON.stringify(r.expected)}${r.expectEdit ? ' (수정 요청)' : ''}\n   결과 ${JSON.stringify(r.got)} 안내 ${r.hints.join(',') || '-'}${r.channel || r.expectChannel ? ` 채널 ${r.channel ?? '-'} (기대 ${r.expectChannel ?? '-'})` : ''}`);
console.log(`호출 ${usage.calls}번, 입력 토큰 ${usage.tokens} (예문당 평균 ${Math.round(usage.tokens / CASES.length)}, 약 $${(usage.tokens * 42 / 1e9).toFixed(4)})`);
console.log(`모델 ${[...new Set(results.flatMap(r => r.steps.map(x => x.model ?? '모름')))].join(', ')}`);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(results, null, 1));
