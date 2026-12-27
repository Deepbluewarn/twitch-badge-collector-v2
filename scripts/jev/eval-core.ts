/** filter-eval.ts와 cut-sweep.ts가 같이 쓰는 예문, 채점, Jev 호출. 쓰는 법은 filter-eval.ts 머리말 */
import { readFileSync } from 'node:fs';
import { contextOf, planRequest, type JevAnswers, type PlanInput } from '../../src/filter/jev/plan';
import { buildQuestions, type QuestionSpec } from '../../src/filter/jev/questions';
import type { BadgeInterface } from '../../src/interfaces/chat';
import { FILTER_CASES, HOLDOUT_FILTER } from './cases';
import { FRESH_CASES } from './fresh-cases';
import { ODD_CASES } from './odd-cases';
import { SUBSCRIBER_CASES } from './subscriber-cases';

const KEY = process.env.TYPESAFE_API_KEY;

type Pol = 'has' | 'lacks';
type Atom = [string, string, Pol];
export type Filter = { action: 'collect' | 'exclude'; atoms: Atom[]; tab?: string };
export interface Case {
    text: string; filters: Filter[]; alt?: Filter[][]; set: string;
    group?: string; why?: string; subset?: boolean; platform?: 'chzzk' | 'twitch'; tabs?: string[];
    /** 기존 필터를 고치거나 지우려는 요청으로 알아봐야 한다 */
    edit?: boolean;
    /** 이 안내가 떠야 한다 */
    hint?: string;
    /** 이 이름을 적용 채널로 돌려줘야 한다 */
    channel?: string;
}
/** Jev에 한 번 물은 것: 문장(쪼갠 조각일 수 있다), 질문 종류, 답 */
export interface Step { request: string; questions: Record<string, QuestionSpec>; answers: JevAnswers; tokens: number; model?: string }

const MGR = '채널 관리자';
const MORE: Omit<Case, 'set'>[] = [
    { text: '지누, 나나양, 탬탬버린 세 명의 채팅을 모아줘.', filters: [
        { action: 'collect', atoms: [['name', '지누', 'has']] }, { action: 'collect', atoms: [['name', '나나양', 'has']] },
        { action: 'collect', atoms: [['name', '탬탬버린', 'has']] }] },
    { text: '후원 텝에 지누, 나나양 모으고 똘복이는 빼', tabs: ['후원'], filters: [
        { action: 'collect', atoms: [['name', '지누', 'has']], tab: '후원' }, { action: 'collect', atoms: [['name', '나나양', 'has']], tab: '후원' },
        { action: 'exclude', atoms: [['name', '똘복이', 'has']], tab: '후원' }] },
    { text: '지누 채팅은 말고, 나나양 채팅만.', filters: [{ action: 'collect', atoms: [['name', '나나양', 'has'], ['name', '지누', 'lacks']] }],
        alt: [[{ action: 'collect', atoms: [['name', '나나양', 'has']] }]] },
    { text: '지누 나나양 탬탬버린 채팅 모아줘', filters: [
        { action: 'collect', atoms: [['name', '지누', 'has']] }, { action: 'collect', atoms: [['name', '나나양', 'has']] },
        { action: 'collect', atoms: [['name', '탬탬버린', 'has']] }] },
    { text: 'ㅋㅋ ㅎㅎ 들어간 채팅 빼', filters: [
        { action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] }, { action: 'exclude', atoms: [['keyword', 'ㅎㅎ', 'has']] }] },
    { text: '지누랑 나나양 채팅 모아', filters: [
        { action: 'collect', atoms: [['name', '지누', 'has']] }, { action: 'collect', atoms: [['name', '나나양', 'has']] }] },
    { text: 'ㅋㅋ, ㅎㅎ 들어간 채팅 빼', filters: [
        { action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] }, { action: 'exclude', atoms: [['keyword', 'ㅎㅎ', 'has']] }] },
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
    ...SUBSCRIBER_CASES.map(c => ({ ...c, set: 'subscriber' })),
];
export const CASES = ALL.filter(c => (!process.env.SET || c.set === process.env.SET)
    && (!process.env.ONLY || process.env.ONLY.split('|').some(o => c.text.includes(o))));

const data = JSON.parse(readFileSync('data/chzzk-badges.json', 'utf8')) as { groups: { title: string; badges: { name: string; imageUrl: string; condition?: string }[] }[] };
export const badges: BadgeInterface[] = data.groups.flatMap(g => g.badges.map(b => ({
    id: b.imageUrl, channel: g.title, badgeName: b.name, note: b.condition ?? '', filterType: 'include', badgeSetId: '',
    badgeImage: { badge_img_url_1x: b.imageUrl, badge_img_url_2x: b.imageUrl, badge_img_url_4x: b.imageUrl },
})));

export const usage = { tokens: 0, calls: 0 };
// RELAY=http://localhost:8799/api/filter-jev 이면 Jev 대신 중계 서버로 보낸다(스토어 확장 출처). 사이트 배포 전 시험용
const RELAY = process.env.RELAY;
const relayClient = new WeakMap<Step[], { client: string; step: number }>();
export async function jev(specs: Record<string, QuestionSpec>, request: string, base: PlanInput, log: Step[]): Promise<JevAnswers> {
    if (!KEY && !RELAY) throw new Error('TYPESAFE_API_KEY 없음');
    const ctx = { ...contextOf(base), request };
    if (!relayClient.has(log)) relayClient.set(log, { client: crypto.randomUUID(), step: 0 });
    const rc = relayClient.get(log)!;
    rc.step++;
    for (let attempt = 0; ; attempt++) {
        const r = RELAY
            ? await fetch(RELAY, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', origin: 'chrome-extension://gbcdobpipglclbhabpkacoecddmopojp' },
                body: JSON.stringify({ client: rc.client, step: rc.step, platform: base.platform, request, tabs: ctx.tabs, ...(process.env.OLD_CLIENT ? {} : { kinds: ctx.kinds }), questions: specs }),
            })
            : await fetch('https://api.typesafe.ai/v1/systemone', {
                method: 'POST',
                headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: 'jev-latest', state: { request }, questions: buildQuestions(specs, ctx) }),
            });
        if ((r.status === 429 || r.status >= 500) && attempt < 4) { await new Promise(res => setTimeout(res, 1000 * 2 ** attempt)); continue; }
        if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
        const j = await r.json();
        usage.tokens += j.usage?.input_tokens ?? 0;
        usage.calls++;
        log.push({ request, questions: specs, answers: j.answers, tokens: j.usage?.input_tokens ?? 0, model: j.model });
        if (process.env.TRACE) console.log(request, '\n ', Object.entries(j.answers).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' '));
        return j.answers;
    }
}

const key = (f: Filter) => JSON.stringify([f.action, f.tab ?? '', f.atoms.map(a => a.join('|')).sort()]);
const norm = (fs: Filter[]) => JSON.stringify(fs.map(key).sort());

export type AskJev = typeof jev;
export async function run(c: Case, askJev: AskJev = jev) {
    const twitch = c.platform === 'twitch';
    const input: PlanInput = {
        request: c.text, platform: c.platform ?? 'chzzk', badges: twitch ? [] : badges,
        kinds: twitch ? ['bits', 'subscriber', 'subscription', 'emote_only'] : ['donation', 'subscriber', 'subscription', 'emote_only'],
        tabs: [{ id: 'default', name: '' }, ...(c.tabs ?? []).map(name => ({ id: name, name }))], defaultTabName: '기본',
    };
    const log: Step[] = [];
    const t0 = Date.now();
    const { drafts, hints, channel } = await planRequest(input, (specs, request) => askJev(specs, request, input, log));
    const edit = hints.includes('edit');
    const got: Filter[] = drafts.map(d => ({
        action: d.type === 'exclude' ? 'exclude' : 'collect',
        atoms: d.rows.map(r => [r.category, r.category === 'badge' ? (r.badgeName ?? '').replace(/^[^:]*: /, '') : r.value + (r.min ? `>=${r.min}` : ''), r.type === 'exclude' ? 'lacks' : 'has'] as Atom),
        ...(d.tabId && d.tabId !== 'default' ? { tab: d.tabId } : {}),
    }));
    const filters = c.filters;
    const expected = [filters, ...(c.alt ?? [])];
    const ok = edit === !!c.edit && (!c.hint || hints.includes(c.hint as never)) && channel === c.channel && (expected.some(e => norm(e) === norm(got))
        || (!!c.subset && got.length > 0 && got.every(g => filters.some(f => key(f) === key(g)))));
    return { set: c.set, group: c.group, why: c.why, platform: input.platform, tabs: c.tabs, text: c.text, ok, expected: filters, alt: c.alt, subset: c.subset, got, edit, expectEdit: !!c.edit, hints, channel, expectChannel: c.channel, tokens: log.reduce((n, x) => n + x.tokens, 0), ms: Date.now() - t0, steps: log };
}
export type Result = Awaited<ReturnType<typeof run>>;

export async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let i = 0;
    await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
    return out;
}

export const SETS = ['tuned', 'holdout', 'more', 'odd', 'fresh', 'subscriber'];
