/**
 * 'AI로 만들기'(#53 영역 5)의 Jev 질문 사전. 확장과 중계 서버가 같은 파일을 쓴다.
 * 사이트 리포(badgecollector-site) lib/filter-jev-questions.ts에 그대로 복사한다. 바꾸면 거기도 같이.
 * 그래서 이 파일은 다른 모듈을 가져오지 않는다.
 *
 * Jev는 값을 만들지 않고 보기 중에서 고르기만 한다. 어떤 질문을 몇 차에 물을지는 확장(plan.ts)이 정하고,
 * 지시문과 보기는 이 파일이 질문 종류(spec)와 문맥으로 만든다. 중계 서버는 확장이 보낸 spec을 이 파일로 다시 만들어
 * 붙이므로, 서버를 거쳐 다른 질문을 보낼 수 없다. 값이 문맥에 맞지 않으면(목록에 없는 배지, 문장에 없는 글자) 던진다.
 */

/** "없다"를 뜻하는 보기 */
export const NO = '__none';

export interface JevBadge { name: string; group: string; condition?: string }

export interface JevContext {
    /** 사용자 문장 */
    request: string;
    /** 치지직 배지 목록. 트위치는 비어 있다 */
    badges: JevBadge[];
    /** 이 플랫폼의 채팅 종류 */
    kinds: string[];
    /** 수집 창 탭 이름. 탭이 하나면 비운다 */
    tabs: string[];
}

export type Polarity = 'badge' | 'name' | 'keyword' | 'kind';

export type QuestionSpec =
    | { t: 'split'; at: number }
    | { t: 'action' }
    | { t: 'hasBadge' }
    | { t: 'twoBadges' }
    | { t: 'badgeJoin' }
    | { t: 'hasKeyword' }
    | { t: 'hasName' }
    | { t: 'hasChannel' }
    | { t: 'quote'; value: string }
    | { t: 'keyword' }
    | { t: 'name' }
    | { t: 'channelName' }
    | { t: 'kind' }
    | { t: 'kindAlso'; kind: string; badge: string }
    | { t: 'tab' }
    | { t: 'badge'; except?: string }
    | { t: 'pol'; cat: Polarity; value: string };

export interface JevQuestion { type: 'noul' | 'choice'; instructions: string; criteria?: Record<string, string> }

export const MAX_REQUEST = 200;
export const MAX_TABS = 20;
export const MAX_TAB_NAME = 30;
/** 한 번에 보낼 수 있는 질문 수. 1차가 가장 많다(6 + 따옴표 4 + 채널 2, 따옴표가 없으면 따옴표 대신 낱말 2) */
export const MAX_QUESTIONS = 12;

const INTRO = '사용자가 채팅 수집 필터를 말로 설명했다(`request`).';

/** 배지 이름 대신 흔히 부르는 말. 배지 목록에 없는 상식이라 붙여 준다 */
const ALIAS: Record<string, string> = { '채널 관리자': '매니저, 관리자로 부름', '스트리머': '방송인, 방장으로 부름' };

const KIND_TEXT: Record<string, string> = {
    donation: '후원(치즈) 채팅',
    subscription: '구독 알림 채팅(구독, 구독 선물)',
    bits: '비트 응원 채팅',
    emote_only: '이모티콘만 있는 채팅',
};

/** 따옴표 안 값 하나당 묻는다(1차 질문 수 한도) */
export const MAX_QUOTES = 4;

/** 따옴표 안 글. 따옴표가 있으면 키워드, 닉네임, 채널 값은 이것만 쓴다(정확한 길) */
export function quoted(text: string): string[] {
    const out = new Set<string>();
    for (const m of text.matchAll(/['"“‘「]([^'"”’」]+)['"”’」]/g)) if (m[1].trim()) out.add(m[1].trim());
    return [...out].slice(0, MAX_QUOTES);
}

const JOSA = /(이라는|라는|이랑|에서|으로|이면|인데|이나|은|는|이|가|을|를|에|의|도|만|로|랑|과|와|인|나)$/;

/**
 * 따옴표가 없을 때의 값 보기: 1에서 3 낱말 묶음과 끝 조사를 뗀 것. Jev가 이 중에서 고른다.
 * 조금 틀린 값("들어간"이 붙는 등)은 폼에서 고치게 두고 예외 규칙은 두지 않는다(12-06)
 */
export function spans(text: string): string[] {
    const out = new Set<string>();
    const words = text.replace(/['"“”‘’「」,.!?]/g, ' ').split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) for (let n = 1; n <= 3 && i + n <= words.length; n++) {
        const s = words.slice(i, i + n).join(' ');
        out.add(s);
        const bare = s.replace(JOSA, '');
        if (bare) out.add(bare);
    }
    return [...out];
}

const spanCriteria = (list: string[]) => ({ ...Object.fromEntries(list.map(s => [s, `「${s}」`])), [NO]: '없다' });

const MAX_CUTS = 6;

/**
 * 문장을 필터 여럿으로 자를 수 있는 자리(글자 위치). 쉼표, 마침표, 줄바꿈, "그리고" 앞, "~고 " 뒤.
 * 자를지는 Jev가 정한다("스트리머는 빼고 매니저만"의 "빼고" 뒤는 자르지 않아야 한다). 양쪽이 두 글자 이상인 자리만.
 */
export function cutPoints(text: string): number[] {
    const at = new Set<number>();
    // "'A', 'B'"처럼 따옴표 값 사이 쉼표는 값을 늘어놓은 것이라 자르지 않는다
    for (const m of text.matchAll(/[,，.。;\n]/g)) if (!/['"”’」][,，]\s*['"“‘「]/.test(text.slice(m.index! - 1, m.index! + 4))) at.add(m.index! + 1);
    for (const m of text.matchAll(/\s(그리고|또|근데|그런데|하지만|대신)\s/g)) at.add(m.index!);
    // "모아보고 싶어", "보고 있어"의 ~고는 잇는 말이 아니다
    for (const m of text.matchAll(/\S고(?=\s(?!싶|있|계|말|나서))/g)) at.add(m.index! + 2);
    // "모으고," 처럼 붙은 자리는 뒤의 것 하나만
    const sorted = [...at].filter(i => text.slice(0, i).trim().length >= 2 && text.slice(i).trim().length >= 2).sort((a, b) => a - b);
    return sorted.filter((i, k) => !(sorted[k + 1] !== undefined && sorted[k + 1] - i <= 3)).slice(0, MAX_CUTS);
}

function badgeCriteria(ctx: JevContext, except?: string) {
    return {
        ...Object.fromEntries(ctx.badges.filter(b => b.name !== except).map(b => [b.name,
            `「${b.name}」 (${b.group} 배지${b.condition ? `, ${b.condition}` : ''}${ALIAS[b.name] ? `, 흔히 ${ALIAS[b.name]}` : ''})`])),
        [NO]: except ? '다른 배지는 말하지 않았다' : '어느 배지와도 관계없다',
    };
}

function fail(why: string): never { throw new Error(`jev question: ${why}`); }

/** 문맥이 받아들일 만한지. 중계 서버가 확장이 보낸 문맥을 받을 때 쓴다 */
export function checkContext(ctx: JevContext) {
    if (!ctx.request.trim() || ctx.request.length > MAX_REQUEST) fail('request');
    if (ctx.tabs.length > MAX_TABS || ctx.tabs.some(t => !t || t.length > MAX_TAB_NAME)) fail('tabs');
    if (ctx.kinds.some(k => !(k in KIND_TEXT))) fail('kinds');
}

export function buildQuestion(spec: QuestionSpec, ctx: JevContext): JevQuestion {
    switch (spec.t) {
        case 'split': {
            if (!cutPoints(ctx.request).includes(spec.at)) fail('split');
            const marked = `${ctx.request.slice(0, spec.at)}⟦|⟧${ctx.request.slice(spec.at)}`;
            return {
                type: 'noul',
                instructions: `${INTRO} 요청에 필터를 여러 개 만들어 달라는 말이 들어 있을 수 있다. 아래 문장에서 ⟦|⟧ 앞과 뒤가 서로 다른 필터(따로 모으거나 빼는 채팅)를 말하는가? `
                    + `한 필터의 조건을 이어 말한 것이면 아니다. 예: "스트리머는 빼고 매니저만"은 매니저이면서 스트리머가 아닌 사람을 모으는 필터 하나, `
                    + `"매니저 채팅은 모으고 ㅋㅋ 들어간 채팅은 빼"는 필터 둘. 문장: "${marked}"`,
            };
        }
        case 'action':
            return {
                type: 'choice',
                instructions: `${INTRO} 조건에 맞는 채팅을 어떻게 하려는가?`,
                criteria: {
                    collect: '조건에 맞는 채팅을 수집 창에 모은다 (…만 보기, 모아줘, 보고 싶어)',
                    exclude: '조건에 맞는 채팅을 수집 창에 들어오지 못하게 뺀다 (빼줘, 안 보이게, 무시)',
                    edit: '이미 있는 필터를 고치거나 끄거나 지우려는 요청이다 ("ㅋㅋ 필터 지워줘", "매니저 필터를 제외로 바꿔줘"). 채팅을 빼 달라는 요청("ㅋㅋ 빼줘")은 해당하지 않는다',
                    none: '채팅 필터와 관계없는 요청이다 (화면 위치나 크기 같은 설정, 질문, 잡담). "매니저 채팅", "후원 3위 배지"처럼 이름만 말해도 그 채팅을 모으려는 뜻이다',
                },
            };
        case 'hasBadge':
            if (!ctx.badges.length) fail('no badges');
            return { type: 'noul', instructions: `${INTRO} 요청에 채팅 작성자의 배지(역할, 스트리머, 매니저, 후원 순위, 구독 선물, 치트키, 업적, 인증 마크 등) 조건이 있는가? 채팅 종류(후원 채팅, 구독 알림 등)와 필터를 적용할 방송 채널은 배지가 아니다.` };
        case 'twoBadges':
            if (!ctx.badges.length) fail('no badges');
            return { type: 'noul', instructions: `${INTRO} 요청이 서로 다른 배지나 역할을 두 가지 이상 말하는가?` };
        case 'badgeJoin':
            if (!ctx.badges.length) fail('no badges');
            return {
                type: 'choice',
                instructions: `${INTRO} 요청이 배지나 역할을 둘 이상 말했다면, 그중 하나라도 가진 사람인가, 모두 가진 사람인가?`,
                criteria: { any: '하나라도 가진 사람 (A와 B 채팅, A나 B)', all: '모두 가진 사람 (A이면서 B, 둘 다인 사람)' },
            };
        case 'hasKeyword':
            return { type: 'noul', instructions: `${INTRO} 요청에 "채팅 본문에 어떤 글자가 들어 있는지"를 보는 조건이 있는가? 배지, 역할 같은 작성자 조건과 채팅 종류(후원, 구독 알림, 이모티콘만 있는 채팅 등)는 해당하지 않는다.` };
        case 'hasChannel':
            return { type: 'noul', instructions: `${INTRO} 요청이 필터를 특정 방송 채널에서만 쓰라고 말하는가?` };
        case 'hasName':
            return { type: 'noul', instructions: `${INTRO} 요청에 특정 닉네임이나 아이디를 가진 작성자를 가리키는 조건이 있는가? 매니저, 스트리머 같은 역할 이름은 닉네임이 아니다.` };
        case 'quote':
            if (!quoted(ctx.request).includes(spec.value)) fail('quote');
            return {
                type: 'choice',
                instructions: `${INTRO} 요청에서 따옴표로 감싼 「${spec.value}」는 무엇을 가리키는가?`,
                criteria: { keyword: '채팅 본문에 들어 있는 글자', name: '채팅 작성자의 닉네임이나 아이디', channel: '필터를 적용할 방송 채널', [NO]: '어느 것도 아니다' },
            };
        case 'keyword':
            return { type: 'choice', instructions: `${INTRO} 채팅 본문에 들어 있는지 볼 글자(키워드)는 아래 중 어느 것인가? 조사나 설명하는 말 없이 값만 고른다.`, criteria: spanCriteria(spans(ctx.request)) };
        case 'name':
            return { type: 'choice', instructions: `${INTRO} 조건으로 말한 작성자 닉네임이나 아이디는 아래 중 어느 것인가? 역할 이름은 닉네임이 아니다. 조사나 설명하는 말 없이 값만 고른다.`, criteria: spanCriteria(spans(ctx.request)) };
        case 'channelName':
            return { type: 'choice', instructions: `${INTRO} 필터를 적용할 방송 채널 이름은 아래 중 어느 것인가? "채널", "방송" 같은 말과 조사 없이 이름만 고른다.`, criteria: spanCriteria(spans(ctx.request)) };
        case 'kind':
            return {
                type: 'choice',
                instructions: `${INTRO} 요청이 채팅의 종류(후원, 구독 알림 등)를 조건으로 말하는가? 말했다면 어느 종류인가? 배지 이름에 들어간 낱말(후원 순위, 구독 선물 배지)은 채팅 종류가 아니다.`,
                criteria: { ...Object.fromEntries(ctx.kinds.map(k => [k, KIND_TEXT[k]])), [NO]: '채팅 종류 조건이 없다' },
            };
        case 'kindAlso':
            if (!ctx.kinds.includes(spec.kind) || !ctx.badges.some(b => b.name === spec.badge)) fail('kindAlso');
            return {
                type: 'noul',
                instructions: `${INTRO} 요청은 「${spec.badge}」 배지 조건을 말했다. 그와 별개로 ${KIND_TEXT[spec.kind]}만 보겠다는 조건도 말하는가? `
                    + `배지를 설명하려고 쓴 말(후원 1등, 구독권 선물한 팬, 첫 후원한 사람)은 해당하지 않는다.`,
            };
        case 'tab':
            if (ctx.tabs.length < 2) fail('tabs');
            return {
                type: 'choice',
                instructions: `${INTRO} 수집 창은 탭으로 나뉜다. 요청이 필터를 넣을 탭을 말하는가? 말했다면 어느 탭인가?`,
                criteria: { ...Object.fromEntries(ctx.tabs.map((name, i) => [`t${i}`, `「${name}」 탭`])), [NO]: '탭을 말하지 않았다' },
            };
        case 'badge':
            if (!ctx.badges.length) fail('no badges');
            if (spec.except !== undefined && !ctx.badges.some(b => b.name === spec.except)) fail('badge');
            return {
                type: 'choice',
                instructions: spec.except
                    ? `${INTRO} 요청이 「${spec.except}」 배지 말고 또 다른 배지 조건을 말하는가? 말했다면 어느 배지인가?`
                    : `${INTRO} 요청이 작성자 조건으로 언급한 치지직 배지는 어느 것인가? 그 배지를 가진 사람이든 없는 사람이든 언급했으면 고른다. 스트리머, 매니저 같은 역할도 배지로 구분한다. 여러 개면 먼저 말한 것.`,
                criteria: badgeCriteria(ctx, spec.except),
            };
        case 'pol': {
            const { cat, value } = spec;
            const ok = cat === 'badge' ? ctx.badges.some(b => b.name === value)
                : cat === 'kind' ? ctx.kinds.includes(value)
                : quoted(ctx.request).includes(value) || spans(ctx.request).includes(value);
            if (!ok) fail('pol');
            const what = cat === 'badge' ? `「${value}」 배지` : cat === 'name' ? `닉네임 「${value}」` : cat === 'kind' ? KIND_TEXT[value] : `「${value}」라는 글자`;
            return {
                type: 'choice',
                instructions: `${INTRO} 이 요청의 ${what} 조건은 어떤 채팅을 가리키는가? 그 채팅을 모으려는지 빼려는지는 따지지 않는다. `
                    + `대부분은 가진 쪽이다: "매니저 채팅", "매니저 채팅은 빼줘", "1등 배지 단 사람"은 모두 가진 사람. `
                    + `"매니저 말고 다 모아", "스트리머는 빼고 매니저만"의 스트리머처럼 그것만 제외한 나머지를 말할 때만 없는 사람.`,
                criteria: cat === 'badge' ? { has: '그 배지를 가진 사람', lacks: '그 배지가 없는 사람' }
                    : cat === 'name' ? { has: '그 닉네임인 사람', lacks: '그 닉네임이 아닌 사람' }
                    : cat === 'kind' ? { has: '그 종류의 채팅', lacks: '그 종류가 아닌 채팅' }
                    : { has: '그 글자가 들어 있는 채팅', lacks: '그 글자가 없는 채팅' },
            };
        }
        default:
            return fail('type');
    }
}

/** 질문 묶음 하나. 키는 답을 찾을 이름(영문, 숫자) */
export function buildQuestions(specs: Record<string, QuestionSpec>, ctx: JevContext): Record<string, JevQuestion> {
    const keys = Object.keys(specs);
    if (!keys.length || keys.length > MAX_QUESTIONS || keys.some(k => !/^[a-z0-9]{1,16}$/i.test(k))) fail('keys');
    return Object.fromEntries(keys.map(k => [k, buildQuestion(specs[k], ctx)]));
}
