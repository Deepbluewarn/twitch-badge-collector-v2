import { MIN_KINDS, type AtomicFilterElement } from '@/interfaces/filter';

/** 후원 금액에 넉넉한 자릿수 */
const MAX_DIGITS = 9;

/** 칸에 적은 글자에서 "N 이상"의 N. 숫자만 남기고 앞의 0은 뗀다. 비거나 0이면 undefined(종류만 본다) */
export const toMin = (text: string): string | undefined =>
    text.replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_DIGITS) || undefined;

/** 저장해도 되는 min인지. 백업과 AI가 준 JSON을 받을 때 쓴다 */
export const isValidMin = (kind: string, min: unknown): min is string =>
    typeof min === 'string' && MIN_KINDS.includes(kind) && new RegExp(`^[1-9]\\d{0,${MAX_DIGITS - 1}}$`).test(min);

/** 조건의 min을 바꾼다. 없으면 칸 자체를 지운다(같은 필터 판정과 백업에 빈 칸이 남지 않게) */
export function withMin(row: AtomicFilterElement, min: string | undefined): AtomicFilterElement {
    const { min: _, ...rest } = row;
    return (min ? { ...rest, min } : rest) as AtomicFilterElement;
}
