/**
 * 'AI로 스타일 변경'(notes #74)의 Jev 질문 사전. 확장과 중계 서버가 같은 파일을 쓴다.
 * 사이트 리포(badgecollector-site) lib/style-jev-questions.ts에 그대로 복사한다. 바꾸면 거기도 같이.
 * 그래서 이 파일은 다른 모듈을 가져오지 않는다.
 *
 * Jev는 보기 중에서 고르거나 정도를 매기기만 한다. 문장을 절로 나누는 일(clausesOf)과 값을 정하는 일(plan.ts)은 코드가 한다.
 *   1차(firstQuestions): 절마다 어느 부분의 어느 항목을 말했나
 *   2차(detailQuestions): 1차에서 말한 항목만. 방향, 세기, 색상, 밝기, 선명도, 위치
 * 지금 스타일 값은 보내지 않는다.
 */

export const NO = '__none';
export const MAX_STYLE_REQUEST = 200;
export const MAX_CLAUSES = 4;
/** 2차에서 물을 수 있는 (절, 항목) 수. 토큰이 끝없이 늘지 않게 */
export const MAX_DETAILS = 12;

/** 스타일의 부분(PART_SPEC) 열 가지와, 그 안의 세부 부분 네 가지(amount, cardnick, verified, effect) */
export const STYLE_PARTS = {
    window: '채팅 전체, 글자 전체, 수집 창 전체. 부분을 말하지 않고 「글자 크게」, 「배경 검게」라고만 한 것도 해당한다',
    line: '채팅 줄과 줄 사이 (줄 간격, 줄 배경, 구분선)',
    time: '채팅 시각 (시간 표시)',
    badge: '배지',
    verified: '인증 마크 (닉네임 옆 체크 표시)',
    nick: '닉네임 (이름, 아이디)',
    effect: '닉네임 효과 (그라데이션, 형광펜 같은 꾸미기)',
    text: '채팅 본문 (내용, 메시지)',
    emoji: '이모티콘',
    bubble: '말풍선',
    card: '후원, 구독 알림 카드',
    cardnick: '후원, 구독 알림 카드 안의 닉네임',
    amount: '후원 금액, 구독 개월 수',
    hidden: '클린봇이나 운영자가 가린 채팅',
} as const;
export type StyleTarget = keyof typeof STYLE_PARTS;

export const COLORS = {
    red: '빨간색', orange: '주황색', yellow: '노란색', green: '초록색', mint: '민트색, 청록색', sky: '하늘색', blue: '파란색', navy: '남색',
    purple: '보라색', pink: '분홍색', brown: '갈색', gray: '회색', black: '검은색', white: '흰색',
} as const;
export type ColorName = keyof typeof COLORS;

type Text = string | { [key: string]: Text };
export interface StyleQuestion { type: 'noul' | 'choice' | 'score'; instructions: Text; criteria?: Record<string, Text> | string[] }

const HEX = /#[0-9a-f]{6}\b/i;
const AMOUNT = /(\d{1,3}(?:\.\d)?)\s*(px|픽셀|pt|포인트|%|퍼센트|프로|배)?/i;
export const hexOf = (clause: string) => clause.match(HEX)?.[0].toLowerCase();
/** px: 말한 크기 그대로, %: 기본 대비, x: 지금의 몇 배 */
export function amountOf(clause: string): { n: number; unit: 'px' | '%' | 'x' } | undefined {
    const rest = clause.replace(HEX, ' ');
    if (/절반|반으로/.test(rest)) return { n: 0.5, unit: 'x' };
    if (/두\s*배/.test(rest)) return { n: 2, unit: 'x' };
    if (/세\s*배/.test(rest)) return { n: 3, unit: 'x' };
    const m = rest.match(AMOUNT);
    if (!m) return undefined;
    if (m[2] === '배') return { n: Number(m[1]), unit: 'x' };
    return { n: Number(m[1]), unit: /^(%|퍼센트|프로)$/.test(m[2] ?? '') ? '%' : 'px' };
}
/** "본문이랑 같은 크기로"처럼 다른 부분에 맞추는 말이 있나 */
const matches = (clause: string) => /같은|같게|똑같|맞춰|맞추|만큼|통일/.test(clause);

/**
 * 문장을 절로 나눈다: 쉼표, 마침표, 줄바꿈, "그리고", "~고 " 뒤.
 * "닉네임하고 본문"의 "하고"는 잇는 조사라 나누지 않는다("크게 하고"는 나눈다).
 */
export function clausesOf(request: string): string[] {
    return request
        .replace(/(\s하고|[^\s하]고|하되)\s+(?!싶|있|계|말)/g, '$1\n')
        // 쉼표 없이 이은 말: "닉은 핑크 시간은 파랑"
        .replace(/([은는]\s[^,.\n]*?\S)\s+(?=(닉|이름|시간|시각|[배뱃]지|본문|내용|이모|말풍선|배경|글자|글씨)[가-힣]{0,3}[은는]\s)/g, '$1\n')
        // "배지 24px 이모티콘 40px"
        .replace(/(\d(?:px|픽셀|%|퍼센트)|#[0-9a-f]{6})\s+(?=(닉|이름|시간|시각|[배뱃]지|본문|내용|이모|말풍선|배경|글자|글씨))/gi, '$1\n')
        .replace(/\s(그리고|and)\s/gi, '\n')
        .split(/[,，。;\n]|\.(?!\d)/)
        .map(s => s.trim()).filter(Boolean);
}

/** 1차: 절이 이 항목을 말하는가 */
const PROPS = {
    size: '크기. 글자, 그림, 금액을 크게 하거나 작게 하는 것',
    weight: '글자의 굵기',
    italic: '글자의 기울임',
    color: '글자의 색. 배경색이나 테두리 색은 글자색이 아니다',
    bg: '배경의 색이나 투명한 정도. 말풍선이나 카드의 색도 해당한다. 글자색이나 테두리 색은 배경색이 아니다',
    border: '테두리',
    radius: '모서리의 둥근 정도',
    space: '간격이나 여백',
    lineheight: '한 채팅이 여러 줄일 때 글줄의 높이. 채팅과 채팅 사이의 간격은 아니다',
    font: '글꼴의 종류',
    show: '무엇을 숨기거나 없애는 것, 또는 보이게 하거나 표시하는 것. 배경이나 테두리를 없애는 것은 아니다',
    layout: '닉네임과 본문을 한 줄, 두 줄, 말풍선 중 무엇으로 놓을지',
    order: '시각, 배지, 닉네임, 본문을 놓는 순서나 위치',
    colon: '닉네임 뒤의 콜론(:), 쌍점, 땡땡',
    rows: '채팅 줄을 구별하는 구분선, 번갈아 넣는 배경, 수집 표시',
} as const;
export type StyleProp = keyof typeof PROPS;
export const STYLE_PROPS = Object.keys(PROPS) as StyleProp[];

export const PRESET_TEXT: Record<string, string> = {
    default: '스타일 전체를 처음 상태로 되돌리기 (전부 초기화)',
    big: '전체를 큼직하고 읽기 편한 분위기로',
    clean: '전체를 깔끔하고 단순한 분위기로',
    bubble: '전체를 귀엽고 화사한 분위기로',
    compact: '전체를 빽빽하게, 한 화면에 채팅이 많이 보이게',
    overlay: '방송 화면에 띄울 용도로',
};

const introOf = (clause: string) => `사용자가 채팅 스타일을 바꿔 달라고 말했다(\`request\`). 그중 「${clause}」만 본다.`;

function check(request: string, clauses: string[]) {
    if (!request.trim() || request.length > MAX_STYLE_REQUEST) throw new Error('style question: request');
    if (!clauses.length || clauses.length > MAX_CLAUSES || clauses.some(c => typeof c !== 'string' || !c.trim() || !request.includes(c))) throw new Error('style question: clauses');
}

/** 1차 질문. 받아들일 수 없는 요청이면 던진다. 중계 서버가 확장이 보낸 절을 검사하는 데도 쓴다 */
export function firstQuestions(request: string, clauses: string[]): Record<string, StyleQuestion> {
    check(request, clauses);
    const out: Record<string, StyleQuestion> = {
        preset: {
            type: 'choice',
            instructions: '사용자가 채팅 스타일을 바꿔 달라고 말했다(`request`). 특정 부분이 아니라 전체 분위기나 용도를 말하는가? 말했다면 어느 것인가?',
            criteria: { ...PRESET_TEXT, [NO]: '닉네임, 배경, 글자 크기처럼 특정 부분이나 항목을 말했다. 또는 스타일과 관계없는 말이다' },
        },
    };
    clauses.forEach((clause, i) => {
        const intro = introOf(clause);
        for (const [part, text] of Object.entries(STYLE_PARTS)) {
            out[`c${i}part_${part}`] = { type: 'noul', instructions: `${intro} 바꾸려는 대상이 다음에 해당하는가? 대상: ${text}` };
        }
        for (const [prop, text] of Object.entries(PROPS)) {
            out[`c${i}prop_${prop}`] = { type: 'noul', instructions: `${intro} 다음 항목을 바꾸라고 말하거나, 마음에 들지 않는다고 말하는가? 항목: ${text}` };
        }
        out[`c${i}reset`] = { type: 'noul', instructions: `${intro} 말한 부분의 스타일을 모두 처음 상태로 되돌리라고 말하는가? 색이나 크기 하나만 원래대로 하라는 것은 아니다.` };
    });
    return out;
}

// ── 2차 ─────────────────────────

const choice = (instructions: string, options: Record<string, string>, none?: string): StyleQuestion =>
    ({ type: 'choice', instructions, criteria: { ...options, ...(none ? { [NO]: none } : {}) } });
const score = (instructions: string, criteria: string[]): StyleQuestion => ({ type: 'score', instructions, criteria });

/** 세기 다섯 단계. 가운데가 정도를 말하지 않은 것. 값은 plan.ts의 STRENGTH */
const DEGREE = [
    '아주 조금만. 「살짝」, 「아주 조금」, 「티 안 나게」',
    '조금. 「조금」, 「약간」, 「좀」',
    '정도를 말하지 않았다',
    '많이. 「많이」, 「훨씬」, 「확」, 「너무 작아」처럼 불만이 큰 말',
    '아주 많이. 「엄청」, 「왕창」, 「아주 많이」',
];
const LIGHT = ['아주 어둡게. 거의 검은 색', '어둡게, 짙게, 진하게', '밝기를 말하지 않았다', '밝게, 옅게, 연하게', '아주 밝게. 거의 흰 색'];
const SATURATION = ['탁하게. 회색빛, 칙칙하게', '은은하게. 파스텔, 부드럽게', '선명함을 말하지 않았다', '쨍하게. 형광, 네온, 선명하게'];
const ALPHA = ['거의 투명하게, 아주 옅게 비치게', '반투명하게, 조금 비치게', '투명한 정도를 말하지 않았다', '불투명하게, 비치지 않게, 꽉 차게'];

const FONT_TEXT = { chzzk: '치지직 기본 글꼴', system: '시스템 글꼴', pretendard: '프리텐다드', gothic: '고딕, 나눔고딕', round: '둥근 글꼴, 나눔스퀘어라운드',
    serif: '명조, 바탕', mono: '고정폭, 코딩 글꼴' };
const REF_TEXT = { window: '채팅 전체의 기본값', time: '시각', badge: '배지', nick: '닉네임', text: '본문', emoji: '이모티콘', card: '후원, 구독 카드' };
/** 어느 말이든 바꿀 방향으로 읽는다. 「너무 커」는 줄여 달라는 말이다 */
const COMPLAINT = '「너무 크다」처럼 불만을 말했으면 그 반대로 바꾸라는 뜻이다.';

function scalar(intro: string, what: string, up: string, down: string, clause: string, extra: Record<string, string>): Record<string, StyleQuestion> {
    return {
        go: choice(`${intro} ${what} 어떻게 바꾸라고 말하는가? ${COMPLAINT}`, {
            up, down, ...extra, original: '원래대로, 기본값으로',
            ...(amountOf(clause) ? { exact: '말한 숫자나 배수로' } : {}),
            ...(matches(clause) ? { match: '다른 부분과 같게' } : {}),
        }),
        deg: score(`${intro} ${what} 얼마나 바꾸라고 말하는가?`, DEGREE),
        ...ref(intro, clause),
    };
}
const ref = (intro: string, clause: string): Record<string, StyleQuestion> =>
    matches(clause) ? { ref: choice(`${intro} 어느 부분과 같게 하라고 말하는가? 바꿀 부분이 아니라 기준이 되는 부분을 고른다.`, REF_TEXT, '기준을 말하지 않았다') } : {};

function colorQuestions(intro: string, what: string, clause: string, original: string, none?: string): Record<string, StyleQuestion> {
    return {
        hue: choice(`${intro} ${what} 무슨 색으로 바꾸라고 말하는가?`, {
            ...COLORS, keep: '색 이름 없이 더 밝게, 더 어둡게, 더 진하게, 더 연하게만 말했다', original,
            ...(hexOf(clause) ? { hex: `${hexOf(clause)} 색으로` } : {}),
            ...(matches(clause) ? { match: '다른 부분과 같게' } : {}),
        }, none),
        light: score(`${intro} ${what} 얼마나 밝거나 어둡게 하라고 말하는가? 색 이름이 원래 밝거나 어두운 것은 세지 않는다.`, LIGHT),
        sat: score(`${intro} ${what} 얼마나 선명하게 하라고 말하는가?`, SATURATION),
        ...ref(intro, clause),
    };
}

const DETAILS: Record<StyleProp, (intro: string, clause: string) => Record<string, StyleQuestion>> = {
    size: (i, c) => scalar(i, '크기를', '크게', '작게', c, { max: '최대한 크게', min: '최대한 작게' }),
    weight: (i, c) => ({
        go: choice(`${i} 글자의 굵기를 어떻게 바꾸라고 말하는가? ${COMPLAINT}`, {
            medium: '조금 굵게', bold: '굵게, 두껍게, 진하게', heavy: '아주 굵게, 최대한 굵게', normal: '얇게, 굵지 않게, 보통 굵기로', original: '원래대로, 기본값으로',
            ...(matches(c) ? { match: '다른 부분과 같게' } : {}),
        }),
        ...ref(i, c),
    }),
    italic: i => ({ go: choice(`${i} 글자의 기울임을 어떻게 바꾸라고 말하는가?`, { on: '기울이기', off: '기울이지 않기, 똑바로' }) }),
    color: (i, c) => colorQuestions(i, '글자를', c, '원래 색, 기본 색으로'),
    bg: (i, c) => ({
        ...colorQuestions(i, '배경을', c, '배경을 없애거나 완전히 투명하게, 기본으로'),
        alpha: score(`${i} 배경을 얼마나 비치게 하라고 말하는가?`, ALPHA),
    }),
    border: (i, c) => ({
        go: choice(`${i} 테두리를 어떻게 바꾸라고 말하는가?`, { on: '넣기, 색을 바꾸기', thick: '두껍게', thin: '얇게', off: '없애기' }),
        side: choice(`${i} 테두리를 어느 쪽에 두라고 말하는가?`, { all: '네 면 모두', left: '왼쪽만', bottom: '아래쪽만, 밑줄처럼' }, '위치를 말하지 않았다'),
        ...colorQuestions(i, '테두리를', c, '원래 색으로', '테두리 색을 말하지 않았다'),
    }),
    radius: (i, c) => scalar(i, '모서리의 둥근 정도를', '둥글게', '덜 둥글게', c, { max: '완전히 둥글게', min: '각지게, 네모나게' }),
    space: (i, c) => scalar(i, '간격이나 여백을', '넓게, 띄우기', '좁게, 붙이기, 촘촘하게', c, { max: '최대한 넓게', min: '간격 없이 딱 붙이기' }),
    lineheight: (i, c) => scalar(i, '글줄의 높이를', '높게, 넓게', '낮게, 좁게', c, {}),
    font: i => ({ go: choice(`${i} 어느 글꼴로 바꾸라고 말하는가?`, { ...FONT_TEXT, original: '원래 글꼴로' }, '여기 없는 글꼴을 말했다') }),
    show: i => ({ go: choice(`${i} 말한 대상을 어떻게 하라고 말하는가?`, { hide: '숨기기, 없애기, 가리기, 안 보이게', show: '보이기, 다시 표시하기', first: '여러 개 중 첫 번째 하나만 남기기' }) }),
    layout: i => ({ go: choice(`${i} 닉네임과 본문을 어떻게 놓으라고 말하는가?`, {
        inline: '한 줄로 이어서. 말풍선이나 두 줄을 그만두는 것도 해당한다', stacked: '닉네임 줄과 본문 줄을 나눠 두 줄로', bubble: '본문을 말풍선 모양으로' }) }),
    order: i => ({
        what: choice(`${i} 어느 것의 위치를 옮기라고 말하는가? 기준이 되는 것이 아니라 옮길 것을 고른다.`, { time: '시각', badge: '배지', nick: '닉네임', text: '본문' }),
        to: choice(`${i} 어디로 옮기라고 말하는가?`, {
            first: '맨 앞, 맨 왼쪽', last: '맨 뒤, 맨 끝, 맨 오른쪽', above: '본문 윗줄로', below: '본문 아랫줄로',
            before_time: '시각의 앞', after_time: '시각의 뒤', before_badge: '배지의 앞', after_badge: '배지의 뒤',
            before_nick: '닉네임의 앞', after_nick: '닉네임의 뒤', before_text: '본문의 앞', after_text: '본문의 뒤', original: '원래 순서로',
        }, '위치를 말하지 않았다'),
    }),
    colon: i => ({ go: choice(`${i} 닉네임 뒤의 콜론을 어떻게 하라고 말하는가?`, { on: '붙이기, 넣기', off: '떼기, 없애기' }) }),
    rows: i => ({ go: choice(`${i} 채팅 줄의 표시를 어떻게 바꾸라고 말하는가?`, {
        divider_on: '줄 사이 구분선 넣기', divider_off: '구분선 없애기', zebra_on: '줄마다 번갈아 배경 넣기', zebra_off: '번갈아 배경 없애기',
        marker_bar: '수집 표시를 왼쪽 막대로', marker_fill: '수집 표시를 줄 배경으로', marker_none: '수집 표시 없애기' }) }),
};

/** 2차에서 물을 것: [절 번호, 항목] */
export type StyleDetail = [clause: number, prop: StyleProp];

/** 2차 질문. 답 열쇠는 `c0size_go`. 1차와 같은 절을 받아 다시 검사한다 */
export function detailQuestions(request: string, clauses: string[], details: StyleDetail[]): Record<string, StyleQuestion> {
    check(request, clauses);
    if (!Array.isArray(details) || !details.length || details.length > MAX_DETAILS) throw new Error('style question: details');
    const out: Record<string, StyleQuestion> = {};
    for (const d of details) {
        const [i, prop] = Array.isArray(d) ? d : [];
        if (typeof i !== 'number' || !Object.hasOwn(clauses, i) || typeof prop !== 'string' || !Object.hasOwn(DETAILS, prop)) throw new Error('style question: detail');
        for (const [k, q] of Object.entries(DETAILS[prop](introOf(clauses[i]), clauses[i]))) out[`c${i}${prop}_${k}`] = q;
    }
    return out;
}
