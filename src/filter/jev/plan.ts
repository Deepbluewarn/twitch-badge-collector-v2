/**
 * '문장으로 만들기'의 질문 순서와 답 읽기(#53 영역 5). 질문 사전은 questions.ts.
 * 2026-10-31 시험(docs/reports/2026-10-31-jev-settings.md) 방식에서 배지 목록을 배지 조건이 있을 때만 보내게 바꿨다.
 *
 *  0차: 문장에 자를 수 있는 자리(쉼표, "~고" 등)가 있으면 자리마다 앞뒤가 다른 필터인지 묻고, 조각마다 아래를 따로 돌린다
 *  1차: 동작, 배지, 키워드, 닉네임이 있는지, 키워드와 닉네임 값, 채팅 종류
 * 탭은 Jev에 묻지 않고 "후원 탭에"처럼 글자로 찾아 문장에서 지운다(탭 이름이 배지, 종류 이름과 겹치곤 한다)
 *  2차: 배지(있을 때만 85개 목록), 키워드, 닉네임, 채팅 종류가 맞는 쪽인지(일치, 불일치)
 *  3차: 첫 배지가 맞는 쪽인지, 둘째 배지와 둘이 "하나라도"인지 "모두"인지(두 가지 이상 말했을 때만)
 *  4차: 둘째 배지가 맞는 쪽인지
 * 메모는 사용자 문장을 그대로 넣는다.
 */
import { nanoid } from 'nanoid';
import type { BadgeInterface } from '@/interfaces/chat';
import type { AtomicFilterElement, CompositeFilterElement } from '@/interfaces/filter';
import { badgeToFilter } from '@/components/filter/utils/badge-utils';
import type { FilterDraft } from '../ai-json';
import type { CollectTab } from '../tabs';
import { KIND_TEXT, NO, cutPoints, type JevContext, type Polarity, type QuestionSpec } from './questions';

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

const NOTE_MAX = 100;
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
const ROLE_WORDS = /^(매니저|관리자|스트리머|방장|방송인|운영자|파트너|구독자)/;
const NOT_KEYWORD = /채팅|^(제외|수집|빼|빼줘|모아|모아줘|보여줘|무시)$/;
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
export function takeTab(input: PlanInput): { request: string; tab?: CollectTab } {
    const text = input.request.trim();
    const named = input.tabs.map(t => ({ t, name: t.name || input.defaultTabName })).sort((x, y) => y.name.length - x.name.length);
    for (const { t, name } of named) {
        const re = new RegExp(String.raw`(?<=^|\s)` + escape(name) + TAB_WORD);
        if (name && re.test(text)) return { request: text.replace(re, '').replace(/\s+/g, ' ').trim(), tab: t };
    }
    return { request: text.replace(new RegExp(String.raw`\S+` + TAB_WORD), '').replace(/\s+/g, ' ').trim() };
}

type Cond = { cat: Polarity; value: string; has?: boolean };

/** edit: 기존 필터를 고치거나 지우려는 요청이 있었다(문장으로 만들기는 추가만 한다) */
export interface Plan { drafts: FilterDraft[]; edit: boolean }

/**
 * 문장을 필터 초안으로. 필터 요청이 아니거나 조건을 못 찾으면 빈 배열.
 * 자를 자리가 있으면 Jev에게 자리마다 묻고 조각마다 따로 만든다. 메모는 조각이 아니라 문장 전체
 */
export async function planRequest(input: PlanInput, ask: Ask): Promise<Plan> {
    const flags = { edit: false };
    const drafts = await planParts(input, ask, flags);
    return { drafts, edit: flags.edit };
}

async function planParts(input: PlanInput, ask: Ask, flags: { edit: boolean }): Promise<FilterDraft[]> {
    const request = input.request.trim();
    const cuts = cutPoints(request);
    if (!cuts.length) return planFilters(input, ask, flags);
    const a = await ask(Object.fromEntries(cuts.map((at, i) => [`s${i}`, { t: 'split', at } as QuestionSpec])), request);
    // 실측: 나눌 자리 0.48(ㅋㅋ 빼고 ㅎㅎ도 빼), 나누면 안 되는 자리 0.15 이하
    const chosen = cuts.filter((_, i) => (a[`s${i}`]?.noul ?? 0) >= 0.4);
    if (!chosen.length) return planFilters(input, ask, flags);
    // 조각이 MAX_PARTS를 넘으면 뒤는 버린다. 합치면 "모으고"와 "빼"가 한 필터에 섞인다
    const bounds = [0, ...chosen, request.length].slice(0, MAX_PARTS + 1);
    const parts = bounds.slice(0, -1).map((from, i) => request.slice(from, bounds[i + 1]).trim())
        .map(part => part.replace(/^(그리고|또|근데|그런데|하지만|대신)\s+/, '').replace(/[,，.。;]+$/, '').trim()).filter(part => part.length >= 2);
    const lists = await Promise.all(parts.map(part => planFilters({ ...input, request: part }, ask, flags)));
    // 같은 말을 되풀이한 문장은 같은 필터가 여럿 나온다
    const seen = new Set<string>();
    return lists.flat().filter(d => {
        const key = JSON.stringify([d.type, d.tabId, d.rows.map(r => [r.category, r.type, r.value])]);
        return !seen.has(key) && !!seen.add(key);
    }).map(d => ({ ...d, note: request.slice(0, NOTE_MAX) }));
}

export async function planFilters(input: PlanInput, ask: Ask, flags = { edit: false }): Promise<FilterDraft[]> {
    const { request, tab } = takeTab(input);
    if (request.length < 1) return [];
    const ctx = { ...contextOf(input), request };
    const hasBadges = ctx.badges.length > 0;
    const a = await ask({
        action: { t: 'action' },
        hasKeyword: { t: 'hasKeyword' },
        hasName: { t: 'hasName' },
        keyword: { t: 'keyword' },
        name: { t: 'name' },
        kind: { t: 'kind' },
        ...(hasBadges ? { hasBadge: { t: 'hasBadge' }, twoBadges: { t: 'twoBadges' } } : {}),
    } as Record<string, QuestionSpec>, ctx.request);
    let action = a.action?.choice;
    if (action === 'edit') { flags.edit = true; return []; }
    // "주간 후원 3위 배지"처럼 이름만 말하면 필터 요청이 아니라고 답하곤 한다. 조건이 뚜렷하면 필터 요청으로 본다
    if (action === 'none' && [a.hasBadge, a.hasKeyword, a.hasName].some(x => (x?.noul ?? 0) >= 0.7)) {
        const p = a.action?.probabilities ?? {};
        action = (p.exclude ?? 0) > (p.collect ?? 0) ? 'exclude' : 'collect';
    }
    if (action !== 'collect' && action !== 'exclude') return [];
    // 모으기와 빼기가 반반이면 반대로 만들 수 있다(실측: "싶어 근데 후원 알림은 빼고" 0.55 대 0.44). 안 만드는 편이 낫다
    const p = a.action?.probabilities;
    if (a.action?.choice !== 'none' && p && Math.abs((p.collect ?? 0) - (p.exclude ?? 0)) < 0.2) return [];

    const conds: Cond[] = [];
    let keyword = yes(a.hasKeyword) ? picked(a.keyword) : undefined;
    let name = yes(a.hasName) ? picked(a.name) : undefined;
    // "Streamlabs 채팅 빼": 닉네임 값은 확실히 고르면서 "닉네임 조건이 있나"는 낮게 답한다. 다른 조건이 없고 아이디 꼴이면 살린다
    // VIP, MOD 같은 대문자 약어는 역할이라 소문자나 숫자가 든 것만
    if (!name && !yes(a.hasKeyword) && !picked(a.kind) && !(hasBadges && yes(a.hasBadge))) {
        const id = picked(a.name);
        if (id && /^(?=.*[a-z0-9_])[A-Za-z0-9_]{3,}$/.test(id) && (a.name?.probabilities?.[id] ?? 0) >= 0.7) name = id;
    }
    // 역할 이름은 닉네임이 아니고, 동작이나 "채팅"이 든 말은 키워드가 아니다
    if (name && ROLE_WORDS.test(name)) name = undefined;
    if (keyword && NOT_KEYWORD.test(keyword)) keyword = undefined;
    // 같은 글자를 키워드와 닉네임 둘 다로 골랐으면 더 확신하는 쪽만
    if (keyword && keyword === name) {
        if ((a.hasName?.noul ?? 0) > (a.hasKeyword?.noul ?? 0)) keyword = undefined; else name = undefined;
    }
    const kind = picked(a.kind);
    // "이모티콘만 있는 건 빼"의 이모티콘, "후원 메시지"는 종류 조건이지 키워드가 아니다
    if (keyword && kind && keyword.split(' ').some(w => KIND_TEXT[kind]?.includes(w))) keyword = undefined;
    if (keyword) conds.push({ cat: 'keyword', value: keyword });
    if (name) conds.push({ cat: 'name', value: name });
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
        note: input.request.trim().slice(0, NOTE_MAX),
        ...(tab ? { tabId: tab.id } : {}),
    });
    // "스트리머와 매니저 채팅"처럼 하나라도 가진 사람이면 필터 둘(필터 안 조건은 모두 맞아야 해서)
    if (either && badges.length === 2 && badges.every(x => x.has)) return badges.map(x => draft([x, ...conds]));
    return [draft([...badges, ...conds])];
}
