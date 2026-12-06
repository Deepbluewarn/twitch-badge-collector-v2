/**
 * '문장으로 만들기'의 질문 순서와 답 읽기(#53 영역 5). 질문 사전은 questions.ts.
 * 2026-10-31 시험(docs/reports/2026-10-31-jev-settings.md) 방식에서 배지 목록을 배지 조건이 있을 때만 보내게 바꿨다.
 *
 *  0차: 문장에 자를 수 있는 자리(쉼표, "~고" 등)가 있으면 자리마다 앞뒤가 다른 필터인지 묻고, 조각마다 아래를 따로 돌린다.
 *       따옴표 값이 키워드인지 닉네임인지도 이때 문장 전체로 묻는다
 *  1차: 동작, 배지, 키워드, 닉네임이 있는지, 채팅 종류, 따옴표 안 값마다 키워드인지 닉네임인지(0차에서 묻지 않았으면)
 * 탭은 Jev에 묻지 않고 "후원 탭에"처럼 글자로 찾아 문장에서 지운다(탭 이름이 배지, 종류 이름과 겹치곤 한다)
 *  2차: 배지(있을 때만 85개 목록), 키워드, 닉네임, 채팅 종류가 맞는 쪽인지(일치, 불일치)
 *  3차: 첫 배지가 맞는 쪽인지, 둘째 배지와 둘이 "하나라도"인지 "모두"인지(두 가지 이상 말했을 때만)
 *  4차: 둘째 배지가 맞는 쪽인지
 * 메모는 비워 둔다(사용자가 남기는 칸이고, 조건은 목록에 보인다).
 *
 * 모호하면 추측하지 않고 그 조각은 만들지 않은 채 이유(Hint)를 남긴다. 확장은 이유마다 쓰는 법을 안내한다.
 * 키워드와 닉네임은 따옴표 안 값만 쓴다. 따옴표 없이 말했으면 'quote'.
 */
import { nanoid } from 'nanoid';
import type { BadgeInterface } from '@/interfaces/chat';
import type { AtomicFilterElement, CompositeFilterElement } from '@/interfaces/filter';
import { badgeToFilter } from '@/components/filter/utils/badge-utils';
import type { FilterDraft } from '../ai-json';
import type { CollectTab } from '../tabs';
import { NO, cutPoints, quoted, type JevContext, type Polarity, type QuestionSpec } from './questions';

export interface JevAnswer { noul?: number; choice?: string; probabilities?: Record<string, number> }
export type JevAnswers = Record<string, JevAnswer | undefined>;
/** 질문 묶음 하나를 묻는다. request는 이 질문의 문장(쪼갠 조각일 수 있다). 중계 서버는 한 번의 만들기에서 처음 부른 것만 센다 */
export type Ask = (specs: Record<string, QuestionSpec>, request: string) => Promise<JevAnswers>;

export interface PlanInput {
    request: string;
    platform: CompositeFilterElement['platform'];
    badges: BadgeInterface[];
    kinds: string[];
    tabs: CollectTab[];
    defaultTabName: string;
}

/**
 * 없는 쪽은 드물어서 뚜렷할 때만. 빼는 필터에서 없는 쪽은 이중 부정("~아닌 채팅은 빼")이라 더 드물다.
 * 실측: 맞는 없음 0.74(스트리머는 빼고 매니저만), 틀린 없음 0.69(이모티콘만 있는 채팅은 제외)
 */
const has = (x: JevAnswer | undefined, exclude: boolean) =>
    (x?.probabilities?.lacks ?? (x?.choice === 'lacks' ? 1 : 0)) < (exclude ? 0.85 : 0.65);
/** "없다"가 이겼어도 버금가는 배지가 뚜렷하면 그것(실측: 스트리머 0.41, 0.28) */
const runnerUp = (x?: JevAnswer) => {
    const [name, p] = Object.entries(x?.probabilities ?? {}).filter(([k]) => k !== NO).sort((m, n) => n[1] - m[1])[0] ?? [];
    return name && p >= 0.25 ? name : undefined;
};
/** 조건이 있다고 뚜렷하게 답한 것. 이만큼 확신하는데 값을 못 찾았으면 만들지 않고 안내한다 */
const sure = (a?: JevAnswer) => (a?.noul ?? 0) >= 0.7;
/** 한 문장에서 만드는 필터 조각 수 */
const MAX_PARTS = 4;
const yes = (a?: JevAnswer) => (a?.noul ?? 0) >= 0.5;
const picked = (a?: JevAnswer) => a?.choice && a.choice !== NO ? a.choice : undefined;

export function contextOf(input: PlanInput): JevContext {
    return {
        request: input.request.trim(),
        badges: input.badges.map(b => ({ name: b.badgeName, group: b.channel, ...(b.note ? { condition: b.note } : {}) })),
        kinds: input.kinds,
        tabs: input.tabs.length > 1 ? input.tabs.map(t => t.name || input.defaultTabName) : [],
    };
}

const TAB_WORD = String.raw`\s?탭(?:에서|으로|에|로|의|은|는)?(?=\s|$|[,.])`;
const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "후원 탭에"처럼 말한 탭을 찾고 그 말을 문장에서 지운다. 없는 탭("게임 탭에")도 말만 지운다.
 * 긴 이름부터 본다("후원 모음" 탭이 "후원" 탭보다 먼저).
 */
export function takeTab(input: PlanInput): { request: string; tab?: CollectTab; unknown?: boolean } {
    const text = input.request.trim();
    const named = input.tabs.map(t => ({ t, name: t.name || input.defaultTabName })).sort((x, y) => y.name.length - x.name.length);
    for (const { t, name } of named) {
        const re = new RegExp(String.raw`(?<=^|\s)` + escape(name) + TAB_WORD);
        if (name && re.test(text)) return { request: text.replace(re, '').replace(/\s+/g, ' ').trim(), tab: t };
    }
    const other = new RegExp(String.raw`\S+` + TAB_WORD);
    return { request: text.replace(other, '').replace(/\s+/g, ' ').trim(), ...(other.test(text) ? { unknown: true } : {}) };
}

type Cond = { cat: Polarity; value: string; has?: boolean };

/**
 * 만들지 못했거나 덜 만든 이유. 확장이 이유마다 안내한다.
 *  edit: 기존 필터를 고치거나 지우려는 요청(문장으로 만들기는 추가만 한다)
 *  quote: 키워드나 닉네임을 따옴표 없이 말했다
 *  unsure: 따옴표 값이 키워드인지 닉네임인지 애매하다
 *  action: 모을지 뺄지 갈렸다
 *  badge: 배지를 말했는데 목록에서 못 찾았다
 *  tab: 없는 탭을 말했다(탭 없이 만든다)
 *  parts: 조각이 MAX_PARTS를 넘어 뒤는 버렸다
 *  channel: 특정 채널에서만 쓰라고 했다(적용 채널은 폼에서 고른다. 필터는 만든다)
 */
export type Hint = 'edit' | 'quote' | 'unsure' | 'action' | 'badge' | 'tab' | 'parts' | 'channel';
export interface Plan { drafts: FilterDraft[]; hints: Hint[] }

/**
 * 문장을 필터 초안으로. 필터 요청이 아니거나 조건을 못 찾으면 빈 배열.
 * 자를 자리가 있으면 Jev에게 자리마다 묻고 조각마다 따로 만든다.
 */
export async function planRequest(input: PlanInput, ask: Ask): Promise<Plan> {
    const hints = new Set<Hint>();
    const drafts = await planParts(input, ask, hints);
    return { drafts, hints: [...hints] };
}

async function planParts(input: PlanInput, ask: Ask, hints: Set<Hint>): Promise<FilterDraft[]> {
    const request = input.request.trim();
    const cuts = cutPoints(request);
    if (!cuts.length) return planFilters(input, ask, hints, {}, true);
    // 따옴표 값이 글자인지 닉네임인지는 문장 전체로 묻는다. "닉네임 'A'는 모으고 'B'는 빼"의 B 조각에는 "닉네임"이 없다
    const quotes = quoted(request);
    const a = await ask({
        ...Object.fromEntries(cuts.map((at, i) => [`s${i}`, { t: 'split', at } as QuestionSpec])),
        ...Object.fromEntries(quotes.map((value, i) => [`q${i}`, { t: 'quote', value } as QuestionSpec])),
        channel: { t: 'hasChannel' },
    }, request);
    if (sure(a.channel)) hints.add('channel');
    const known: QuoteKinds = Object.fromEntries(quotes.map((value, i) => [value, a[`q${i}`]]));
    // 실측: 나눌 자리 0.48(ㅋㅋ 빼고 ㅎㅎ도 빼), 나누면 안 되는 자리 0.15 이하
    const chosen = cuts.filter((_, i) => (a[`s${i}`]?.noul ?? 0) >= 0.4);
    if (!chosen.length) return planFilters(input, ask, hints, known);
    if (chosen.length >= MAX_PARTS) hints.add('parts');
    // 조각이 MAX_PARTS를 넘으면 뒤는 버린다. 합치면 "모으고"와 "빼"가 한 필터에 섞인다
    const bounds = [0, ...chosen, request.length].slice(0, MAX_PARTS + 1);
    const parts = bounds.slice(0, -1).map((from, i) => request.slice(from, bounds[i + 1]).trim())
        .map(part => part.replace(/^(그리고|또|근데|그런데|하지만|대신)\s+/, '').replace(/[,，.。;]+$/, '').trim()).filter(part => part.length >= 2);
    const lists = await Promise.all(parts.map(part => planFilters({ ...input, request: part }, ask, hints, known)));
    // 같은 말을 되풀이한 문장은 같은 필터가 여럿 나온다
    const seen = new Set<string>();
    return lists.flat().filter(d => {
        const key = JSON.stringify([d.type, d.tabId, d.rows.map(r => [r.category, r.type, r.value])]);
        return !seen.has(key) && !!seen.add(key);
    });
}

/** 따옴표 값마다 이미 물어 둔 답 */
type QuoteKinds = Record<string, JevAnswer | undefined>;

/**
 * 따옴표 값이 키워드인지 닉네임인지. 조건이 아니면 undefined.
 * 실측: 분명한 문장은 고른 쪽 0.83 이상, "'홍길동' 채팅 모아", "'nightbot' 빼"는 0.53에서 0.76
 */
function quoteKind(x?: JevAnswer): 'keyword' | 'name' | 'unsure' | undefined {
    const p = x?.probabilities;
    if (!p) return x?.choice === 'keyword' || x?.choice === 'name' ? x.choice : undefined;
    const [k, n] = [p.keyword ?? 0, p.name ?? 0];
    if ((p[NO] ?? 0) >= Math.max(k, n)) return undefined;
    return Math.max(k, n) < 0.8 ? 'unsure' : k >= n ? 'keyword' : 'name';
}

/** whole: 문장 전체(자르지 않은 문장)라 채널 조건도 여기서 묻는다 */
export async function planFilters(input: PlanInput, ask: Ask, hints = new Set<Hint>(), known: QuoteKinds = {}, whole = false): Promise<FilterDraft[]> {
    const { request, tab, unknown } = takeTab(input);
    if (request.length < 1) return [];
    if (unknown) hints.add('tab');
    const ctx = { ...contextOf(input), request };
    const hasBadges = ctx.badges.length > 0;
    const quotes = quoted(request);
    const a = await ask({
        action: { t: 'action' },
        hasKeyword: { t: 'hasKeyword' },
        hasName: { t: 'hasName' },
        kind: { t: 'kind' },
        ...(hasBadges ? { hasBadge: { t: 'hasBadge' }, twoBadges: { t: 'twoBadges' } } : {}),
        ...Object.fromEntries(quotes.flatMap((value, i) => value in known ? [] : [[`q${i}`, { t: 'quote', value }]])),
        ...(whole ? { channel: { t: 'hasChannel' } } : {}),
    } as Record<string, QuestionSpec>, ctx.request);
    if (sure(a.channel)) hints.add('channel');
    let action = a.action?.choice;
    if (action === 'edit') { hints.add('edit'); return []; }
    // "주간 후원 3위 배지"처럼 이름만 말하면 필터 요청이 아니라고 답하곤 한다. 조건이 뚜렷하면 필터 요청으로 본다
    if (action === 'none' && [a.hasBadge, a.hasKeyword, a.hasName].some(x => (x?.noul ?? 0) >= 0.7)) {
        const p = a.action?.probabilities ?? {};
        action = (p.exclude ?? 0) > (p.collect ?? 0) ? 'exclude' : 'collect';
    }
    if (action !== 'collect' && action !== 'exclude') return [];
    // 모으기와 빼기가 반반이면 반대로 만들 수 있다(실측: "싶어 근데 후원 알림은 빼고" 0.55 대 0.44). 안 만드는 편이 낫다
    const p = a.action?.probabilities;
    if (a.action?.choice !== 'none' && p && Math.abs((p.collect ?? 0) - (p.exclude ?? 0)) < 0.2) { hints.add('action'); return []; }

    const conds: Cond[] = [];
    const kinds = quotes.map((value, i) => quoteKind(value in known ? known[value] : a[`q${i}`]));
    // 닉네임인지 글자인지 애매하면 추측하지 않는다
    if (kinds.includes('unsure')) { hints.add('unsure'); return []; }
    quotes.forEach((value, i) => {
        const cat = kinds[i];
        if (cat === 'keyword' || cat === 'name') conds.push({ cat, value });
    });
    // 글자나 닉네임 조건을 뚜렷하게 말했는데 따옴표 값이 없다. 그것만 빼고 만들면 뜻보다 넓은 필터가 된다
    if (!conds.length && (sure(a.hasKeyword) || sure(a.hasName))) { hints.add('quote'); return []; }
    const kind = picked(a.kind);
    if (kind && ctx.kinds.includes(kind)) conds.push({ cat: 'kind', value: kind });
    // 다른 조건을 하나도 못 찾았으면 배지 조건이 없다고 답했어도 배지를 묻는다(필터 요청이면 조건이 있어야 한다)
    const wantBadge = hasBadges && (yes(a.hasBadge) || !conds.length);
    if (!conds.length && !wantBadge) return [];

    const pols = (list: Cond[]) => Object.fromEntries(list.map((c, i) => [`p${i}`, { t: 'pol', cat: c.cat, value: c.value } as QuestionSpec]));
    const b = await ask({ ...(wantBadge ? { badge: { t: 'badge' } } : {}), ...pols(conds) } as Record<string, QuestionSpec>, ctx.request);
    conds.forEach((c, i) => { c.has = has(b[`p${i}`], action === 'exclude'); });

    const badges: Cond[] = [];
    let either = false;
    const first = wantBadge ? picked(b.badge) ?? runnerUp(b.badge) : undefined;
    // 배지를 뚜렷하게 말했는데 목록에서 못 찾았다(채널 구독 배지 등). 나머지로만 만들면 뜻보다 넓다
    if (wantBadge && sure(a.hasBadge) && !(first && ctx.badges.some(x => x.name === first))) { hints.add('badge'); return []; }
    if (first && ctx.badges.some(x => x.name === first)) {
        badges.push({ cat: 'badge', value: first });
        const kindCond = conds.find(x => x.cat === 'kind');
        const c = await ask({
            p0: { t: 'pol', cat: 'badge', value: first },
            ...(yes(a.twoBadges) ? { badge: { t: 'badge', except: first }, join: { t: 'badgeJoin' } } : {}),
            // "후원 1등", "구독권 선물한 팬"의 후원, 구독은 배지 설명이지 채팅 종류가 아닐 때가 많다
            ...(kindCond ? { kindAlso: { t: 'kindAlso', kind: kindCond.value, badge: first } } : {}),
        } as Record<string, QuestionSpec>, ctx.request);
        if (kindCond && (c.kindAlso?.noul ?? 0) < 0.75) conds.splice(conds.indexOf(kindCond), 1);
        either = c.join?.choice === 'any';
        badges[0].has = has(c.p0, action === 'exclude');
        // 배지 이름을 키워드로도 골랐으면(치락실 TENGAI 1등 배지) 키워드는 뺀다
        const dup = conds.findIndex(x => x.cat === 'keyword' && (first.includes(x.value) || x.value.includes(first)));
        if (dup >= 0) conds.splice(dup, 1);
        const second = picked(c.badge);
        if (second && second !== first && ctx.badges.some(x => x.name === second)) {
            const d = await ask({ p0: { t: 'pol', cat: 'badge', value: second } }, ctx.request);
            badges.push({ cat: 'badge', value: second, has: has(d.p0, action === 'exclude') });
        }
    }
    if (!conds.length && !badges.length) return [];

    const row = (c: Cond): AtomicFilterElement => {
        const type = c.has === false ? 'exclude' : 'include';
        if (c.cat === 'badge') return { ...badgeToFilter(input.badges.find(x => x.badgeName === c.value)!, input.platform), type };
        return { id: nanoid(), category: c.cat === 'name' ? 'name' : c.cat, type, value: c.value };
    };
    const draft = (list: Cond[]): FilterDraft => ({
        type: action === 'exclude' ? 'exclude' : 'include',
        rows: list.map(row),
        ...(tab ? { tabId: tab.id } : {}),
    });
    // 필터 안 조건은 모두 맞아야 한다. 한 사람이 두 닉네임일 수 없고, "스트리머와 매니저 채팅"은 하나라도 가진 사람이라 필터를 나눈다
    const names = conds.filter(c => c.cat === 'name' && c.has !== false);
    const rest = conds.filter(c => !names.includes(c));
    const nameSets = names.length > 1 ? names.map(n => [n]) : [names];
    const badgeSets = either && badges.length === 2 && badges.every(x => x.has) ? badges.map(x => [x]) : [badges];
    return badgeSets.flatMap(bs => nameSets.map(ns => draft([...bs, ...ns, ...rest])));
}
