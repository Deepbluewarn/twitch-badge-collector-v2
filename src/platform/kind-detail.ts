import type { ChatInfo, KindAmounts } from "@/interfaces/chat";
import type { ChatKind } from "@/interfaces/filter";
import { CHAT_ATTR } from "@/interfaces/chat-attributes";

/** 채팅에서 읽은 종류. 플랫폼별 판정(chzzkKindInfo, twitchKindInfo)의 결과이고 ChatInfo에 그대로 펼쳐 넣는다 */
export interface KindInfo {
    kinds: ChatKind[];
    kindAmounts?: KindAmounts;
    unknownKinds?: ChatKind[];
}

/** 0보다 큰 수만. 숫자 글자("28")도 받는다 */
export function positiveNumber(v: unknown): number | undefined {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** inject(MAIN world)와 직접 그린 채팅이 줄에 단다 */
export function setKindAttrs(el: Element, { kinds, kindAmounts, unknownKinds }: KindInfo) {
    el.setAttribute(CHAT_ATTR.KINDS, JSON.stringify(kinds));
    if (kindAmounts || unknownKinds) el.setAttribute(CHAT_ATTR.KIND_DETAIL, JSON.stringify({ kindAmounts, unknownKinds }));
    else el.removeAttribute(CHAT_ATTR.KIND_DETAIL);
}

const parse = (el: Element, attr: string): unknown => {
    try { return JSON.parse(el.getAttribute(attr) ?? 'null'); } catch { return null; }
};

/** 줄에 단 종류를 읽는다. 종류 속성이 없거나 깨졌으면 null(kind를 모름) */
export function readKindAttrs(el: Element): Pick<ChatInfo, 'kinds' | 'kindAmounts' | 'unknownKinds'> | null {
    const kinds = parse(el, CHAT_ATTR.KINDS);
    if (!Array.isArray(kinds)) return null;
    const detail = parse(el, CHAT_ATTR.KIND_DETAIL) as Partial<KindInfo> | null;
    return {
        kinds,
        ...(detail?.kindAmounts ? { kindAmounts: detail.kindAmounts } : {}),
        ...(Array.isArray(detail?.unknownKinds) ? { unknownKinds: detail.unknownKinds } : {}),
    };
}
