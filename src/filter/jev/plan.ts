/**
 * '문장으로 만들기'의 질문 순서와 답 읽기(#53 영역 5). 질문 사전은 questions.ts.
 * 2026-10-31 시험(docs/reports/2026-10-31-jev-settings.md) 방식에서 배지 목록을 배지 조건이 있을 때만 보내게 바꿨다.
 *
 *  0차: 문장에 자를 수 있는 자리(쉼표, "~고" 등)가 있으면 자리마다 앞뒤가 다른 필터인지 묻고, 조각마다 아래를 따로 돌린다
 *  1차: 동작, 배지, 키워드, 닉네임이 있는지, 키워드와 닉네임 값, 채팅 종류, 탭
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
import { NO, cutPoints, type JevContext, type Polarity, type QuestionSpec } from './questions';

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
/** 없는 쪽은 드물어서 뚜렷할 때만. 반반이면 가진 쪽 */
const has = (x?: JevAnswer) => (x?.probabilities?.lacks ?? (x?.choice === 'lacks' ? 1 : 0)) < 0.65;
/** "없다"가 이겼어도 버금가는 배지가 뚜렷하면 그것(실측: 스트리머 0.41, 없다 0.56) */
const runnerUp = (x?: JevAnswer) => {
    const [name, p] = Object.entries(x?.probabilities ?? {}).filter(([k]) => k !== NO).sort((m, n) => n[1] - m[1])[0] ?? [];
    return name && p >= 0.3 ? name : undefined;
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

type Cond = { cat: Polarity; value: string; has?: boolean };

/**
 * 문장을 필터 초안으로. 필터 요청이 아니거나 조건을 못 찾으면 빈 배열.
 * 자를 자리가 있으면 Jev에게 자리마다 묻고 조각마다 따로 만든다. 메모는 조각이 아니라 문장 전체
 */
export async function planRequest(input: PlanInput, ask: Ask): Promise<FilterDraft[]> {
    const request = input.request.trim();
    const cuts = cutPoints(request);
    if (!cuts.length) return planFilters(input, ask);
    const a = await ask(Object.fromEntries(cuts.map((at, i) => [`s${i}`, { t: 'split', at } as QuestionSpec])), request);
    const chosen = cuts.map((at, i) => ({ at, p: a[`s${i}`]?.noul ?? 0 })).filter(x => x.p >= 0.5)
        .sort((x, y) => y.p - x.p).slice(0, MAX_PARTS - 1).map(x => x.at).sort((x, y) => x - y);
    if (!chosen.length) return planFilters(input, ask);
    const bounds = [0, ...chosen, request.length];
    const parts = bounds.slice(0, -1).map((from, i) => request.slice(from, bounds[i + 1]).trim())
        .map(part => part.replace(/^(그리고|또)\s+/, '').replace(/[,，.。;]+$/, '').trim()).filter(part => part.length >= 2);
    const lists = await Promise.all(parts.map(part => planFilters({ ...input, request: part }, ask)));
    return lists.flat().map(d => ({ ...d, note: request.slice(0, NOTE_MAX) }));
}

export async function planFilters(input: PlanInput, ask: Ask): Promise<FilterDraft[]> {
    const ctx = contextOf(input);
    const hasBadges = ctx.badges.length > 0;
    const a = await ask({
        action: { t: 'action' },
        hasKeyword: { t: 'hasKeyword' },
        hasName: { t: 'hasName' },
        keyword: { t: 'keyword' },
        name: { t: 'name' },
        kind: { t: 'kind' },
        ...(hasBadges ? { hasBadge: { t: 'hasBadge' }, twoBadges: { t: 'twoBadges' } } : {}),
        ...(ctx.tabs.length ? { tab: { t: 'tab' } } : {}),
    } as Record<string, QuestionSpec>, ctx.request);
    let action = a.action?.choice;
    // "주간 후원 3위 배지"처럼 이름만 말하면 필터 요청이 아니라고 답하곤 한다. 조건이 뚜렷하면 필터 요청으로 본다
    if (action === 'none' && [a.hasBadge, a.hasKeyword, a.hasName].some(x => (x?.noul ?? 0) >= 0.7)) {
        const p = a.action?.probabilities ?? {};
        action = (p.exclude ?? 0) > (p.collect ?? 0) ? 'exclude' : 'collect';
    }
    if (action !== 'collect' && action !== 'exclude') return [];

    const conds: Cond[] = [];
    let keyword = yes(a.hasKeyword) ? picked(a.keyword) : undefined;
    let name = yes(a.hasName) ? picked(a.name) : undefined;
    // 역할 이름은 닉네임이 아니고, 동작이나 "채팅"이 든 말은 키워드가 아니다
    if (name && ROLE_WORDS.test(name)) name = undefined;
    if (keyword && NOT_KEYWORD.test(keyword)) keyword = undefined;
    // 같은 글자를 키워드와 닉네임 둘 다로 골랐으면 더 확신하는 쪽만
    if (keyword && keyword === name) {
        if ((a.hasName?.noul ?? 0) > (a.hasKeyword?.noul ?? 0)) keyword = undefined; else name = undefined;
    }
    const kind = picked(a.kind);
    if (keyword) conds.push({ cat: 'keyword', value: keyword });
    if (name) conds.push({ cat: 'name', value: name });
    if (kind && ctx.kinds.includes(kind)) conds.push({ cat: 'kind', value: kind });
    // 다른 조건을 하나도 못 찾았으면 배지 조건이 없다고 답했어도 배지를 묻는다(필터 요청이면 조건이 있어야 한다)
    const wantBadge = hasBadges && (yes(a.hasBadge) || !conds.length);
    if (!conds.length && !wantBadge) return [];

    const pols = (list: Cond[]) => Object.fromEntries(list.map((c, i) => [`p${i}`, { t: 'pol', cat: c.cat, value: c.value } as QuestionSpec]));
    const b = await ask({ ...(wantBadge ? { badge: { t: 'badge' } } : {}), ...pols(conds) } as Record<string, QuestionSpec>, ctx.request);
    conds.forEach((c, i) => { c.has = has(b[`p${i}`]); });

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
        badges[0].has = has(c.p0);
        // 배지 이름을 키워드로도 골랐으면(치락실 TENGAI 1등 배지) 키워드는 뺀다
        const dup = conds.findIndex(x => x.cat === 'keyword' && (first.includes(x.value) || x.value.includes(first)));
        if (dup >= 0) conds.splice(dup, 1);
        const second = picked(c.badge);
        if (second && second !== first && ctx.badges.some(x => x.name === second)) {
            const d = await ask({ p0: { t: 'pol', cat: 'badge', value: second } }, ctx.request);
            badges.push({ cat: 'badge', value: second, has: has(d.p0) });
        }
    }
    if (!conds.length && !badges.length) return [];

    const row = (c: Cond): AtomicFilterElement => {
        const type = c.has === false ? 'exclude' : 'include';
        if (c.cat === 'badge') return { ...badgeToFilter(input.badges.find(x => x.badgeName === c.value)!, input.platform), type };
        return { id: nanoid(), category: c.cat === 'name' ? 'name' : c.cat, type, value: c.value };
    };
    const tabIndex = picked(a.tab)?.match(/^t(\d+)$/)?.[1];
    const tab = tabIndex !== undefined ? input.tabs[Number(tabIndex)] : undefined;
    const draft = (list: Cond[]): FilterDraft => ({
        type: action === 'exclude' ? 'exclude' : 'include',
        rows: list.map(row),
        note: ctx.request.slice(0, NOTE_MAX),
        ...(tab ? { tabId: tab.id } : {}),
    });
    // "스트리머와 매니저 채팅"처럼 하나라도 가진 사람이면 필터 둘(필터 안 조건은 모두 맞아야 해서)
    if (either && badges.length === 2 && badges.every(x => x.has)) return badges.map(x => draft([x, ...conds]));
    return [draft([...badges, ...conds])];
}
