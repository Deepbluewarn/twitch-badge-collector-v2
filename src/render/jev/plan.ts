import { DEFAULT_ARRANGE, DEFAULT_CHZZK_TEMPLATES, PIECES, arrangeOf, buildTemplates, detectLook, movePiece, withArrange, type Arrange, type Piece, type TemplateLook } from '../chzzk-templates';
import { DEFAULT_STYLE, PART_KEYS, PART_SPEC, PRESETS, presetTemplates, sanitizeStyle, templatesToStore, withStyle, type FieldSpec, type FieldValue, type Part, type PartStyle, type TemplateStyle } from '../chzzk-style';
import type { StoredTemplates } from '../template-store';
import { MAX_DETAILS, NO, STYLE_PARTS, STYLE_PROPS, amountOf, hexOf, type ColorName, type StyleDetail, type StyleProp, type StyleTarget } from './questions';
import { deltaOf, fixProps, isAttribute, isExcept, isKept, isKorean, isMissing, isVague, isWhole, listedOrder, namedIn, sidesOf, thanOf } from './words';
import { alphaOf, contrast, fromHsl, inkOn, readableOn, toHsl, withAlpha } from '../color';

/** Jev의 답을 스타일 변경으로 옮긴다. 저장소와 화면을 모르는 순수 함수만 둔다. */

export type StyleAnswers = Record<string, { noul?: number; choice?: string; score?: number; probabilities?: Record<string, number> } | undefined>;

/** 저장된 스타일 한 벌 */
export interface StyleState { style: TemplateStyle; templates: StoredTemplates; custom: 'on' | 'off'; chatTime: 'on' | 'off' }

// ── 1차 답 읽기 ─────────────────────────

/** 답(확률)을 자르는 기준값. 평가(scripts/jev/style-eval.ts, 2026-12-26)로 정했다 */
export const CUT = {
    target: 0.5, prop: 0.5, reset: 0.7, /** 전체를 갈아 끼우므로 더 확실할 때만 */ preset: 0.7, pick: 0.4,
    /** 가장 높은 부분, 항목보다 이만큼 넘게 낮으면 곁다리로 보고 뺀다 */
    targetGap: 0.15, propGap: 0.2,
    /** 부분은 확실한데 항목이 모두 prop에 못 미치면, 가장 높은 항목을 이만큼에서 받는다 */
    propAlone: 0.3,
    /** 문장에 이름이 적힌 부분은 이만큼이면 받는다 */
    named: 0.25,
    /** 배치를 이만큼 확실히 말했으면 전체 분위기가 아니다 */
    layout: 0.75,
};

/** 절 하나가 말한 부분과 항목 */
/** missing: 설정에 없는 것을 말했다 */
export interface ClauseTargets { clause: string; targets: StyleTarget[]; props: StyleProp[]; reset: boolean; missing?: boolean }
/** order: 문장에 나열한 차례 */
export interface StyleTargets { preset?: string; order?: Piece[]; clauses: ClauseTargets[] }

function pick(a: StyleAnswers[string], cut = CUT.pick): string | undefined {
    if (!a?.choice || a.choice === NO) return undefined;
    return (a.probabilities?.[a.choice] ?? 1) >= cut ? a.choice : undefined;
}

/** "더 크게", "조금만 더 진하게"처럼 부분 없이 이어서 하는 말 */
const CONTINUES = /^((아주|조금|좀|약간|살짝|훨씬|많이)만?\s*)?(더|덜)\s/;
/** 세부 부분을 말했으면 그것이 든 부분은 뺀다. "후원 닉네임"은 후원 카드도 일반 닉네임도 아니다 */
const INSIDE: Partial<Record<StyleTarget, StyleTarget[]>> = { cardnick: ['card', 'nick'], amount: ['card'] };
/** 절이 말한 부분. 확률이 기준을 넘는 것 중에서 곁다리를 뺀다. 없으면 빈 배열 */
function targetsOf(p: (t: StyleTarget) => number, clause: string, last: StyleTarget[], reset: boolean, painted: boolean): StyleTarget[] {
    const named = namedIn(clause).filter(t => p(t) >= CUT.named);
    // 이름이 적혀 있으면 그것만 본다. 세부 부분은 이름 없이도 확실하면 받는다("후원 카드에서 쏜 사람")
    let found = (Object.keys(STYLE_PARTS) as StyleTarget[]).filter(t => named.length ? named.includes(t) || (t === 'cardnick' && p(t) >= CUT.target) : p(t) >= CUT.target);
    // 이름을 적지 않은 말풍선은 곁다리다. 본문도 전체와 함께 나오면 전체를 말한 것이다
    if (isKorean(clause) && !named.length) found = found.filter(t => t !== 'bubble' && !(t === 'text' && p('window') >= CUT.target && !last.includes('text')));
    const drop = new Set(found.flatMap(t => INSIDE[t] ?? []));
    // 닉네임을 통째로 되돌릴 때는 효과도 함께
    if (!reset && found.includes('effect') && found.includes('nick')) drop.add(p('effect') >= p('nick') && !painted ? 'nick' : 'effect');
    // "인증 마크 빼줘"는 배지도 꽤 높게 나온다. 둘 다 말했으면 비슷하게 높다
    if (p('verified') - p('badge') > 0.1) drop.add('badge');
    found = found.filter(t => !drop.has(t));
    // "채팅끼리 붙여줘"의 줄은 말풍선도 꽤 높게 나온다
    if (p('line') > p('bubble')) found = found.filter(t => t !== 'bubble');
    if (named.length) return found;
    // "닉네임은 굵게, 크기는 본문과 같게"
    if (last.length && isAttribute(clause) && !found.some(t => t !== 'window' && t !== 'text')) return last;
    // "가린 채팅은 작게, 회색으로"
    const vague = isVague(clause);
    const same = isWhole(clause) ? [] : last.filter(t => t !== 'window' && p(t) >= (vague ? 0.6 : 0.4) && !(vague && (t === 'line' || t === 'text')));
    if (same.length) return painted ? same.map(t => t === 'effect' ? 'nick' : t) : same;
    const top = Math.max(...found.filter(t => t !== 'window').map(p));
    if (found.includes('window') && p('window') > top) {
        return last.length && CONTINUES.test(clause) ? last : ['window'];
    }
    found = found.filter(t => t !== 'window' && p(t) >= top - CUT.targetGap);
    return found.length ? found : last;
}

/** 절이 말한 항목. order는 위치를 옮기는 말이 아니어도 높게 나와 견주지 않는다. 위치는 2차의 답이 가른다 */
function propsOf(p: (x: StyleProp) => number, clause: string, sure: boolean): StyleProp[] {
    const others = STYLE_PROPS.filter(x => x !== 'order');
    const best = others.reduce((a, b) => p(b) > p(a) ? b : a);
    const top = p(best);
    if (top < CUT.prop && p('order') < CUT.prop) return sure && top >= CUT.propAlone ? [best] : [];
    return STYLE_PROPS.filter(x => {
        if (p(x) < CUT.prop) return false;
        // 숨기기나 테두리를 더 분명히 말했으면 "맨 앞 하나만", "왼쪽에만"은 순서가 아니다
        if (x === 'order') return p(x) >= top || p('layout') >= CUT.prop;
        // "두 줄로"는 줄 높이나 간격이 아니고, "모서리 둥글게"는 테두리를 넣으라는 말이 아니다
        if (p('layout') >= CUT.prop && p('layout') >= top - 0.1 && (x === 'space' || x === 'lineheight')) return false;
        if (best === 'rows' && (x === 'space' || x === 'border')) return false;
        if (best === 'radius' && x === 'border' && !/테두리|border/i.test(clause)) return false;
        return p(x) >= top - CUT.propGap;
    });
}

/** recent: 직전 요청이 바꾼 부분. 부분 없이 "더 크게"라고만 하면 여기에 이어 적용한다 */
export function readTargets(clauses: string[], answers: StyleAnswers, recent: StyleTarget[] = []): StyleTargets {
    let preset = pick(answers.preset, CUT.preset);
    let last = recent;
    const listed = listedOrder(clauses);
    let border = false;
    const read = clauses.map((clause, i) => {
        const part = (t: StyleTarget) => answers[`c${i}part_${t}`]?.noul ?? 0;
        const skip = isKept(clause) || isExcept(clause, clauses[i + 1]) || isMissing(clause) || (!!listed && i <= listed.until);
        // "시간 지우지 말고 색만 초록으로", "테두리 두께는 그대로 두고 색만 보라색으로"
        const ofBorder = border && isAttribute(clause);
        border = skip && /테두리/.test(clause);
        if (skip && isAttribute(clauses[i + 1] ?? '')) { const kept = namedIn(clause).filter(t => part(t) >= CUT.named); if (kept.length) last = kept; }
        if (skip) return { clause, targets: ['window' as const], sure: false, reset: false, skip, ofBorder: false, missing: isMissing(clause) };
        const prop = (x: StyleProp) => answers[`c${i}prop_${x}`]?.noul ?? 0;
        // 효과에는 켜고 끄기만 있다. 색이나 배경을 말했으면 닉네임이다
        const painted = Math.max(...(['color', 'bg', 'size', 'weight', 'border', 'radius', 'font'] as const).map(prop)) > Math.max(prop('show'), 0.75);
        const reset = (answers[`c${i}reset`]?.noul ?? 0) >= CUT.reset;
        const targets = targetsOf(part, clause, last, reset, painted);
        last = targets;
        const sure = targets.some(t => t !== 'window' && part(t) >= CUT.target);
        return { clause, targets: targets.length ? targets : ['window' as const], sure, reset, skip, ofBorder, missing: false };
    });
    // "채팅 간격 좁게", 이어 말한 "더 크게"는 전체 분위기가 아니라 그 부분만 바꾸라는 말이다
    // "싹 다 초기화"처럼 전체를 말해도 본문은 높게 나와 부분으로 치지 않는다
    if (clauses.length === 1 && ((read[0].sure && read[0].targets.join() !== 'text') || read[0].skip
        || (recent.length && CONTINUES.test(clauses[0])) || (answers.c0prop_layout?.noul ?? 0) >= CUT.layout)) preset = undefined;
    // 여러 가지를 말했으면 전체 분위기는 더 확실할 때만
    if (clauses.length > 1 && ((answers.preset?.probabilities?.[preset ?? ''] ?? 1) < 0.85 || clauses.some((_, i) => (answers[`c${i}prop_layout`]?.noul ?? 0) >= CUT.layout))) preset = undefined;
    // "빽빽하게" 한마디는 준비된 스타일로 끝난다. 같은 말을 간격으로 한 번 더 바꾸지 않는다
    const done = !!preset && clauses.length === 1;
    const out = read.map(({ clause, targets, sure, reset, skip, ofBorder, missing }, i): ClauseTargets => ({
        clause, targets, reset: reset && !done, ...(missing && { missing }),
        props: reset || done || skip ? [] : ofBorder ? ['border'] : fixProps(clause, targets, propsOf(x => answers[`c${i}prop_${x}`]?.noul ?? 0, clause, sure)),
    }));
    // "본문은 명조체, 닉네임은 프리텐다드로"의 뒤 절은 앞에서 말한 항목을 잇는다
    out.forEach((c, i) => {
        if (i && read[i].sure && !read[i].skip && !c.reset && !done && !c.props.some(p => p !== 'order')) c.props = [...c.props, ...out[i - 1].props.filter(p => p !== 'order' && !c.props.includes(p))];
    });
    return { preset, ...(listed && { order: listed.list }), clauses: out };
}

/** 2차에서 물을 것 */
export const detailsOf = (t: StyleTargets): StyleDetail[] =>
    t.clauses.flatMap((c, i) => c.props.map((p): StyleDetail => [i, p])).slice(0, MAX_DETAILS);

// ── 값 정하기 ─────────────────────────

const HEX: Record<ColorName, string> = {
    red: '#ff5252', orange: '#ff9f43', yellow: '#ffd400', green: '#2ecc71', mint: '#00d2a0', sky: '#4fc3f7', blue: '#4d8dff', navy: '#1f3a8a',
    purple: '#a96bff', pink: '#ff7ab6', brown: '#a1745b', gray: '#9e9e9e', black: '#111111', white: '#ffffff',
};
/** 세기 다섯 단계에 바뀌는 비율과 px. 단계 사이는 이어서 잰다 */
const RATIO = [0.05, 0.1, 0.2, 0.35, 0.6];
const PIXELS = [1, 2, 4, 7, 12];
function along(table: number[], score: number) {
    const x = Math.min(table.length - 1, Math.max(0, score));
    const i = Math.min(table.length - 2, Math.floor(x));
    return table[i] + (table[i + 1] - table[i]) * (x - i);
}
/** 모든 단계 질문에서 2가 "말하지 않았다"다. 그 근처는 말하지 않은 것으로 본다 */
const NEUTRAL = 2;
const lean = (score: number | undefined) => { const d = (score ?? NEUTRAL) - NEUTRAL; return Math.abs(d) < 0.65 ? 0 : d; };

/** 2차 답 중 한 항목의 것 */
interface Detail { go?: string; ref?: Part; deg: number; hue?: string; light: number; sat: number; alpha?: number; side?: string; what?: string; to?: string; clause: string }
function readDetail(a: StyleAnswers, i: number, prop: StyleProp, clause: string): Detail {
    const at = (k: string) => a[`c${i}${prop}_${k}`];
    return {
        go: pick(at('go')), ref: pick(at('ref')) as Part | undefined, deg: at('deg')?.score ?? NEUTRAL, hue: pick(at('hue')),
        light: lean(at('light')?.score), sat: lean(at('sat')?.score), alpha: at('alpha')?.score, side: pick(at('side')), what: pick(at('what')), to: pick(at('to')), clause,
    };
}

type Range = Extract<FieldSpec, { t: 'range' }>;
const rangeOf = (part: Part, field: string) => PART_SPEC[part][field] as Range;

/** 부분의 글자나 그림 크기(px) */
function pxOf(st: TemplateStyle, part: Part): number | undefined {
    const f = PART_SPEC[part].size as Range | undefined;
    if (!f) return undefined;
    return f.unit === '%' ? (st.window.size as number) * (st[part].size as number) / 100 : st[part].size as number;
}

/** 숫자 값 하나. 바꿀 수 없으면 undefined. scale: 지금 값에 비례해 바꾼다(크기), 아니면 px만큼 더하고 뺀다(여백) */
function numberOf(st: TemplateStyle, part: Part, field: string, d: Detail, scale: boolean): number | undefined {
    const f = rangeOf(part, field);
    const cur = st[part][field] as number;
    const base = st.window.size as number;
    const delta = (field === 'size' || field === 'amountSize' || !scale) && d.go !== 'original' ? deltaOf(d.clause) : undefined;
    if (delta) return cur + (delta.unit === f.unit ? delta.n : f.unit === '%' ? delta.n / base * 100 : cur * delta.n / 100);
    const than = field === 'size' && (d.go === 'up' || d.go === 'down') ? thanOf(d.clause) : undefined;
    if (than && than !== part) {
        const px = pxOf(st, than)! * (d.go === 'up' ? 1.15 : 0.85), said = f.unit === '%' ? px / base * 100 : px;
        return d.go === 'up' ? Math.max(cur, said) : Math.min(cur, said);
    }
    switch (d.go) {
        case 'max': return f.max;
        case 'min': return f.min;
        case 'original': return f.def;
        case 'exact': {
            const a = amountOf(d.clause);
            if (!a) return undefined;
            if (a.unit === 'x') return cur * a.n;
            if (f.unit === '×') return a.n > 10 ? a.n / 100 : a.n;
            if (f.unit === '%') return a.unit === '%' ? a.n : a.n / base * 100;
            return a.unit === '%' ? f.def * a.n / 100 : a.n;
        }
        case 'match': {
            if (!d.ref) return undefined;
            if (field !== 'size' && field !== 'amountSize') return st[d.ref][field] as number | undefined;
            const px = pxOf(st, d.ref);
            return px && (f.unit === '%' ? px / base * 100 : px);
        }
        case 'up': case 'down': {
            const sign = d.go === 'up' ? 1 : -1;
            const by = !scale ? along(PIXELS, d.deg) : d.go === 'up' ? cur * along(RATIO, d.deg) : cur - cur / (1 + along(RATIO, d.deg));
            // 아주 조금이라도 눈에 보이게 한 칸은 바뀐다
            return cur + sign * Math.max(f.step, by);
        }
    }
    return undefined;
}

/** 색 이름, 밝기, 선명도를 색 하나로. ''은 정하지 않음(자동). 바꿀 수 없으면 undefined */
function colorOf(d: Detail, cur: string, ref: () => string | undefined): string | undefined {
    if (d.hue === 'original') return '';
    if (d.hue === 'hex') return hexOf(d.clause);
    if (d.hue === 'match') return ref();
    // 말한 색이 없으면 지금 색에서 밝기만 옮긴다. 자동 색은 테마와 사람마다 달라 기준으로 쓸 수 없다
    const from = d.hue === 'keep' || !d.hue ? cur.slice(0, 7) : HEX[d.hue as ColorName];
    if (!from) return undefined;
    // 검정을 "까맣게", 흰색을 "하얗게"라고 해도 그 색 그대로다
    if (d.hue === 'black' && d.light < 0 || d.hue === 'white' && d.light > 0) return from;
    let [h, s, l] = toHsl(from);
    if (s > 0.02 && d.sat < 0) {
        s *= 1 + 0.4 * d.sat;
        // 파스텔은 밝고, 회색빛은 밝기를 두고 색만 뺀다
        if (d.sat > -1.5 && l < 0.8) l += (0.8 - l) * 0.6;
    } else if (s > 0.02 && d.sat > 0) { s += (1 - s) * d.sat; l += (0.55 - l) * 0.6 * d.sat; }
    l = d.light < 0 ? l * (1 + 0.36 * d.light) : l + (1 - l) * 0.4 * d.light;
    return d.sat || d.light ? fromHsl([h, s, l]) : from;
}

/** 배경은 어느 테마에서든 글자가 읽히게 옅게 깐다. 검정, 흰색, 직접 말한 색과 "불투명하게"는 꽉 채운다 */
const SOFT = 0.25;
function bgOf(d: Detail, cur: string, ref: () => string | undefined): string | undefined {
    // 투명도는 어긋나게 나오는 일이 적어 밝기, 선명도(lean)보다 작은 차이도 말한 것으로 본다
    const alphaSaid = Math.abs((d.alpha ?? NEUTRAL) - NEUTRAL) >= 0.4;
    const said = alphaSaid && (d.alpha! < NEUTRAL ? along([0.12, 0.5, 0.5], d.alpha!) : along([0.5, 1], d.alpha! - NEUTRAL));
    const keep = !d.hue || d.hue === 'keep';
    // 배경이 없는데 "더 어둡게"라고만 하면 검정이나 흰색을 옅게 깐다
    const start = keep && !cur ? withAlpha(d.light > 0 ? HEX.white : HEX.black, SOFT) : cur;
    const color = colorOf(keep && !cur ? { ...d, light: 0 } : d, start, ref);
    if (!color) return color;
    const solid = keep ? alphaOf(start) : d.hue === 'match' ? alphaOf(color) : ['black', 'white', 'hex'].includes(d.hue!) ? 1 : SOFT;
    // 비치지 않게 하라는 말은 더 비치게 만들지 않는다
    return withAlpha(color, said ? d.alpha! > NEUTRAL ? Math.max(said, solid) : said : solid);
}

// ── 적용 ─────────────────────────

/** 그 항목이 없는 부분을 말했을 때 실제로 바꿀 곳. 없으면 바꿀 수 없다 */
function fieldOf(target: StyleTarget, field: string): [Part, string] | undefined {
    if (target === 'amount') return ({ size: ['card', 'amountSize'], weight: ['card', 'amountWeight'], color: ['card', 'amountColor'] } as Record<string, [Part, string]>)[field];
    if (target === 'verified' || target === 'effect') return undefined;
    if (target === 'cardnick') return ['nick', field];
    if (field in PART_SPEC[target]) return [target, field];
    const stand: Partial<Record<Part, Part>> = { line: 'window', bubble: 'text' };
    const to = stand[target];
    return to && field in PART_SPEC[to] ? [to, field] : undefined;
}
const WEIGHT: Record<string, number> = { medium: 500, bold: 700, heavy: 800, normal: 400 };

/** 고치는 중인 스타일. did: 바꿀 수 있는 것이 하나라도 있었다, blocked: 직접 고친 HTML이라 배치를 바꾸지 못했다 */
interface Draft { style: TemplateStyle; look: TemplateLook | null; chatTime: 'on' | 'off'; did: boolean; blocked: boolean; colored: Set<Part>; filled: Set<Part> }

function applyProp(s: Draft, target: StyleTarget, prop: StyleProp, d: Detail) {
    const { style } = s;
    const set = (part: Part, field: string, value: FieldValue | undefined) => {
        if (value === undefined) return;
        style[part] = { ...style[part], [field]: value };
        s.did = true;
    };
    const at = fieldOf(target, prop === 'border' ? 'borderWidth' : prop);
    const setLook = (change: (l: TemplateLook) => TemplateLook) => {
        if (s.look) { s.look = change(s.look); s.did = true; } else s.blocked = true;
    };
    const setArrange = (change: (a: Arrange) => Arrange) => setLook(l => withArrange(l, change(arrangeOf(l))));
    const refColor = (field: string) => () => d.ref && fieldOf(d.ref, field) ? style[d.ref][field] as string : undefined;

    switch (prop) {
        case 'size': if (at) set(at[0], at[1], numberOf(style, at[0], at[1], d, true)); return;
        case 'lineheight': set('window', 'lineHeight', numberOf(style, 'window', 'lineHeight', d, true)); return;
        case 'radius': if (at) set(at[0], at[1], numberOf(style, at[0], at[1], d, false)); return;
        case 'space': {
            if (target === 'line' || target === 'window') { set('line', 'gap', numberOf(style, 'line', 'gap', d, false)); return; }
            const part = fieldOf(target, 'padX')?.[0];
            if (!part) return;
            const side = sidesOf(d.clause);
            if (side.x) set(part, 'padX', numberOf(style, part, 'padX', d, false));
            // 위아래는 좌우의 절반만. 줄이 한꺼번에 벌어지지 않게
            if (side.y) set(part, 'padY', numberOf(style, part, 'padY', { ...d, deg: Math.max(0, d.deg - 1) }, false));
            return;
        }
        case 'weight': if (at && d.go) set(at[0], at[1], d.go === 'original' ? PART_SPEC[at[0]][at[1]].def : d.go === 'match' ? d.ref && style[d.ref].weight : WEIGHT[d.go]); return;
        case 'italic': if (at && d.go) set(at[0], at[1], d.go === 'on'); return;
        case 'font': if (at && d.go) set(at[0], at[1], d.go === 'original' ? PART_SPEC[at[0]].font.def : d.go); return;
        case 'color': {
            if (!at) return;
            const c = colorOf(d, style[at[0]][at[1]] as string, refColor('color'));
            // 글자색에는 투명도를 두지 않는다
            set(at[0], at[1], c?.slice(0, 7));
            if (c && d.hue !== 'hex' && at[1] === 'color') s.colored.add(at[0]);
            return;
        }
        case 'bg': {
            if (!at) return;
            set(at[0], at[1], bgOf(d, style[at[0]].bg as string, refColor('bg')));
            s.filled.add(at[0]);
            return;
        }
        case 'border': {
            if (!at || !(d.go || d.hue || d.side)) return;
            const part = at[0];
            const width = style[part].borderWidth as number;
            const said = amountOf(d.clause);
            const go = d.go === 'on' && /두껍|두꺼|굵/.test(d.clause) ? 'thick' : d.go;
            // "왼쪽에만 남겨줘"는 없애라는 말이 아니다
            const off = d.go === 'off' && (!d.side || d.side === 'all');
            set(part, 'borderWidth', off ? 0 : said?.unit === 'px' ? said.n : go === 'thick' ? width + 1 + (width ? 0 : 1) : d.go === 'thin' ? Math.max(1, width - 1) : Math.max(1, width));
            if (off) return;
            if (d.hue) set(part, 'borderColor', colorOf(d, style[part].borderColor as string, refColor('borderColor')) || PART_SPEC[part].borderColor.def);
            if (d.side) set(part, 'borderSide', d.side);
            return;
        }
        case 'show': {
            if (!d.go) return;
            const hide = d.go === 'hide';
            if (target === 'badge') {
                if (d.go === 'first' || /하나만|첫\s*(번째)?/.test(d.clause)) { set('badge', 'firstOnly', true); set('badge', 'hide', false); return; }
                set('badge', 'hide', hide);
                if (!hide) set('badge', 'firstOnly', false);
                // 예전 방식(배지 없는 템플릿)이면 틀에도 배지를 되살린다
                if (!hide && s.look && !s.look.badges) setLook(l => ({ ...l, badges: true }));
            } else if (target === 'nick' || target === 'emoji' || target === 'card') set(target, 'hide', hide);
            else if (target === 'cardnick') set('card', 'nick', !hide);
            else if (target === 'verified') set('badge', 'verified', !hide);
            else if (target === 'effect') set('nick', 'effects', !hide);
            else if (target === 'time') { s.chatTime = hide ? 'off' : 'on'; s.did = true; }
            else if (target === 'hidden') set('hidden', 'mode', hide ? 'hide' : 'dim');
            else if (target === 'bubble') setLook(l => ({ ...l, layout: hide ? 'inline' : 'bubble' }));
            return;
        }
        case 'layout': if (d.go) setLook(l => ({ ...l, layout: d.go as TemplateLook['layout'] })); return;
        case 'colon': if (d.go) setArrange(a => ({ ...a, colon: d.go === 'on' })); return;
        case 'rows': {
            if (!d.go) return;
            const [what, v] = d.go.split('_');
            set('line', what, what === 'marker' ? v : v === 'on');
            return;
        }
        case 'order': {
            if (d.to === 'original') { setArrange(() => DEFAULT_ARRANGE); return; }
            const what = (d.what ?? PIECES.find(p => p === target)) as Piece | undefined;
            if (!what || !d.to) return;
            const [side, to] = d.to.split('_') as ['first' | 'last' | 'above' | 'below' | 'before' | 'after', Piece | undefined];
            setArrange(a => side === 'first' || side === 'last' || what === 'text' && !to
                ? movePiece(a, what, side === 'first' || side === 'above' ? 'before' : 'after')
                : movePiece(a, what, side === 'before' || side === 'above' ? 'before' : 'after', to ?? 'text'));
            if (side === 'above' || side === 'below') setLook(l => l.layout === 'inline' ? { ...l, layout: 'stacked' } : l);
            // 옮긴 것은 보여야 한다
            if (what === 'time') s.chatTime = 'on';
            if (what === 'badge' || what === 'nick') set(what, 'hide', false);
            return;
        }
    }
}

/** 꽉 찬 배경을 깔았는데 글자가 묻히면 글자색을 맞춘다. 닉네임은 사람마다 색이 달라 두고, 말풍선은 styleCss가 맞춘다 */
function keepReadable(s: Draft) {
    for (const part of new Set([...s.filled, ...s.colored])) {
        const bg = s.style[part].bg as string;
        const own = part === 'line' ? 'window' : part;
        if (!bg || alphaOf(bg) < 0.6 || !('color' in PART_SPEC[own])) continue;
        const color = (s.style[own].color || s.style.window.color) as string;
        if (color ? contrast(color, bg) >= 3 : own === 'nick') continue;
        s.style[own] = { ...s.style[own], color: color && s.colored.has(own) ? readableOn(color, bg) : inkOn(bg) };
    }
}

export type ApplyResult =
    /** targets: 바꾼 부분. 다음 요청이 "더 크게"라고만 하면 여기에 잇는다 */
    | { ok: true; state: StyleState; targets: StyleTarget[] }
    /** html: 직접 고친 HTML이라 배치를 바꿀 수 없다, same: 이미 그 상태, unclear: 바꿀 것을 못 찾았다, cannot: 알아들었지만 없는 설정이다 */
    | { ok: false; why: 'html' | 'same' | 'unclear' | 'cannot' };

export const sameState = (a: StyleState, b: StyleState) => {
    const key = (s: StyleState) => JSON.stringify([sanitizeStyle(s.style), Object.entries(s.templates).sort(), s.custom, s.chatTime]);
    return key(a) === key(b);
};

/** answers: 2차 답. 1차에서 말한 항목이 없으면 비어 있다 */
export function applyPlan(plan: StyleTargets, answers: StyleAnswers, before: StyleState): ApplyResult {
    const asked = plan.clauses.filter(c => c.reset || c.props.length);
    if (!plan.preset && !plan.order && !asked.length) return { ok: false, why: plan.clauses.some(c => c.missing) ? 'cannot' : 'unclear' };
    const s: Draft = {
        style: structuredClone(before.style), look: detectLook({ ...DEFAULT_CHZZK_TEMPLATES, ...before.templates }), chatTime: before.chatTime,
        did: false, blocked: false, colored: new Set(), filled: new Set(),
    };
    const preset = PRESETS.find(p => p.id === plan.preset);
    if (preset) {
        // 직접 고친 HTML은 덮지 않는다
        if (!s.look) return { ok: false, why: 'html' };
        s.style = withStyle(DEFAULT_STYLE, preset.style);
        s.look = detectLook({ ...DEFAULT_CHZZK_TEMPLATES, ...presetTemplates(preset) });
        s.did = true;
    }
    if (plan.order) {
        const list = [...plan.order];
        if (s.look) { s.look = withArrange(s.look, { ...arrangeOf(s.look), seq: arrangeOf(s.look).seq.map(p => plan.order!.includes(p) ? list.shift()! : p) }); s.did = true; } else s.blocked = true;
    }
    // 앞에서 불만을 말하고 뒤에서 값을 말하면 뒤의 것만: "너무 다닥다닥해요. 간격을 세 배로"
    const keyOf = (c: ClauseTargets, t: StyleTarget, prop: StyleProp) => `${t} ${prop} ${prop === 'space' ? Object.values(sidesOf(c.clause)) : ''}`;
    const later = (i: number, t: StyleTarget, prop: StyleProp) => plan.clauses.slice(i + 1).some(c => c.props.includes(prop) && c.targets.includes(t) && keyOf(c, t, prop) === keyOf(plan.clauses[i], t, prop));
    plan.clauses.forEach((c, i) => {
        if (c.reset) for (const t of c.targets) resetTarget(s, t);
        for (const prop of c.props) {
            const d = readDetail(answers, i, prop, c.clause);
            // 배치, 순서처럼 부분과 상관없는 항목은 한 번만
            const once = ['layout', 'order', 'colon', 'rows', 'lineheight'].includes(prop);
            for (const t of once ? c.targets.slice(0, 1) : c.targets) if (!['size', 'space', 'lineheight', 'radius'].includes(prop) || !later(i, t, prop)) applyProp(s, t, prop, d);
        }
        // 말풍선 배치가 아니면 말풍선 설정은 보이지 않는다
        if (c.targets.includes('bubble') && c.props.length && !c.props.some(p => p === 'layout' || p === 'show') && s.look && s.look.layout !== 'bubble') {
            s.look = { ...s.look, layout: 'bubble' };
        }
    });
    if (!s.did) return { ok: false, why: s.blocked ? 'html' : 'cannot' };
    keepReadable(s);
    const state: StyleState = {
        style: sanitizeStyle(s.style), templates: s.look ? templatesToStore(buildTemplates(s.look)) : before.templates, custom: 'on', chatTime: s.chatTime,
    };
    // 스타일이 꺼져 있었으면 고른 값이 지금과 같아도 켜는 것이 변경이다
    if (sameState(state, before)) return { ok: false, why: s.blocked ? 'html' : 'same' };
    return { ok: true, state, targets: [...new Set(asked.flatMap(c => c.targets))] };
}

function resetTarget(s: Draft, t: StyleTarget) {
    const only = (part: Part, fields: string[]) => {
        s.style[part] = { ...s.style[part], ...Object.fromEntries(fields.map(f => [f, DEFAULT_STYLE[part][f]])) };
    };
    if (t === 'amount') only('card', ['amountSize', 'amountWeight', 'amountColor']);
    else if (t === 'cardnick') only('card', ['nick']);
    else if (t === 'verified') only('badge', ['verified']);
    else if (t === 'effect') only('nick', ['effects']);
    else s.style[t] = { ...DEFAULT_STYLE[t] };
    s.did = true;
}

// ── 되돌리기 ─────────────────────────

export interface Change { before: StyleState; after: StyleState }

/**
 * AI가 바꾼 항목만 되돌린다. 그 뒤에 직접 바꾼 항목은 남긴다.
 * 스타일을 켠 것이 AI였어도, 직접 바꾼 것이 남아 있으면 끄지 않는다(끄면 그것까지 보이지 않는다).
 */
export function undoChange(now: StyleState, { before, after }: Change): StyleState {
    const back = <T,>(n: T, b: T, a: T): T => JSON.stringify(n) === JSON.stringify(a) ? b : n;
    const style = Object.fromEntries(PART_KEYS.map(p => [p, Object.fromEntries(Object.keys(PART_SPEC[p]).map(f =>
        [f, back(now.style[p][f], before.style[p][f], after.style[p][f])])) as PartStyle])) as TemplateStyle;
    const state: StyleState = { style, templates: back(now.templates, before.templates, after.templates), chatTime: back(now.chatTime, before.chatTime, after.chatTime), custom: now.custom };
    const clean = sameState({ ...state, custom: before.custom }, before);
    return { ...state, custom: clean ? back(now.custom, before.custom, after.custom) : now.custom };
}
