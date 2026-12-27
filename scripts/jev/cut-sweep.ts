/**
 * plan.ts의 기준값(CUT)을 하나씩 바꿔 가며 filter-eval.ts 기록을 재생한다. 기록에 있는 답은 Jev를 다시 부르지 않는다.
 *
 *   npx tsx scripts/jev/cut-sweep.ts run-a.json [run-b.json ...]
 *   TYPESAFE_API_KEY=... 를 주면 기록에 없는 질문(기준값이 바뀌어 새로 묻게 된 것)만 Jev에 묻고 <기록>.extra.json에 모아 다음에 쓴다.
 *   키가 없으면 그런 예문은 '모름'으로 센다.
 *
 *   DIFF=1 이면 지금 값과 달라진 예문도 찍는다(+ 맞게 됨, - 틀리게 됨, ! 엉뚱한 필터).
 *
 * 기록마다 맞음/엉뚱한 필터/만들지 않음(틀림). 기록이 여럿이면 모두에서 나은 값만 낫다고 본다(같은 조건에서도 몇 건은 흔들린다).
 * 뒤의 표는 Choice 답마다 1위와 2위 확률 차이(margin)가 맞은 것과 틀린 것을 가르는지다.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { CUT, type JevAnswer, type PlanInput } from '../../src/filter/jev/plan';
import { NO, type QuestionSpec } from '../../src/filter/jev/questions';
import { CASES, jev, pool, run, usage, type AskJev, type Result, type Step } from './eval-core';

const GRID: Record<keyof typeof CUT, number[]> = {
    yes: [0.3, 0.4, 0.5, 0.6, 0.7],
    sure: [0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9],
    lacks: [0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8],
    lacksExclude: [0.55, 0.65, 0.75, 0.85, 0.95],
    runnerUp: [0.15, 0.25, 0.35, 0.5, 1.1],
    split: [0.2, 0.3, 0.4, 0.5, 0.6, 0.7],
    kindAlso: [0.35, 0.5, 0.65, 0.75, 0.85, 0.95],
    kindWith: [0, 0.5, 0.65, 0.7, 0.75, 0.85, 0.95],
    roleBadge: [0.3, 0.4, 0.5, 0.6, 0.7],
    actionGap: [0, 0.1, 0.2, 0.3, 0.5, 0.7],
    termGap: [0, 0.1, 0.2, 0.3, 0.5],
    also: [0.3, 0.4, 0.5, 0.6, 0.7],
    target: [0.5],
    removeAll: [0.3, 0.4, 0.5, 0.6, 0.7],
    findState: [0.5, 0.6, 0.7],
};

const files = process.argv.slice(2);
if (!files.length) throw new Error('기록 파일을 주세요');
const live = !!process.env.TYPESAFE_API_KEY;

class Missing extends Error {}
const keyOf = (platform: string, request: string, spec: QuestionSpec) => JSON.stringify([platform, request, Object.entries(spec).sort()]);

function load(file: string) {
    const results = JSON.parse(readFileSync(file, 'utf8')) as Result[];
    const extraFile = file.replace(/\.json$/, '.extra.json');
    const extra: Record<string, JevAnswer> = existsSync(extraFile) ? JSON.parse(readFileSync(extraFile, 'utf8')) : {};
    const answers = new Map<string, JevAnswer>(Object.entries(extra));
    for (const r of results) for (const s of r.steps) for (const [k, spec] of Object.entries(s.questions)) {
        const id = keyOf(r.platform, s.request, spec);
        // 같은 질문을 여러 번 물었으면 처음 답 하나로
        if (s.answers[k] && !answers.has(id)) answers.set(id, s.answers[k]!);
    }
    const ask: AskJev = async (specs, request, base: PlanInput, log: Step[]) => {
        const id = (k: string) => keyOf(base.platform, request, specs[k]);
        const missing = Object.keys(specs).filter(k => !answers.has(id(k)));
        if (missing.length) {
            if (!live) throw new Missing();
            const got = await jev(Object.fromEntries(missing.map(k => [k, specs[k]])), request, base, log);
            for (const k of missing) { answers.set(id(k), got[k]!); extra[id(k)] = got[k]!; }
        }
        return Object.fromEntries(Object.keys(specs).map(k => [k, answers.get(id(k))]));
    };
    return { file, results, ask, save: () => Object.keys(extra).length && writeFileSync(extraFile, JSON.stringify(extra, null, 1)) };
}
const runs = files.map(load);

interface Score { ok: number; wrong: number; none: number; unknown: number; bad: Map<string, boolean> }
async function score(r: (typeof runs)[number]): Promise<Score> {
    const s: Score = { ok: 0, wrong: 0, none: 0, unknown: 0, bad: new Map() };
    const texts = new Set(r.results.map(x => x.text));
    await pool(CASES.filter(c => texts.has(c.text)), 4, async c => {
        try {
            const x = await run(c, r.ask);
            s[x.ok ? 'ok' : x.got.length ? 'wrong' : 'none']++;
            if (!x.ok) s.bad.set(c.text, x.got.length > 0);
        } catch (e) {
            if (!(e instanceof Missing)) throw e;
            s.unknown++;
        }
    });
    return s;
}

const show = (s: Score) => `${s.ok}/${s.wrong}/${s.none}${s.unknown ? ` 모름 ${s.unknown}` : ''}`;
const base: Score[] = [];
for (const r of runs) base.push(await score(r));
console.log(`지금 값 (맞음/엉뚱한 필터/안 만듦): ${base.map(show).join('   ')}`);

for (const name of Object.keys(GRID) as (keyof typeof CUT)[]) {
    const now = CUT[name];
    console.log(`\n${name} (지금 ${now})`);
    for (const v of GRID[name]) {
        CUT[name] = v;
        const scores: Score[] = [];
        for (const r of runs) scores.push(await score(r));
        const diff = runs.map((_, i) => {
            const fixed = [...base[i].bad.keys()].filter(t => !scores[i].bad.has(t));
            const broke = [...scores[i].bad].filter(([t]) => !base[i].bad.has(t)).map(([t, made]) => (made ? '!' : '') + t);
            return [...fixed.map(t => `+${t}`), ...broke.map(t => `-${t}`)].join(' | ');
        });
        console.log(`  ${v === now ? '*' : ' '}${String(v).padEnd(5)} ${scores.map(show).join('   ')}`);
        if (process.env.DIFF) diff.forEach((d, i) => d && console.log(`          ${i + 1}: ${d}`));
    }
    CUT[name] = now;
}
runs.forEach(r => r.save());
if (usage.calls) console.log(`\n새로 물은 호출 ${usage.calls}번, 입력 토큰 ${usage.tokens}`);

/** 고른 값이 기대 필터에 있는지로 맞고 틀림을 나눈다. 닉네임과 글자는 조건이 뚜렷해 실제로 쓴 것만 */
console.log('\nmargin: 고른 보기마다 [맞은 것 평균 / 틀린 것 평균], 틀린 것 목록');
for (const [k, cat, need] of [['badge', 'badge'], ['kind', 'kind'], ['keyword', 'keyword', 'hasKeyword'], ['name', 'name', 'hasName']] as const) {
    const rows = runs.flatMap((r, i) => r.results.flatMap(x => x.steps.flatMap(s => {
        const spec = s.questions[k];
        const a = s.answers[k];
        if (!spec || !a?.choice || a.choice === NO || (spec.t === 'badge' && spec.except)) return [];
        if (need && (s.answers[need]?.noul ?? 0) < CUT.sure) return [];
        const p = Object.values(a.probabilities ?? {}).sort((m, n) => n - m);
        const right = [x.expected, ...(x.alt ?? [])].some(fs => fs.some(f => f.atoms.some(t => t[0] === cat && t[1] === a.choice)));
        return [{ run: i + 1, text: s.request, choice: a.choice, right, margin: (p[0] ?? 0) - (p[1] ?? 0) }];
    })));
    const mean = (xs: number[]) => xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : '-';
    const ok = rows.filter(x => x.right), ng = rows.filter(x => !x.right);
    const low = ok.map(x => x.margin).sort((a, b) => a - b).slice(0, 6).map(x => x.toFixed(2)).join(' ');
    console.log(`${k}: 맞음 ${ok.length}개 ${mean(ok.map(x => x.margin))} (낮은 쪽 ${low}) / 틀림 ${ng.length}개 ${mean(ng.map(x => x.margin))}`);
    for (const x of ng.sort((a, b) => a.margin - b.margin)) console.log(`   ${x.margin.toFixed(2)} [${x.run}] ${x.text} → ${x.choice}`);
}
