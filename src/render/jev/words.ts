import type { Piece } from '../chzzk-templates';
import type { Part } from '../chzzk-style';
import type { StyleProp, StyleTarget } from './questions';

/**
 * 문장에 적힌 낱말로 Jev의 답을 바로잡는다. 한국어만 본다. 낱말이 없으면(다른 언어, 돌려 말하기) Jev의 답을 그대로 쓴다.
 * 낱말만으로 대상을 정하지 않는다. Jev가 어느 정도(plan.ts CUT.named) 그렇다고 한 것 중에서 고를 때만 쓴다.
 */
const NAMES: Partial<Record<StyleTarget, RegExp>> = {
    time: /시각|시간/, badge: /[배뱃]지/, verified: /인증/, nick: /닉|이름|아이디/, effect: /효과|그라데이션|형광펜/, text: /본문|내용|메시지/,
    emoji: /이모/, bubble: /말풍선/, card: /후원|구독|도네|카드/, amount: /금액/, hidden: /가린|가려진|클린봇/,
};
/** "본문과 같은 크기로"의 본문은 바꿀 대상이 아니다 */
const REFERENCE = /\S+?(?:(과|와|이랑|랑|하고|만큼)\s*(같|똑같|맞|비슷)\S*|보다)/g;
export const namedIn = (clause: string): StyleTarget[] => {
    // "구독 배지"는 구독 카드가 아니다
    const rest = clause.replace(REFERENCE, ' ').replace(/(구독|후원)\s*(?=[배뱃]지)/g, ' ');
    if (/말풍선\s*(끼리|사이|간)/.test(rest)) return ['line'];
    return (Object.keys(NAMES) as StyleTarget[]).filter(t => NAMES[t]!.test(rest));
};
export const isKorean = (clause: string) => /[가-힣]/.test(clause);

/** "본문보다 작게"의 본문 */
export function thanOf(clause: string): Part | undefined {
    const word = clause.match(/(\S+?)\s*보다/)?.[1];
    return word === undefined ? undefined : (['time', 'badge', 'nick', 'text', 'emoji'] as const).find(t => NAMES[t]!.test(word));
}

const ORDER: Record<Piece, RegExp> = { time: /시각|시간/, badge: /[배뱃]지/, nick: /닉|이름|아이디/, text: /본문|내용|메시지/ };
/** "닉네임, 배지, 시간 순서로": 나열한 차례. 이 말이 든 절까지의 번호와 함께 준다 */
export function listedOrder(clauses: string[]): { until: number; list: Piece[] } | undefined {
    const until = clauses.findIndex(c => /순(서)?(으로|로|대로)/.test(c));
    if (until < 0) return undefined;
    const said = clauses.slice(0, until + 1).join(' ').split(/순(?:서)?(?:으로|로|대로)/)[0];
    const list = (Object.keys(ORDER) as Piece[]).map(p => [p, said.search(ORDER[p])] as const).filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1]).map(([p]) => p);
    return list.length > 1 && !/(앞|뒤|위|아래)/.test(said) ? { until, list } : undefined;
}

/** "배지는 그대로 두고", "시간 말고"처럼 바꾸지 말라는 절 */
export const isKept = (clause: string) => /(말고|말아줘|마|마세요|그대로(\s*(두고|둬|둬줘|놔두고|놔둬|유지|하고|좋은데))?|건드리지\s*\S*|유지(하고|해줘)?|상관없고|냅두고|냅둬)$/.test(clause.trim());

/** "크기는", "색은"으로 시작해 앞에서 말한 부분을 잇는 절 */
export const isAttribute = (clause: string) => /^(글자\s*)?(크기|색|색깔|굵기|모서리|테두리|여백)(은|는|도|을|를|만)?\s/.test(clause);
/** 전체를 말하는 절. 앞에서 말한 부분을 잇지 않는다 */
export const isWhole = (clause: string) => /글꼴|폰트|전체|채팅창/.test(clause);
/** 앞에서 말한 부분의 것일 수도, 전체의 것일 수도 있는 말 */
export const isVague = (clause: string) => /글자|글씨|배경/.test(clause);

/** 설정에 없는 것. Jev는 가까운 항목으로 끌어다 답한다 */
export const isMissing = (clause: string) => /자간|그림자|정렬|취소선|세로\s*쓰기|프로필|프사|애니메이션|사진|마우스/.test(clause)
    // 한 사람이나 역할만 바꾸는 설정은 없다. 그냥 두면 모두에게 적용된다
    || /매니저|스트리머|방장|구독자/.test(clause)
    // 창의 크기, 채팅이 올라오는 속도
    || /창(의|을|이)?\s*(높이|너비|폭|크기)|느리게|느려|빠르게|속도/.test(clause)
    // 후원과 구독은 카드 하나라 구독만 숨기면 후원까지 사라진다
    || (/구독(?!\s*[배뱃]지)/.test(clause) && !/후원|도네/.test(clause) && HIDE.test(clause));
const HIDE = /숨|없애|없앴|지우|지워|치우|치워|안\s*보|가려|가리|꺼|끄|빼/;
/** "후원 카드 빼고 닉네임 전부 숨겨"의 앞 절. 숨기라는 것이 아니라 거기만 두라는 말이다. "시간 빼고 배지는 작게"는 숨기라는 말이다 */
export const isExcept = (clause: string, next = '') => /(빼고|제외하고|제외)$/.test(clause.trim()) && !/도(\s|$)/.test(next)
    && (HIDE.test(next) || /전부|모두|나머지|(^|\s)다(\s|$)/.test(next));

/** 항목을 못 박는 낱말. on이 있으면 off보다 앞선다 */
export function fixProps(clause: string, targets: StyleTarget[], props: StyleProp[]): StyleProp[] {
    let out = props;
    const drop = (...xs: StyleProp[]) => { out = out.filter(p => !xs.includes(p)); };
    if (/모서리|둥글|각지게/.test(clause)) {
        if (!out.includes('radius')) out = [...out, 'radius'];
        if (!/테두리/.test(clause)) drop('border');
    }
    // 배지, 이모티콘을 "줄여줘"는 여백이 아니라 크기다
    if (out.includes('space') && !/간격|여백|사이|띄|띄우|붙|떨어/.test(clause) && targets.every(t => ['badge', 'emoji', 'nick', 'time', 'text', 'amount'].includes(t))) {
        out = [...new Set(out.map(p => p === 'space' ? 'size' as const : p))];
    }
    if (out.includes('lineheight') && !/간격|사이|여백/.test(clause)) drop('space');
    if (!targets.some(t => t === 'line' || t === 'window')) drop('rows');
    if (out.includes('rows')) {
        if (!/간격|띄/.test(clause)) drop('space');
        if (/번갈|줄마다|줄씩/.test(clause)) drop('bg');
    }
    if (out.includes('size') && isKorean(clause) && !/굵|두껍|두꺼|얇|볼드|진하/.test(clause)) drop('weight');
    if (/하나만|첫|콜론|땡땡/.test(clause)) drop('order');
    if (out.includes('colon')) drop('show');
    // "나눔스퀘어라운드"는 모서리가 아니라 글꼴이다
    if (out.includes('font') && !/모서리|둥글|각지게/.test(clause)) drop('radius');
    // "배지만 지우고"
    if (/지우|지워|없애|숨|치우|치워/.test(clause) && namedIn(clause).length && !/배경|테두리|선|색|효과|간격|여백|콜론/.test(clause)) {
        drop('bg', 'border', 'rows', 'space');
        if (!out.includes('show')) out = [...out, 'show'];
    }
    return out;
}

/** "1px만 줄여줘", "30% 늘리고": 지금 값에서 더하고 뺄 양. "13px로 줄여줘"는 말한 값 그대로라 여기 들지 않는다 */
export function deltaOf(clause: string): { n: number; unit: 'px' | '%' } | undefined {
    const m = clause.match(/(\d{1,3}(?:\.\d)?)\s*(px|픽셀|pt|포인트|%|퍼센트|프로)?\s*(?:만큼|만|정도|씩)?\s*(?:더\s*)?(키|늘|크게|넓|높|올|벌|줄|낮|작게|좁|내)/i);
    if (!m) return undefined;
    return { n: Number(m[1]) * (/^[줄낮작좁내]/.test(m[3]) ? -1 : 1), unit: /%|퍼센트|프로/.test(m[2] ?? '') ? '%' : 'px' };
}

/** 여백을 바꿀 쪽 */
export const sidesOf = (clause: string) => {
    const x = /좌우|양옆|양쪽|가로/.test(clause), y = /위아래|상하|세로/.test(clause);
    return { x: x || !y, y: y || !x };
};
