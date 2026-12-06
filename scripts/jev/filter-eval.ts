/**
 * '문장으로 만들기'(src/filter/jev/plan.ts) 정확도 시험. 진짜 Jev를 부른다.
 *
 *   TYPESAFE_API_KEY=... npx tsx scripts/jev/filter-eval.ts [out.json]
 *   TRACE=1 ONLY='스트리머가 친|3위' ...   예문 몇 개만, Jev 답까지 찍기
 *   SET=odd ...                            묶음 하나만(tuned, holdout, more, odd, fresh)
 *
 * 예문: 2026-10-31 시험(cases.ts)의 필터 예문 + 채팅 종류와 필터 여럿 예문(아래 MORE) + 엉뚱한 입력(odd-cases.ts) + 다듬지 않은 새 예문(fresh-cases.ts).
 * 결과 필터 전체가 기대와 같아야 맞음(순서는 보지 않는다). out.json에는 예문마다 Jev에 물은 질문과 답도 남긴다.
 * 키워드와 닉네임은 따옴표 안 값만 쓰므로, 따옴표 없이 쓴 값이 든 기대 필터는 "만들지 않음"이 정답이다(안내만 한다).
 * 틀린 것 중 필터를 만든 것(엉뚱한 필터)과 만들지 않은 것을 나눠 센다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { contextOf, planRequest, type JevAnswers, type PlanInput } from '../../src/filter/jev/plan';
import { buildQuestions, quoted, type QuestionSpec } from '../../src/filter/jev/questions';
import type { BadgeInterface } from '../../src/interfaces/chat';
import { FILTER_CASES, HOLDOUT_FILTER } from './cases';
import { FRESH_CASES } from './fresh-cases';
import { ODD_CASES } from './odd-cases';

const KEY = process.env.TYPESAFE_API_KEY;
if (!KEY) throw new Error('TYPESAFE_API_KEY 없음');

type Pol = 'has' | 'lacks';
type Atom = [string, string, Pol];
type Filter = { action: 'collect' | 'exclude'; atoms: Atom[]; tab?: string };
interface Case {
    text: string; filters: Filter[]; alt?: Filter[][]; set: string;
    group?: string; why?: string; subset?: boolean; platform?: 'chzzk' | 'twitch'; tabs?: string[];
    /** 기존 필터를 고치거나 지우려는 요청으로 알아봐야 한다 */
    edit?: boolean;
    /** 이 안내가 떠야 한다 */
    hint?: string;
}
/** Jev에 한 번 물은 것: 문장(쪼갠 조각일 수 있다), 질문 종류, 답 */
interface Step { request: string; questions: Record<string, QuestionSpec>; answers: JevAnswers; tokens: number }

const MGR = '채널 관리자';
const MORE: Omit<Case, 'set'>[] = [
    { text: '후원 채팅만 모아줘', filters: [{ action: 'collect', atoms: [['kind', 'donation', 'has']] }] },
    { text: '이모티콘만 있는 채팅은 안 보이게', filters: [{ action: 'exclude', atoms: [['kind', 'emote_only', 'has']] }] },
    { text: '매니저 채팅은 모으고, \'ㅋㅋ\' 들어간 채팅은 빼줘', filters: [
        { action: 'collect', atoms: [['badge', MGR, 'has']] }, { action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] }] },
    { text: '스트리머 채팅 모아줘. 그리고 후원 채팅도 모아줘', filters: [
        { action: 'collect', atoms: [['badge', '스트리머', 'has']] }, { action: 'collect', atoms: [['kind', 'donation', 'has']] }] },
    { text: "'광고' 들어간 채팅 빼고 nightbot 채팅도 빼", filters: [
        { action: 'exclude', atoms: [['keyword', '광고', 'has']] }, { action: 'exclude', atoms: [['name', 'nightbot', 'has']] }] },
    { text: '구독 알림 채팅 모으고 영광의 1등 배지 단 사람 채팅도 모아', filters: [
        { action: 'collect', atoms: [['kind', 'subscription', 'has']] }, { action: 'collect', atoms: [['badge', '영광의 1등', 'has']] }] },
    { text: '후원 1등이면서 매니저인 사람 채팅 모으고, 스트리머 채팅은 빼', filters: [
        { action: 'collect', atoms: [['badge', '영광의 1등', 'has'], ['badge', MGR, 'has']] }, { action: 'exclude', atoms: [['badge', '스트리머', 'has']] }] },
    { text: "'ㅋㅋ' 들어간 채팅 빼고 'ㅎㅎ' 들어간 채팅도 빼", filters: [
        { action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] }, { action: 'exclude', atoms: [['keyword', 'ㅎㅎ', 'has']] }] },
    { text: '스트리머와 매니저 채팅 모아줘', filters: [
        { action: 'collect', atoms: [['badge', '스트리머', 'has']] }, { action: 'collect', atoms: [['badge', MGR, 'has']] }] },
    {
        text: '매니저 채팅 수집, 이모티콘만 있는 채팅은 제외',
        filters: [{ action: 'collect', atoms: [['badge', MGR, 'has']] }, { action: 'exclude', atoms: [['kind', 'emote_only', 'has']] }],
        alt: [[{ action: 'collect', atoms: [['badge', MGR, 'has'], ['kind', 'emote_only', 'lacks']] }]],
    },
    { text: '매니저가 쓴 공지 라는 글자 있는 채팅 모으고, 후원 채팅도 모으고, 이모티콘만 있는 채팅은 빼', filters: [
        { action: 'collect', atoms: [['badge', MGR, 'has'], ['keyword', '공지', 'has']] },
        { action: 'collect', atoms: [['kind', 'donation', 'has']] },
        { action: 'exclude', atoms: [['kind', 'emote_only', 'has']] }] },
];

const old = (set: string) => (c: (typeof FILTER_CASES)[number]): Case => ({
    text: c.text, set,
    filters: c.action ? [{ action: c.action, atoms: c.atoms }] : [],
    alt: c.alt?.map(a => a.action ? [{ action: a.action, atoms: a.atoms }] : []),
});
const ALL: Case[] = [
    ...FILTER_CASES.map(old('tuned')), ...HOLDOUT_FILTER.map(old('holdout')),
    ...MORE.map(c => ({ ...c, set: 'more' })), ...ODD_CASES.map(c => ({ ...c, set: 'odd' })), ...FRESH_CASES.map(c => ({ ...c, set: 'fresh' })),
];
const CASES = ALL.filter(c => (!process.env.SET || c.set === process.env.SET)
    && (!process.env.ONLY || process.env.ONLY.split('|').some(o => c.text.includes(o))));

const data = JSON.parse(readFileSync('data/chzzk-badges.json', 'utf8')) as { groups: { title: string; badges: { name: string; imageUrl: string; condition?: string }[] }[] };
const badges: BadgeInterface[] = data.groups.flatMap(g => g.badges.map(b => ({
    id: b.imageUrl, channel: g.title, badgeName: b.name, note: b.condition ?? '', filterType: 'include', badgeSetId: '',
    badgeImage: { badge_img_url_1x: b.imageUrl, badge_img_url_2x: b.imageUrl, badge_img_url_4x: b.imageUrl },
})));

let tokens = 0;
let calls = 0;
async function jev(specs: Record<string, QuestionSpec>, request: string, base: PlanInput, log: Step[]): Promise<JevAnswers> {
    const ctx = { ...contextOf(base), request };
    for (let attempt = 0; ; attempt++) {
        const r = await fetch('https://api.typesafe.ai/v1/systemone', {
            method: 'POST',
            headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: 'jev-latest', state: { request }, questions: buildQuestions(specs, ctx) }),
        });
        if ((r.status === 429 || r.status >= 500) && attempt < 4) { await new Promise(res => setTimeout(res, 1000 * 2 ** attempt)); continue; }
        if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
        const j = await r.json();
        tokens += j.usage?.input_tokens ?? 0;
        calls++;
        log.push({ request, questions: specs, answers: j.answers, tokens: j.usage?.input_tokens ?? 0 });
        if (process.env.TRACE) console.log(request, '\n ', Object.entries(j.answers).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' '));
        return j.answers;
    }
}

/** 따옴표 없이 쓴 키워드나 닉네임이 든 필터는 만들지 않는 게 정답 */
const quotable = (text: string) => (fs: Filter[]) => fs.filter(f => f.atoms.every(([cat, value]) => (cat !== 'keyword' && cat !== 'name') || quoted(text).includes(value)));

const key = (f: Filter) => JSON.stringify([f.action, f.tab ?? '', f.atoms.map(a => a.join('|')).sort()]);
const norm = (fs: Filter[]) => JSON.stringify(fs.map(key).sort());

async function run(c: Case) {
    const twitch = c.platform === 'twitch';
    const input: PlanInput = {
        request: c.text, platform: c.platform ?? 'chzzk', badges: twitch ? [] : badges,
        kinds: twitch ? ['bits', 'subscription', 'emote_only'] : ['donation', 'subscription', 'emote_only'],
        tabs: [{ id: 'default', name: '' }, ...(c.tabs ?? []).map(name => ({ id: name, name }))], defaultTabName: '기본',
    };
    const log: Step[] = [];
    const t0 = Date.now();
    const { drafts, hints } = await planRequest(input, (specs, request) => jev(specs, request, input, log));
    const edit = hints.includes('edit');
    const got: Filter[] = drafts.map(d => ({
        action: d.type === 'exclude' ? 'exclude' : 'collect',
        atoms: d.rows.map(r => [r.category, r.category === 'badge' ? (r.badgeName ?? '').replace(/^[^:]*: /, '') : r.value, r.type === 'exclude' ? 'lacks' : 'has'] as Atom),
        ...(d.tabId && d.tabId !== 'default' ? { tab: d.tabId } : {}),
    }));
    const fix = quotable(c.text);
    const filters = fix(c.filters);
    const expected = [filters, ...(c.alt ?? []).map(fix)];
    const ok = edit === !!c.edit && (!c.hint || hints.includes(c.hint as never)) && (expected.some(e => norm(e) === norm(got))
        || (!!c.subset && got.length > 0 && got.every(g => filters.some(f => key(f) === key(g)))));
    return { set: c.set, group: c.group, why: c.why, platform: input.platform, tabs: c.tabs, text: c.text, ok, expected: filters, alt: c.alt, subset: c.subset, got, edit, expectEdit: !!c.edit, hints, tokens: log.reduce((n, x) => n + x.tokens, 0), ms: Date.now() - t0, steps: log };
}

async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
    return out;
}

const results = await pool(CASES, 4, run);
for (const set of ['tuned', 'holdout', 'more', 'odd', 'fresh']) {
    const rs = results.filter(r => r.set === set);
    if (rs.length) console.log(`${set}: ${rs.filter(r => r.ok).length}/${rs.length}, 엉뚱한 필터 ${rs.filter(r => !r.ok && r.got.length).length}`);
}
for (const r of results.filter(r => !r.ok)) console.log(`✗ [${r.set}] ${r.text}\n   기대 ${JSON.stringify(r.expected)}${r.expectEdit ? ' (수정 요청)' : ''}\n   결과 ${JSON.stringify(r.got)} 안내 ${r.hints.join(',') || '-'}`);
console.log(`호출 ${calls}번, 입력 토큰 ${tokens} (예문당 평균 ${Math.round(tokens / CASES.length)}, 약 $${(tokens * 42 / 1e9).toFixed(4)})`);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(results, null, 1));
