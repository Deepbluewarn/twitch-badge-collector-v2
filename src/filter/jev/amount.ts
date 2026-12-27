/**
 * 문장에서 "N 이상"을 읽는다(후원 금액, 구독 개월, 비트 수). 숫자는 Jev에 묻지 않고 코드가 읽는다.
 * "미만"과 "이하"는 min의 반대(under)로 돌려준다. "1만 원 미만 후원"은 후원이면서 1만 원 이상이 아닌 채팅이다.
 */
import type { ChatKind } from '@/interfaces/filter';

export interface Amount {
    /** 단위로 알 수 있는 종류. 단위가 없으면("후원 10000 이상") Jev가 고른 종류에 붙인다 */
    kind?: ChatKind;
    min: string;
    under?: boolean;
    /** 문장에서 읽은 자리의 글. 이 안의 글자는 키워드나 닉네임이 아니다 */
    text: string;
}

const CMP = String.raw`\s*(이상|초과|넘는|넘게|넘은|이하|미만)`;
const PATTERNS: { re: RegExp; read: (m: RegExpMatchArray) => { n: number; kind?: ChatKind } }[] = [
    // 1만 원, 만원, 5천원, 1만 5천 원, 10000치즈
    {
        re: new RegExp(String.raw`(?<![\d.])(?=[\d만천])(?:(\d+(?:\.\d+)?)?\s*(만)\s*)?(?:(\d+)?\s*(천)\s*)?(\d+)?\s*(?:원|치즈)(?:을|를|이)?${CMP}`),
        read: m => ({ n: (m[2] ? Number(m[1] ?? 1) * 10000 : 0) + (m[4] ? Number(m[3] ?? 1) * 1000 : 0) + Number(m[5] ?? 0), kind: 'donation' }),
    },
    { re: new RegExp(String.raw`(?<![\d.])(\d+)\s*(개월|달|년)(?:을|를|이)?${CMP}`), read: m => ({ n: Number(m[1]) * (m[2] === '년' ? 12 : 1), kind: 'subscriber' }) },
    { re: new RegExp(String.raw`(?<![\d.])(\d+)\s*(?:비트|bits?)(?:을|를|가)?${CMP}`, 'i'), read: m => ({ n: Number(m[1]), kind: 'bits' }) },
    { re: new RegExp(String.raw`(?:비트|bits?)\s*(\d+)\s*개?(?:를)?${CMP}`, 'i'), read: m => ({ n: Number(m[1]), kind: 'bits' }) },
    { re: new RegExp(String.raw`(?<![\d.])(\d+)\s*(만)?${CMP}`), read: m => ({ n: Number(m[1]) * (m[2] ? 10000 : 1) }) },
];

/** 따옴표 안은 키워드나 닉네임이라 보지 않는다. 자릿수는 바꾸지 않아 자리가 그대로다 */
const maskQuotes = (text: string) => text.replace(/['"“‘「][^'"”’」]+['"”’」]/g, q => ' '.repeat(q.length));

export function amountOf(request: string): Amount | undefined {
    const text = maskQuotes(request);
    for (const { re, read } of PATTERNS) {
        const m = text.match(re);
        if (!m) continue;
        const { n, kind } = read(m);
        const cmp = m[m.length - 1];
        const under = cmp === '이하' || cmp === '미만';
        // 초과는 N+1 이상, 이하는 N+1 미만
        const min = Math.round(n) + (cmp === '이상' || cmp === '미만' ? 0 : 1);
        if (!(min > 0) || min > 999_999_999) return undefined;
        return { min: String(min), text: m[0], ...(kind ? { kind } : {}), ...(under ? { under } : {}) };
    }
    return undefined;
}

/** "10,000원"의 쉼표를 뗀다. 쉼표는 문장을 나누는 자리로 보기 때문이다. 따옴표 안은 그대로 둔다 */
export const joinDigits = (text: string) =>
    text.replace(/['"“‘「][^'"”’」]+['"”’」]|\d{1,3}(?:,\d{3})+(?!\d)/g, s => /^\d/.test(s) ? s.replace(/,/g, '') : s);
