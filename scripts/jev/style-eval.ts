/**
 * 'AI로 스타일 변경'(src/render/jev) 정확도 시험. 진짜 Jev를 부른다.
 *
 *   TYPESAFE_API_KEY=... npx tsx scripts/jev/style-eval.ts [out.json]
 *   ONLY='후원|금액' TRACE=1 ...   예문 몇 개만, Jev 답까지 찍기
 *   DRY=1 ...                      Jev를 부르지 않고 예문의 열쇠와 시작 상태가 올바른지만 본다
 *   CASES=파일.json ...            다른 예문 파일로 채점
 *   HOLDOUT=1 ...                  규칙을 고칠 때 쓰지 않은 새 문장(style-holdout.ts)으로 채점
 *
 * 예문과 기대값은 style-cases.ts. 기대한 값이 모두 맞고 그 밖의 값이 바뀌지 않아야 맞음이다.
 * 질문 문장이나 문턱(plan.ts CUT)을 바꾸기 전후로 두 번씩 돌려 견준다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_CHZZK_TEMPLATES, DEFAULT_LOOK, arrangeOf, buildTemplates, detectLook, withArrange, type Piece, type TemplateLook } from '../../src/render/chzzk-templates';
import { DEFAULT_STYLE, PART_SPEC, PRESETS, presetTemplates, templatesToStore, withStyle, type Part } from '../../src/render/chzzk-style';
import { applyPlan, detailsOf, readTargets, type StyleAnswers, type StyleState } from '../../src/render/jev/plan';
import { clausesOf, detailQuestions, firstQuestions, type StyleTarget } from '../../src/render/jev/questions';
import { STYLE_CASES as TUNING, type StyleCase, type Want } from './style-cases';
import { STYLE_HOLDOUT } from './style-holdout';

const STYLE_CASES: StyleCase[] = process.env.CASES ? JSON.parse(readFileSync(process.env.CASES, 'utf8')) : process.env.HOLDOUT ? STYLE_HOLDOUT : TUNING;

const KEY = process.env.TYPESAFE_API_KEY;
const DRY = !!process.env.DRY;
if (!KEY && !DRY) { console.error('TYPESAFE_API_KEY가 필요하다. 예문만 보려면 DRY=1'); process.exit(1); }
const usage = { calls: 0, tokens: 0, model: '' };

async function jev(request: string, questions: object): Promise<StyleAnswers> {
    for (let attempt = 0; ; attempt++) {
        const r = await fetch('https://api.typesafe.ai/v1/systemone', {
            method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: 'jev-latest', state: { request }, questions }),
        });
        if ((r.status === 429 || r.status >= 500) && attempt < 4) { await new Promise(res => setTimeout(res, 1000 * 2 ** attempt)); continue; }
        if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
        const j = await r.json();
        usage.calls++; usage.tokens += j.usage?.input_tokens ?? 0; usage.model = j.model;
        return j.answers;
    }
}

/** 상태를 '부분.값' 한 겹으로 편다 */
function flat(s: StyleState): Want {
    const look = detectLook({ ...DEFAULT_CHZZK_TEMPLATES, ...s.templates });
    const { seq, colon } = arrangeOf(look ?? {});
    return { ...Object.fromEntries(Object.entries(s.style).flatMap(([p, v]) => Object.entries(v).map(([k, x]) => [`${p}.${k}`, x]))),
        time: s.chatTime, layout: look?.layout ?? 'html', seq: seq.join(), colon };
}
function stateOf(from: Want = {}): StyleState {
    const parts: Record<string, Record<string, string | number | boolean>> = {};
    let look: TemplateLook = DEFAULT_LOOK;
    for (const [k, v] of Object.entries(from)) {
        const [p, f] = k.split('.');
        if (f) (parts[p] ??= {})[f] = v;
        else if (k === 'layout') look = { ...look, layout: v as TemplateLook['layout'] };
        else if (k === 'seq') look = withArrange(look, { ...arrangeOf(look), seq: String(v).split(',') as Piece[] });
        else if (k === 'colon') look = withArrange(look, { ...arrangeOf(look), colon: !!v });
    }
    return { style: withStyle(DEFAULT_STYLE, parts), templates: templatesToStore(buildTemplates(look)), custom: 'on', chatTime: from.time === 'off' ? 'off' : 'on' };
}
const okValue = (want: Want[string], got: Want[string], was: Want[string]) =>
    want === '!=' ? got !== was : typeof want === 'string' && /^[<>]/.test(want) ? (want[0] === '>' ? Number(got) > Number(want.slice(1)) : Number(got) < Number(want.slice(1))) : got === want;

function judge(c: StyleCase, before: StyleState, r: ReturnType<typeof applyPlan>): string[] {
    if (c.why) return r.ok ? [`바꾸지 않아야 하는데 바꿈: ${diff(flat(before), flat(r.state))}`] : r.why === c.why ? [] : [`까닭 ${r.why}, 기대 ${c.why}`];
    if (!r.ok) return [`바꾸지 못함(${r.why})`];
    const was = flat(before), got = flat(r.state);
    const { preset, ...want } = c.want!;
    const p = PRESETS.find(x => x.id === preset);
    const all: Want = p ? flat({ ...before, style: withStyle(DEFAULT_STYLE, p.style), templates: presetTemplates(p) }) : want;
    return [
        ...Object.entries(all).filter(([k, v]) => !okValue(v, got[k], was[k])).map(([k, v]) => `${k} ${got[k]} (기대 ${v})`),
        ...Object.keys(got).filter(k => got[k] !== was[k] && !(k in all) && !c.also?.includes(k)).map(k => `엉뚱한 변경 ${k} ${was[k]} → ${got[k]}`),
    ];
}
const diff = (a: Want, b: Want) => Object.keys(b).filter(k => a[k] !== b[k]).map(k => `${k}=${b[k]}`).join(', ');

const keys = new Set([...Object.entries(PART_SPEC).flatMap(([p, f]) => Object.keys(f).map(k => `${p as Part}.${k}`)), 'time', 'layout', 'seq', 'colon', 'preset']);
for (const c of STYLE_CASES) for (const k of [...Object.keys(c.want ?? {}), ...Object.keys(c.from ?? {}), ...c.also ?? []]) if (!keys.has(k)) throw new Error(`${c.text}: 없는 값 ${k}`);
for (const c of STYLE_CASES) for (const [k, v] of Object.entries(c.from ?? {})) if (flat(stateOf(c.from))[k] !== v) throw new Error(`${c.text}: 시작 상태 ${k}`);
if (DRY) { console.log(`예문 ${STYLE_CASES.length}개, 열쇠와 시작 상태 이상 없음`); process.exit(0); }

const only = process.env.ONLY && new RegExp(process.env.ONLY);
const cases = STYLE_CASES.filter(c => !only || only.test(c.text));
const results: { c: StyleCase; wrong: string[]; first: StyleAnswers; second: StyleAnswers }[] = [];
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
    for (let i = next++; i < cases.length; i = next++) {
        const c = cases[i];
        const before = stateOf(c.from), clauses = clausesOf(c.text);
        const first = await jev(c.text, firstQuestions(c.text, clauses));
        const plan = readTargets(clauses, first, c.recent as StyleTarget[]);
        const details = detailsOf(plan);
        const second = details.length ? await jev(c.text, detailQuestions(c.text, clauses, details)) : {};
        results[i] = { c, wrong: judge(c, before, applyPlan(plan, second, before)), first, second };
        if (process.env.TRACE) {
            const hits = Object.entries(first).filter(([, a]) => (a?.noul ?? 0) >= 0.3 || a?.choice).map(([k, a]) => `${k}=${a!.noul ?? a!.choice}`);
            console.log(`${c.text}\n  1차 ${hits.join(' ')}\n  2차 ${Object.entries(second).map(([k, a]) => `${k}=${a!.choice ?? a!.score}`).join(' ')}`);
        }
    }
}));
for (const axis of new Set(cases.map(c => c.axis))) {
    const rs = results.filter(r => r.c.axis === axis);
    console.log(`${axis}: ${rs.filter(r => !r.wrong.length).length}/${rs.length}`);
}
console.log(`합계: ${results.filter(r => !r.wrong.length).length}/${results.length}`);
for (const r of results.filter(r => r.wrong.length)) console.log(`✗ [${r.c.axis}] ${r.c.text}\n   ${r.wrong.join('\n   ')}`);
console.log(`호출 ${usage.calls}번, 입력 토큰 ${usage.tokens} (예문당 ${Math.round(usage.tokens / cases.length)}), 모델 ${usage.model}`);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(results, null, 1));
