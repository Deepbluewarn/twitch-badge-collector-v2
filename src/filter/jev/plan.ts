/**
 * 'AI로 만들기'의 질문 순서와 답 읽기(#53 영역 5). 질문 사전은 questions.ts.
 * 2026-10-31 시험(docs/reports/2026-10-31-jev-settings.md) 방식에서 배지 목록을 배지 조건이 있을 때만 보내게 바꿨다.
 *
 *  0차: 문장에 자를 수 있는 자리(쉼표, "~고" 등)가 있으면 자리마다 앞뒤가 다른 필터인지 묻고, 조각마다 아래를 따로 돌린다.
 *       따옴표 값이 키워드인지 닉네임인지도 이때 문장 전체로 묻는다
 *  1차: 동작, 배지, 키워드, 닉네임이 있는지, 채팅 종류, 따옴표 안 값마다 키워드인지 닉네임인지(0차에서 묻지 않았으면)
 * 탭은 Jev에 묻지 않고 "후원 탭에"처럼 글자로 찾아 문장에서 지운다(탭 이름이 배지, 종류 이름과 겹치곤 한다)
 *  2차: 배지(있을 때만 85개 목록), 키워드, 닉네임, 채팅 종류가 맞는 쪽인지(일치, 불일치)
 *  3차: 첫 배지가 맞는 쪽인지, 둘째 배지와 둘이 "하나라도"인지 "모두"인지(두 가지 이상 말했을 때만)
 *  4차: 둘째 배지가 맞는 쪽인지
 *  지우기: 1차 동작이 고치기(edit)이고 있는 필터를 넘겼으면, 지우려는 요청인지와 말한 값(닉네임, 글자, 배지)을 묻고
 *       코드가 그 값의 필터를 찾는다. 필터 내용은 Jev에 보내지 않는다(notes #79)
 * 메모는 비워 둔다(사용자가 남기는 칸이고, 조건은 목록에 보인다).
 *
 * 모호하면 추측하지 않고 그 조각은 만들지 않은 채 이유(Hint)를 남긴다. 확장은 이유마다 쓰는 법을 안내한다.
 * "1만 원 이상"의 숫자는 Jev에 묻지 않고 코드가 읽어(amount.ts) 채팅 종류 조건에 붙인다.
 * 키워드와 닉네임은 따옴표 안 값만 쓴다. 따옴표 없이 말했으면 'quote'.
 */
import { nanoid } from 'nanoid';
import type { BadgeInterface } from '@/interfaces/chat';
import { MIN_KINDS, type AtomicFilterElement, type CompositeFilterElement, type FilterType } from '@/interfaces/filter';
import { badgeCondition } from '../badge';
import type { FilterDraft } from '../ai-json';
import { tabIdOf, type CollectTab } from '../tabs';
import { badgeShortName } from '../badge-name';
import { withMin } from '../kind-min';
import { amountOf, joinDigits } from './amount';
import { MAX_WORDS, NO, bareWord, cutPoints, quoted, words, type JevContext, type Polarity, type QuestionSpec } from './questions';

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
    /** 이 플랫폼의 있는 필터. 있으면 지우기 요청을 받는다 */
    existing?: CompositeFilterElement[];
}

/**
 * Jev 답(확률)을 자르는 기준값. 바꾸기 전에 scripts/jev/cut-sweep.ts로 값마다 맞음과 엉뚱한 필터 수를 본다.
 * 2026-12-15 jev-1.14.0, 예문 169개 두 번: 아홉 값 모두 양옆으로 한 칸 옮겨도 두 번 다 나아지는 값이 없었다.
 * 시험 스크립트만 값을 바꿔 넣는다.
 */
export const CUT = {
    /** 조건이 있다고 본다 */
    yes: 0.5,
    /** 조건이 뚜렷하게 있다고 본다 */
    sure: 0.7,
    /** "없는 쪽"으로 본다(모으는 필터, 빼는 필터) */
    lacks: 0.65,
    lacksExclude: 0.85,
    /** 1위가 "없다"여도 버금가는 배지를 쓴다 */
    runnerUp: 0.25,
    /** 문장을 자른다 */
    split: 0.4,
    /** 배지와 별개로 채팅 종류 조건도 있다고 본다 */
    kindAlso: 0.75,
    /**
     * 닉네임이나 글자 조건과 함께 채팅 종류 조건도 있다고 본다. 돈처럼 들리는 닉네임을 후원으로도 읽는다.
     * 실측(12-27): "고차비 채팅만 모아줘"의 후원 0.45에서 0.65, 후원을 정말 말한 문장은 0.96 이상
     */
    kindWith: 0.75,
    /** 닉네임, 채팅 종류, 배지가 겹쳤을 때 배지 역할인 낱말이 있다고 본다 */
    roleBadge: 0.5,
    /** 모으기와 빼기가 이만큼 벌어져야 만든다 */
    actionGap: 0.2,
    /** 고른 값처럼 이 낱말도 같은 조건의 값이라고 본다 */
    also: 0.5,
    /** 조건과 채널이 이만큼 벌어져야 정한다 */
    termGap: 0.2,
    /** 지우기 후보 중 이 값 이상은 체크해 둔다(코드가 값이 같은 필터에 1, 비슷한 필터에 절반을 준다) */
    target: 0.5,
    /** 종류나 탭의 필터를 전부 지우라는 말로 본다 */
    removeAll: 0.5,
    /**
     * 상태(비활성화, 수집, 제외)로 가리켰다고 본다. 말하지 않아도 0.4에서 0.5로 고르곤 한다.
     * 실측: 말함 0.64(꺼 둔 필터 다), 0.96, 0.97 / 말하지 않음 최대 0.47(후원 탭 필터 다)
     */
    findState: 0.6,
};

/**
 * 없는 쪽은 드물어서 뚜렷할 때만. 빼는 필터에서 없는 쪽은 이중 부정("~아닌 채팅은 빼")이라 더 드물다.
 * 실측: 맞는 없음 0.74(스트리머는 빼고 매니저만), 틀린 없음 0.69(이모티콘만 있는 채팅은 제외)
 */
const has = (x: JevAnswer | undefined, exclude: boolean) =>
    (x?.probabilities?.lacks ?? (x?.choice === 'lacks' ? 1 : 0)) < (exclude ? CUT.lacksExclude : CUT.lacks);
/** "없다"가 이겼어도 버금가는 배지가 뚜렷하면 그것(실측: 스트리머 0.41, 0.28) */
const runnerUp = (x?: JevAnswer) => {
    const [name, p] = Object.entries(x?.probabilities ?? {}).filter(([k]) => k !== NO).sort((m, n) => n[1] - m[1])[0] ?? [];
    return name && p >= CUT.runnerUp ? name : undefined;
};
/** 조건이 있다고 뚜렷하게 답한 것. 이만큼 확신하는데 값을 못 찾았으면 만들지 않고 안내한다 */
const sure = (a?: JevAnswer) => (a?.noul ?? 0) >= CUT.sure;
/** 한 문장에서 만드는 필터 조각 수 */
const MAX_PARTS = 4;
const yes = (a?: JevAnswer) => (a?.noul ?? 0) >= CUT.yes;
const picked = (a?: JevAnswer) => a?.choice && a.choice !== NO ? a.choice : undefined;
/**
 * term 답: 조건(닉네임, 글자)인지 채널인지. 한쪽이 CUT.termGap 넘게 앞서야 정한다.
 * 실측: "리제 채팅만 모아보고 싶어" 조건 0.80 채널 0.19, "리제 방송에서 리제 채팅만" 0.47 대 0.53
 */
function termSide(a?: JevAnswer): 'cond' | 'channel' | undefined {
    const p = a?.probabilities ?? (a?.choice ? { [a.choice]: 1 } : {});
    const cond = (p.name ?? 0) + (p.keyword ?? 0);
    const ch = p.channel ?? 0;
    return cond - ch >= CUT.termGap ? 'cond' : ch - cond >= CUT.termGap ? 'channel' : undefined;
}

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
export function takeTab(input: PlanInput): { request: string; tab?: CollectTab; unknown?: string } {
    const text = input.request.trim();
    const named = input.tabs.map(t => ({ t, name: t.name || input.defaultTabName })).sort((x, y) => y.name.length - x.name.length);
    for (const { t, name } of named) {
        const re = new RegExp(String.raw`(?<=^|\s)` + escape(name) + TAB_WORD);
        if (name && re.test(text)) return { request: text.replace(re, '').replace(/\s+/g, ' ').trim(), tab: t };
    }
    const other = new RegExp(String.raw`(\S+)` + TAB_WORD);
    const m = text.match(other);
    return { request: text.replace(other, '').replace(/\s+/g, ' ').trim(), ...(m ? { unknown: m[1] } : {}) };
}

type Cond = { cat: Polarity; value: string; has?: boolean };

/**
 * 만들지 못했거나 덜 만든 이유. 확장이 이유마다 안내한다.
 *  edit: 기존 필터를 고치려는 요청(지우기만 한다)
 *  target: 지우려는 요청인데 지울 필터를 찾지 못했다
 *  mixed: 지우기와 다른 요청을 함께 했다
 *  quote: 키워드나 닉네임 조건을 말했는데 값을 못 골랐다
 *  action: 모을지 뺄지 갈렸다
 *  badge: 배지를 말했는데 목록에서 못 찾았다
 *  tab: 없는 탭을 말했다(missingTab에 이름)
 *  parts: 조각이 MAX_PARTS를 넘었다
 *  channel: 특정 채널에서만 쓰라고 했는데 채널 이름을 못 골랐다
 *  channelManual: 채널을 말했지만 이 플랫폼은 검색이 없어 폼에서 고른다(트위치)
 *  term: 따옴표 없는 값이 닉네임인지 채널 이름인지 갈렸다(term에 값)
 * 안내가 하나라도 있으면 필터를 하나도 만들지 않는다. 일부만 만들면 빠진 부분을 모른 채 추가하게 된다(12-06)
 * 값(키워드, 닉네임, 채널 이름)이 조금 틀린 것은 폼에 보이니 거절하지 않고 고치게 둔다.
 */
export type Hint = 'edit' | 'target' | 'mixed' | 'quote' | 'action' | 'badge' | 'tab' | 'parts' | 'channel' | 'channelManual' | 'term';
/**
 * channel: 필터를 적용할 채널 이름. 확장이 검색해서 고르게 한다.
 * guessed: 따옴표 없는 문장에서 값을 골랐다. 따옴표를 쓰면 더 정확하다고 넌지시 알린다
 */
export interface Plan {
    drafts: FilterDraft[]; hints: Hint[]; channel?: string; guessed?: boolean; missingTab?: string; term?: string;
    /** 기존 필터에 할 일의 대상(removals)과 할 일(change, 없으면 지우기). move면 옮길 탭(moveTo) */
    removals?: Removal[]; change?: ChangeOp; moveTo?: string;
}
/** 바꿀(지울) 필터 후보. p가 CUT.target 이상이면 체크해 둔다 */
export interface Removal { id: string; p: number }
/** 기존 필터에 할 일. 켜기는 수집으로 켠다(꺼짐은 끄기 전 상태를 기억하지 않는다) */
export type ChangeOp = 'remove' | 'sleep' | 'include' | 'exclude' | 'move';
const CHANGE_OPS: ChangeOp[] = ['remove', 'sleep', 'include', 'exclude', 'move'];

/** 한 문장을 만드는 동안 조각끼리 나누는 것 */
interface Shared {
    /** 따옴표 값마다 이미 물어 둔 종류 */
    kinds: QuoteKinds;
    /** 따옴표 없는 채널 이름(미리 물어 둔 답) */
    channelName?: JevAnswer;
    guessed: boolean;
    /** 문장에서 말한 없는 탭 이름(안내에 쓴다) */
    missingTab?: string;
    /** 기존 필터를 바꾸는 요청의 후보와 할 일 */
    removals?: Removal[];
    change?: ChangeOp;
    moveTo?: string;
    /** 문장을 조각으로 나눴다 */
    split?: boolean;
}

/**
 * 문장을 필터 초안으로. 필터 요청이 아니거나 조건을 못 찾으면 빈 배열.
 * 자를 자리가 있으면 Jev에게 자리마다 묻고 조각마다 따로 만든다.
 */
export async function planRequest(input: PlanInput, ask: Ask): Promise<Plan> {
    input = { ...input, request: joinDigits(input.request) };
    const hints = new Set<Hint>();
    const st: Shared = { kinds: {}, guessed: false };
    let drafts = await planParts(input, ask, hints, st);
    // 채널은 문장 전체에 하나. 따옴표 값이 먼저, 없으면 낱말에서 고른 것. 검색이 없는 플랫폼은 폼에서 고르라고 안내한다
    let channel = Object.keys(st.kinds).find(v => quoteKind(st.kinds[v]) === 'channel');
    const free = !channel && hints.has('channel');
    if (free) {
        channel = picked(st.channelName);
        if (channel) st.guessed = true;
    }
    if (channel || hints.has('channel')) {
        if (input.platform !== 'chzzk') { hints.delete('channel'); hints.add('channelManual'); }
        else if (channel) hints.delete('channel');
    }
    // 따옴표 없는 값을 채널 이름으로도, 닉네임이나 글자 조건으로도 고르곤 한다. 무엇인지 따로 묻는다
    let term: string | undefined;
    // 문장에 두 번 나오면 채널이기도 하고 조건이기도 하다("리제 방송에서 리제 채팅만")
    const both = !!channel && input.request.split(channel).length > 2;
    if (free && channel && !both && drafts.some(d => d.rows.some(r => r.category !== 'badge' && r.category !== 'kind' && r.value === channel))) {
        const side = termSide((await ask({ term: { t: 'term', value: channel } }, input.request)).term);
        if (side === 'cond') { channel = undefined; hints.delete('channelManual'); }
        else if (!side) { hints.add('term'); term = channel; }
    }
    if (channel && !both) drafts = drafts.map(d => ({ ...d, rows: d.rows.filter(r => r.category === 'badge' || r.category === 'kind' || r.value !== channel) })).filter(d => d.rows.length);
    // 채널만 남고 조건이 없으면 필터가 아니다. 그 값을 조건으로 말했을 수 있다("리제 방송에서 리제 채팅만")
    if (free && channel && !drafts.length && !hints.size) { hints.add('term'); term = channel; }
    if (st.removals) {
        // 지우기는 그것만 한 요청일 때만. 다른 요청과 섞이면 하나씩 입력하게 한다
        if (drafts.length) return { drafts: [], hints: ['mixed'] };
        // 쉼표에서 잘려 지우기 조각이 일부만 남았다("ㅋㅋ, ㅎㅎ 필터 삭제"의 ㅋㅋ). 지우기는 문장 전체로 다시 묻는다
        if (st.split) {
            const again: Shared = { kinds: {}, guessed: false };
            await planFilters(input, ask, new Set(), again);
            st.removals = again.removals ?? [];
            st.change = again.change;
            st.moveTo = again.moveTo;
        }
        const op = st.change ?? 'remove';
        return st.removals.length ? { drafts: [], hints: [], removals: st.removals, ...(op !== 'remove' ? { change: op } : {}), ...(st.moveTo ? { moveTo: st.moveTo } : {}) } : { drafts: [], hints: ['target'] };
    }
    if (hints.size || !drafts.length) return { drafts: [], hints: [...hints], ...(st.missingTab ? { missingTab: st.missingTab } : {}), ...(term ? { term } : {}) };
    const undo = channel ? undefined : undoCollect(drafts, input);
    if (undo) return { drafts: [], hints: [], removals: undo };
    return { drafts, hints: [], ...(channel ? { channel } : {}), ...(st.guessed ? { guessed: true } : {}) };
}

/**
 * 모으던 것을 그만 모으라는 요청("나나양 이제 안 모아도 돼")은 Jev가 제외로 읽는다. 같은 값만 모으는 필터가 있으면
 * 제외 필터를 더해 둘이 맞서게 두지 않고 그 필터를 지울 후보로(체크해 둔다). 제외 초안이 모두 그런 필터를 찾을 때만.
 * 초안에 탭이 있으면 그 탭의 필터만, 채널을 지정한 필터와 조건이 둘 이상인 필터는 보지 않는다.
 */
function undoCollect(drafts: FilterDraft[], input: PlanInput): Removal[] | undefined {
    if (!input.existing?.length || drafts.some(d => d.type !== 'exclude' || d.rows.length !== 1)) return undefined;
    const found: Removal[] = [];
    for (const d of drafts) {
        const [row] = d.rows;
        if ((row.category !== 'name' && row.category !== 'keyword') || row.type !== 'include') return undefined;
        const match = input.existing.filter(f => f.filterType === 'include' && !f.filterChannelId && f.filters.length === 1
            && f.filters[0].category === row.category && f.filters[0].type === 'include' && norm(f.filters[0].value) === norm(row.value)
            && (!d.tabId || tabIdOf(f, input.tabs) === d.tabId));
        if (!match.length) return undefined;
        found.push(...match.map(f => ({ id: f.id, p: 1 })));
    }
    return found;
}

async function planParts(input: PlanInput, ask: Ask, hints: Set<Hint>, st: Shared): Promise<FilterDraft[]> {
    const request = input.request.trim();
    const cuts = cutPoints(request);
    if (!cuts.length) return planFilters(input, ask, hints, st, true);
    // 따옴표 값이 글자인지 닉네임인지는 문장 전체로 묻는다. "닉네임 'A'는 모으고 'B'는 빼"의 B 조각에는 "닉네임"이 없다
    const quotes = quoted(request);
    const a = await ask({
        ...Object.fromEntries(cuts.map((at, i) => [`s${i}`, { t: 'split', at } as QuestionSpec])),
        ...Object.fromEntries(quotes.map((value, i) => [`q${i}`, { t: 'quote', value } as QuestionSpec])),
        channel: { t: 'hasChannel' },
        channelName: { t: 'channelName' },
    }, request);
    if (sure(a.channel)) hints.add('channel');
    st.channelName = a.channelName;
    quotes.forEach((value, i) => { st.kinds[value] = a[`q${i}`]; });
    // 실측: 나눌 자리 0.48(ㅋㅋ 빼고 ㅎㅎ도 빼), 나누면 안 되는 자리 0.15 이하
    const chosen = cuts.filter((_, i) => (a[`s${i}`]?.noul ?? 0) >= CUT.split);
    if (!chosen.length) return planFilters(input, ask, hints, st);
    if (chosen.length >= MAX_PARTS) { hints.add('parts'); return []; }
    st.split = true;
    const bounds = [0, ...chosen, request.length];
    const parts = bounds.slice(0, -1).map((from, i) => request.slice(from, bounds[i + 1]).trim())
        .map(part => part.replace(/^(그리고|또|근데|그런데|하지만|대신)\s+/, '').replace(/[,，.。;]+$/, '').trim()).filter(part => part.length >= 2);
    // 앞 조각에서 말한 탭은 뒤 조각에도 이어진다. 조각이 다른 탭을 말하면 거기서부터 바뀐다(12-19)
    let carried: CollectTab | undefined;
    const tabs = parts.map(part => (carried = takeTab({ ...input, request: part }).tab ?? carried));
    const lists = await Promise.all(parts.map((part, i) => planFilters({ ...input, request: part }, ask, hints, st, false, tabs[i])));
    // 같은 말을 되풀이한 문장은 같은 필터가 여럿 나온다
    const seen = new Set<string>();
    return lists.flat().filter(d => {
        const key = JSON.stringify([d.type, d.tabId, d.rows.map(r => [r.category, r.type, r.value, r.min])]);
        return !seen.has(key) && !!seen.add(key);
    });
}

/** 따옴표 값마다 이미 물어 둔 답 */
type QuoteKinds = Record<string, JevAnswer | undefined>;

/**
 * 따옴표 값이 키워드인지 닉네임인지 적용 채널인지. 셋 다 아니면 undefined.
 * 애매해도("'nightbot' 빼") 가장 그럴듯한 쪽으로 채운다. 틀리면 폼에서 카테고리를 바꾼다
 */
const QUOTE_KINDS = ['keyword', 'name', 'channel'] as const;
function quoteKind(x?: JevAnswer): (typeof QUOTE_KINDS)[number] | undefined {
    const p = x?.probabilities;
    if (!p) return QUOTE_KINDS.find(k => k === x?.choice);
    const [top, pt] = QUOTE_KINDS.map(k => [k, p[k] ?? 0] as const).sort((m, n) => n[1] - m[1])[0];
    return (p[NO] ?? 0) >= pt ? undefined : top;
}

/**
 * whole: 문장 전체(자르지 않은 문장)라 채널 조건도 여기서 묻는다. carriedTab: 앞 조각에서 말한 탭.
 * 조각에 따옴표가 없으면 키워드와 닉네임을 낱말 보기에서 고른다. 조건이 있는지 답을 기다리지 않고 1차에 함께 묻는다
 */
export async function planFilters(input: PlanInput, ask: Ask, hints = new Set<Hint>(), st: Shared = { kinds: {}, guessed: false }, whole = false, carriedTab?: CollectTab): Promise<FilterDraft[]> {
    const taken = takeTab(input);
    const { request, unknown } = taken;
    const tab = taken.tab ?? carriedTab;
    if (request.length < 1) return [];
    if (unknown) { hints.add('tab'); st.missingTab = unknown; }
    const ctx = { ...contextOf(input), request };
    const hasBadges = ctx.badges.length > 0;
    const quotes = quoted(request);
    const free = !quotes.length;
    const a = await ask({
        action: { t: 'action' },
        hasKeyword: { t: 'hasKeyword' },
        hasName: { t: 'hasName' },
        kind: { t: 'kind' },
        ...(hasBadges ? { hasBadge: { t: 'hasBadge' }, twoBadges: { t: 'twoBadges' } } : {}),
        ...Object.fromEntries(quotes.flatMap((value, i) => value in st.kinds ? [] : [[`q${i}`, { t: 'quote', value }]])),
        ...(free ? { keyword: { t: 'keyword' }, name: { t: 'name' } } : {}),
        ...(whole ? { channel: { t: 'hasChannel' }, channelName: { t: 'channelName' } } : {}),
    } as Record<string, QuestionSpec>, ctx.request);
    quotes.forEach((value, i) => { if (!(value in st.kinds)) st.kinds[value] = a[`q${i}`]; });
    if (whole) st.channelName = a.channelName;
    if (sure(a.channel)) hints.add('channel');
    let action = a.action?.choice;
    if (action === 'edit') {
        const found = input.existing ? await planChange(input, ask, a, request, st, taken.tab) : undefined;
        // 조각마다 할 일이 다르면("ㅋㅋ 필터 끄고 ㅎㅎ 필터 지워") 하나씩 입력하게 한다
        if (found && st.change && st.change !== found.op) hints.add('mixed');
        else if (found) { st.removals = [...(st.removals ?? []), ...found.targets]; st.change = found.op; st.moveTo = found.moveTo; }
        else hints.add('edit');
        return [];
    }
    // "주간 후원 3위 배지"처럼 이름만 말하면 필터 요청이 아니라고 답하곤 한다. 조건이 뚜렷하면 필터 요청으로 본다
    if (action === 'none' && [a.hasBadge, a.hasKeyword, a.hasName].some(sure)) {
        const p = a.action?.probabilities ?? {};
        action = (p.exclude ?? 0) > (p.collect ?? 0) ? 'exclude' : 'collect';
    }
    if (action !== 'collect' && action !== 'exclude') return [];
    // 모으기와 빼기가 반반이면 반대로 만들 수 있다(실측: "싶어 근데 후원 알림은 빼고" 0.55 대 0.44). 안 만드는 편이 낫다
    const p = a.action?.probabilities;
    if (a.action?.choice !== 'none' && p && Math.abs((p.collect ?? 0) - (p.exclude ?? 0)) < CUT.actionGap) { hints.add('action'); return []; }

    const conds: Cond[] = [];
    const kinds = quotes.map(value => quoteKind(st.kinds[value]));
    quotes.forEach((value, i) => {
        const cat = kinds[i];
        if (cat === 'keyword' || cat === 'name') conds.push({ cat, value });
    });
    if (free) {
        // 낱말 보기는 아무 묶음이나 고를 수 있어 조건이 뚜렷할 때만 쓴다(0.5로는 "비트 응원 채팅만"을 키워드로 넣곤 했다)
        const kw = sure(a.hasKeyword) ? picked(a.keyword) : undefined;
        const nm = sure(a.hasName) ? picked(a.name) : undefined;
        // 같은 낱말을 둘 다로 고르면 더 뚜렷한 쪽 하나만
        if (kw && (kw !== nm || (a.hasKeyword?.noul ?? 0) >= (a.hasName?.noul ?? 0))) conds.push({ cat: 'keyword', value: kw });
        if (nm && (nm !== kw || (a.hasName?.noul ?? 0) > (a.hasKeyword?.noul ?? 0))) conds.push({ cat: 'name', value: nm });
        if (kw || nm) st.guessed = true;
    }
    // 글자나 닉네임 조건을 뚜렷하게 말했는데 값을 못 골랐다. 그것만 빼고 만들면 뜻보다 넓은 필터가 된다
    // 채널 이름("'나나양' 채널에서만")을 닉네임 조건으로 보기도 해서, 따옴표 채널 값이 있으면 따지지 않는다
    if (!conds.length && !kinds.includes('channel') && (sure(a.hasKeyword) || sure(a.hasName))) { hints.add('quote'); return []; }
    // "매", "ㅋ"처럼 값만 입력했다. 모으거나 빼라는 말이 없으니 필터 요청이 아니다(12-11)
    const bare = (t: string) => t.replace(/['"“”‘’「」,.!?\s]/g, '');
    if (conds.some(c => (c.cat === 'keyword' || c.cat === 'name') && bare(c.value) === bare(request))) return [];
    const amount = amountOf(request);
    if (amount) conds.splice(0, conds.length, ...conds.filter(c => quotes.includes(c.value) || !amount.text.includes(c.value)));
    // 단위가 종류를 정한다("1만 원 이상만"은 후원). 단위가 없으면 Jev가 고른 종류
    // 닉네임이나 글자를 이미 찾았으면 종류는 뚜렷할 때만 더한다. "이모티콘만"은 맞는 답도 0.53까지 내려가 1위면 받는다
    const guess = picked(a.kind);
    const weak = !!guess && guess !== 'emote_only' && conds.length > 0 && (a.kind?.probabilities?.[guess] ?? 1) < CUT.kindWith;
    const kind = amount?.kind && ctx.kinds.includes(amount.kind) ? amount.kind : weak ? undefined : guess;
    if (kind && ctx.kinds.includes(kind)) conds.push({ cat: 'kind', value: kind });
    const kindAmount = amount && kind && MIN_KINDS.includes(kind) && (amount.kind ?? kind) === kind ? amount : undefined;
    // 다른 조건을 하나도 못 찾았으면 배지 조건이 없다고 답했어도 배지를 묻는다(필터 요청이면 조건이 있어야 한다)
    // "홍길동이 후원한 채팅"의 후원을 후원 배지로도 읽는다. 겹치면 낱말마다 역할을 하나씩 물어 배지인 낱말이 없으면 배지 조건을 버린다.
    // 닉네임이 있을 때만. "스트리머가 후원한"은 스트리머를 닉네임 쪽으로 봐 진짜 배지를 버리곤 했다(12-27)
    let badgeSaid = a.hasBadge;
    if (hasBadges && yes(badgeSaid) && conds.some(c => c.cat === 'kind') && conds.some(c => c.cat === 'name') && !await badgeWord(request, ask)) badgeSaid = undefined;
    const wantBadge = hasBadges && (yes(badgeSaid) || !conds.length);
    if (!conds.length && !wantBadge) return [];

    const pols = (list: Cond[]) => Object.fromEntries(list.map((c, i) => [`p${i}`, { t: 'pol', cat: c.cat, value: c.value } as QuestionSpec]));
    // 따옴표 없이 고른 닉네임, 글자는 하나뿐이다. 고른 값을 기준으로 나머지 낱말마다 "이것도 그런 값인가"를 2차에 끼워 묻는다(12-19)
    const alsos = free ? alsoSpecs(conds, request) : [];
    const b = await ask({ ...(wantBadge ? { badge: { t: 'badge' } } : {}), ...pols(conds), ...Object.fromEntries(alsos.map(x => [x.key, x.spec])) } as Record<string, QuestionSpec>, ctx.request);
    conds.forEach((c, i) => { c.has = has(b[`p${i}`], action === 'exclude'); });
    const added = alsoValues(alsos, b, conds);
    if (added.length) {
        const more = await ask(pols(added), ctx.request);
        added.forEach((c, i) => { c.has = has(more[`p${i}`], action === 'exclude'); });
        conds.push(...added);
    }

    const badges: Cond[] = [];
    let either = false;
    // 구독자는 배지로도 읽힌다("구독자 채팅만"의 배지 조건 0.89). 배지라는 말이 없으면 종류로만 본다(12-27)
    const asKind = (kind === 'subscriber' || kind === 'subscription') && !/배지|뱃지|badge/i.test(request);
    let first = wantBadge ? picked(b.badge) ?? runnerUp(b.badge) : undefined;
    // "12개월 이상 구독자"의 개월로 치트키 12개월 배지를 고르곤 한다
    if (kindAmount && kind === 'subscriber' && first?.includes('개월') && !request.includes('치트키')) first = undefined;
    // 배지를 뚜렷하게 말했는데 목록에서 못 찾았다(채널 구독 배지 등). 나머지로만 만들면 뜻보다 넓다
    if (wantBadge && !asKind && sure(badgeSaid) && !(first && ctx.badges.some(x => x.name === first))) { hints.add('badge'); return []; }
    if (first && ctx.badges.some(x => x.name === first)) {
        badges.push({ cat: 'badge', value: first });
        const kindCond = conds.find(x => x.cat === 'kind');
        const c = await ask({
            p0: { t: 'pol', cat: 'badge', value: first },
            ...(yes(a.twoBadges) ? { badge: { t: 'badge', except: first }, join: { t: 'badgeJoin' } } : {}),
            // "후원 1등", "구독권 선물한 팬"의 후원, 구독은 배지 설명이지 채팅 종류가 아닐 때가 많다
            ...(kindCond ? { kindAlso: { t: 'kindAlso', kind: kindCond.value, badge: first } } : {}),
        } as Record<string, QuestionSpec>, ctx.request);
        if (kindCond && !kindAmount && (c.kindAlso?.noul ?? 0) < CUT.kindAlso) conds.splice(conds.indexOf(kindCond), 1);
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

    // "1만 원 미만 후원이 아닌 채팅"은 조건을 모두 맞추는 필터 하나로 적을 수 없다
    if (kindAmount?.under && conds.some(c => c.cat === 'kind' && c.has === false)) return [];
    const row = (c: Cond): AtomicFilterElement => {
        const type = c.has === false ? 'exclude' : 'include';
        if (c.cat === 'badge') return { ...badgeCondition(input.badges.find(x => x.badgeName === c.value)!, input.platform), type };
        const plain: AtomicFilterElement = { id: nanoid(), category: c.cat, type, value: c.value };
        return c.cat === 'kind' && kindAmount && !kindAmount.under ? withMin(plain, kindAmount.min) : plain;
    };
    /** 미만: 그 종류이면서(row) "N 이상"이 아닌 것 */
    const underRow = (c: Cond): AtomicFilterElement[] => c.cat === 'kind' && kindAmount?.under
        ? [{ id: nanoid(), category: 'kind', type: 'exclude', value: c.value, min: kindAmount.min }] : [];
    const draft = (list: Cond[]): FilterDraft => ({
        type: action === 'exclude' ? 'exclude' : 'include',
        rows: list.flatMap(c => [row(c), ...underRow(c)]),
        ...(tab ? { tabId: tab.id } : {}),
    });
    // 필터 안 조건은 모두 맞아야 한다. 한 사람이 두 닉네임일 수 없고, "스트리머와 매니저 채팅"은 하나라도 가진 사람이라 필터를 나눈다
    // 글자도 늘어놓으면("'ㅋㅋ', 'ㅎㅎ' 빼") 하나라도 들어간 채팅이라 나눈다. 없는 쪽은 모두 없어야 해서 한 필터에 둔다
    const sets = (cat: Polarity) => {
        const list = conds.filter(c => c.cat === cat && c.has !== false);
        return list.length > 1 ? list.map(c => [c]) : [list];
    };
    const nameSets = sets('name');
    const keywordSets = sets('keyword');
    const rest = conds.filter(c => !nameSets.flat().includes(c) && !keywordSets.flat().includes(c));
    const badgeSets = either && badges.length === 2 && badges.every(x => x.has) ? badges.map(x => [x]) : [badges];
    return badgeSets.flatMap(bs => nameSets.flatMap(ns => keywordSets.map(ks => draft([...bs, ...ns, ...ks, ...rest]))));
}

/** 문장에 배지 역할인 낱말이 있는가(role). 낱말이 너무 많으면 묻지 않고 있다고 본다 */
async function badgeWord(request: string, ask: Ask): Promise<boolean> {
    const list = words(request);
    if (list.length > MAX_WORDS) return true;
    const r = await ask(Object.fromEntries(list.map((_, at) => [`r${at}`, { t: 'role', at } as QuestionSpec])), request);
    return list.some((_, at) => { const x = r[`r${at}`]; return !x || (x.probabilities?.badge ?? (x.choice === 'badge' ? 1 : 0)) >= CUT.roleBadge; });
}

/** 따옴표 없이 고른 닉네임, 글자를 기준으로 나머지 낱말마다 "이것도 그런 값인가"(also). 고른 값은 하나뿐이라 늘어놓은 값을 잡는다(12-19) */
function alsoSpecs(conds: Cond[], request: string) {
    const anchors = conds.filter((c): c is Cond & { cat: 'name' | 'keyword' } => c.cat === 'name' || c.cat === 'keyword');
    const list = anchors.length ? words(request) : [];
    if (list.length > MAX_WORDS) return [];
    return anchors.flatMap(c => list.flatMap((w, i) =>
        w.quoted || c.value.split(' ').includes(bareWord(w.value)) || c.value.split(' ').includes(w.value) ? []
            : [{ key: `a${c.cat[0]}${i}`, spec: { t: 'also', cat: c.cat, anchor: c.value, at: i } as QuestionSpec, value: bareWord(w.value) }]));
}
/** also 답에서 새로 찾은 값 */
function alsoValues(alsos: ReturnType<typeof alsoSpecs>, b: JevAnswers, conds: Cond[]): Cond[] {
    const added: Cond[] = [];
    for (const { key, spec, value } of alsos) {
        if (spec.t !== 'also' || (b[key]?.noul ?? 0) < CUT.also) continue;
        if (!conds.some(c => c.value === value) && !added.some(c => c.value === value)) added.push({ cat: spec.cat, value });
    }
    return added;
}

const norm = (v: string) => v.trim().toLowerCase();
/** 고친 글자 수. 짧은 값끼리라 단순하게 센다 */
function distance(a: string, b: string): number {
    const row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        let prev = row[0]++;
        for (let j = 1; j <= b.length; j++) {
            const cur = row[j];
            row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
            prev = cur;
        }
    }
    return row[b.length];
}
/** 말한 값과 비슷한 필터 값("지누꺼"와 지누, "나나앙"과 나나양). 한쪽이 다른 쪽을 품거나 세 글자에 하나 넘게 다르지 않다 */
const near = (said: string, stored: string) => {
    const [a, b] = [norm(said), norm(stored)];
    return Math.min(a.length, b.length) >= 2 && (a.includes(b) || b.includes(a) || distance(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 3)));
};
/** 비슷한 값으로 찾은 후보는 체크하지 않은 채 이만큼만 보여 준다 */
const MAX_NEAR = 5;

/**
 * 지우기(notes #79). 필터 내용은 Jev에 보내지 않는다. Jev는 문장에서 값(닉네임, 글자, 배지, 종류)만 추리고 코드가 필터를 찾는다.
 * 지우려는 요청이 아니면(끄기, 바꾸기) undefined.
 *  2차: 지우려는지, 전부인지, 찾을 값(문장의 낱말 중), 값이 가리키는 곳(닉네임, 글자, 배지, 채팅 종류, 메모, 채널), 상태, 배지. 값을 골랐으면 3차에 늘어놓은 값(also)
 *  - 값이 같은 필터는 체크해 둔다. 닉네임과 글자는 서로 바꿔 골라도 찾는다
 *  - 같은 값이 없으면 비슷한 값의 필터를 체크하지 않은 채 보여 준다
 *  - 메모와 채널은 값이 똑같으면 체크, 들어 있기만 하면 체크하지 않은 채로. 문장의 말("적힌", "들어간")로 나누지 않는다
 *  - 상태(비활성화, 수집, 제외)를 말했으면 그 상태의 필터 안에서만 찾는다. 상태만 말했으면 그 상태의 필터 모두
 *  - 값 없이 종류나 탭만 말했으면("닉네임 필터 전부", "후원 탭 필터 다") 그 필터를 모두. 전부 지우라는 말이 없으면 체크하지 않는다
 */
/**
 * 기존 필터를 바꾸는 요청. 할 일(지우기, 끄기, 수집으로, 제외로, 탭 옮기기)과 대상을 고른다.
 * 그 밖의 고치기(조건 값 바꾸기)거나 옮길 탭을 말하지 않았으면 undefined(edit 안내).
 * 탭 옮기기에서 말한 탭은 옮길 곳이라 찾을 범위로 쓰지 않는다. 이미 그 상태(그 탭)인 필터는 대상에서 뺀다.
 */
async function planChange(input: PlanInput, ask: Ask, a: JevAnswers, request: string, st: Shared, tab?: CollectTab): Promise<{ op: ChangeOp; targets: Removal[]; moveTo?: string } | undefined> {
    const ctx = { ...contextOf(input), request };
    const quotes = quoted(request);
    const wantBadge = ctx.badges.length > 0 && yes(a.hasBadge);
    // 1차 질문은 새 필터의 조건을 묻는 말이라 "nightbot 필터"의 값을 못 고르곤 한다. 찾을 값과 종류는 따로 묻는다
    const b = await ask({
        change: { t: 'change' }, removeAll: { t: 'removeAll' }, findWhere: { t: 'findWhere' }, findState: { t: 'findState' },
        ...(quotes.length ? {} : { findValue: { t: 'findValue' } }),
        ...(wantBadge ? { badge: { t: 'badge' } } : {}),
    } as Record<string, QuestionSpec>, request);
    const op = picked(b.change) as ChangeOp | undefined;
    if (!op || !CHANGE_OPS.includes(op)) return undefined;
    if (op === 'move' && !tab) return undefined;
    // 바꿀 상태를 찾을 상태로 고르곤 한다("매니저 필터를 제외로 바꿔"의 제외). 할 일과 같은 상태는 찾을 때 쓰지 않는다
    const sameAsOp = b.findState?.choice === op;
    const targets = await findTargets(input, ask, a, sameAsOp ? { ...b, findState: undefined } : b, request, st, op === 'move' ? undefined : tab, wantBadge, op !== 'remove');
    const pool = new Map((input.existing ?? []).map(f => [f.id, f]));
    const useful = targets.filter(r => {
        const f = pool.get(r.id);
        return !f || (op === 'move' ? tabIdOf(f, input.tabs) !== tab!.id : op === 'remove' || f.filterType !== op);
    });
    return { op, targets: useful, ...(op === 'move' ? { moveTo: tab!.id } : {}) };
}

/** 찾기: Jev가 고른 값, 가리키는 곳, 상태로 기존 필터를 코드가 찾는다. 필터 내용은 Jev에 보내지 않는다 */
/** undoable: 되돌릴 수 있는 할 일(끄기, 켜기, 옮기기)이면 종류, 탭, 상태로 고른 목록을 "전부"라는 말 없이도 체크해 둔다 */
async function findTargets(input: PlanInput, ask: Ask, a: JevAnswers, b: JevAnswers, request: string, st: Shared, tab: CollectTab | undefined, wantBadge: boolean, undoable = false): Promise<Removal[]> {
    const quotes = quoted(request);
    const vals: Cond[] = [];
    quotes.forEach(value => { const k = quoteKind(st.kinds[value]); if (k === 'keyword' || k === 'name') vals.push({ cat: k, value }); });
    const said = picked(b.findValue);
    const where = picked(b.findWhere);
    const state = (b.findState?.probabilities?.[b.findState.choice ?? ''] ?? 0) >= CUT.findState ? picked(b.findState) as FilterType | undefined : undefined;
    const kindSaid = where === 'note' || where === 'channel' ? undefined : where;
    const tabPool = (input.existing ?? []).filter(f => !tab || tabIdOf(f, input.tabs) === tab.id);
    // 상태로 좁혀 값으로 찾을 것이 없으면 상태를 빼고 다시 찾는다(상태를 잘못 골랐을 때 맞는 필터를 놓치지 않게)
    const inTab = state ? tabPool.filter(f => f.filterType === state) : tabPool;
    const all = (b.removeAll?.noul ?? 0) >= CUT.removeAll;
    // 메모, 채널: 똑같으면 체크, 들어 있기만 하면 체크하지 않은 채로
    const text = where === 'note' ? (f: CompositeFilterElement) => f.filterNote : where === 'channel' ? (f: CompositeFilterElement) => f.filterChannelName ?? '' : undefined;
    if (text) {
        const v = norm(said ?? quotes[0] ?? '');
        if (!v) return [];
        const find = (pool: CompositeFilterElement[]) => {
            const same = pool.filter(f => norm(text(f)) === v);
            const has = pool.filter(f => !same.includes(f) && norm(text(f)).includes(v));
            return [...same.map(f => ({ id: f.id, p: 1 })), ...has.map(f => ({ id: f.id, p: CUT.target / 2 }))];
        };
        const found = find(inTab);
        return found.length || !state ? found : find(tabPool);
    }
    if (said) {
        const cat = kindSaid === 'keyword' ? 'keyword' : 'name';
        vals.push({ cat, value: said });
        // 늘어놓은 값("지누랑 나나양 필터")은 고른 값을 기준으로 낱말마다 묻는다
        const alsos = alsoSpecs(vals, request);
        if (alsos.length) vals.push(...alsoValues(alsos, await ask(Object.fromEntries(alsos.map(x => [x.key, x.spec])), request), vals));
    }
    const badge = wantBadge ? picked(b.badge) ?? runnerUp(b.badge) : undefined;
    const kind = picked(a.kind);

    const isText = (c: AtomicFilterElement) => c.category === 'name' || c.category === 'keyword';
    // 고른 값에 조사나 다른 말이 붙곤 한다("나나양이랑", "광고 빼는"). 값 전체와 낱말마다 끝 조사를 뗀 것으로도 맞춰 본다
    const forms = new Set(vals.flatMap(v => [v.value, bareWord(v.value), ...v.value.split(/\s+/).map(bareWord)]).map(norm));
    const byValue = (pool: CompositeFilterElement[]): Removal[] => {
        const exact = pool.filter(f => f.filters.some(c =>
            (isText(c) && forms.has(norm(c.value)))
            || (c.category === 'badge' && !!badge && badgeShortName(c) === badge)
            || (c.category === 'kind' && !!kind && c.value === kind)));
        if (exact.length) return exact.map(f => ({ id: f.id, p: 1 }));
        return pool.filter(f => f.filters.some(c => isText(c) && vals.some(v => near(v.value, c.value)))).slice(0, MAX_NEAR).map(f => ({ id: f.id, p: CUT.target / 2 }));
    };
    const found = byValue(inTab);
    if (found.length) return found;
    if (state) { const loose = byValue(tabPool); if (loose.length) return loose; }
    // 말한 값이 있는데 없는 필터다("똘복이 필터"). 전부 지우라는 말일 때만 종류로 넘어간다("닉네임 필터 전부"의 "닉네임"을 값으로 고르곤 한다)
    if (vals.length && !all) return [];
    const cats = new Set<string>(kindSaid ? [kindSaid] : []);
    // 탭이나 상태만 말했으면 그 필터 전부. 탭도 상태도 종류도 없으면 고를 것이 없다
    const list = cats.size ? inTab.filter(f => f.filters.some(c => cats.has(c.category))) : tab || state ? inTab : [];
    return list.map(f => ({ id: f.id, p: all || undoable ? 1 : CUT.target / 2 }));
}
