import type { ChatKind } from "@/interfaces/filter";
import { positiveNumber, type KindInfo } from "./kind-detail";

/**
 * 트위치 채팅 종류. 채팅 노드 props의 message(type, bits, messageParts)로 가린다(#16 조사, 2026-12-03).
 *  - 구독 알림: 첫 구독 14, 연속 구독 15(본인 메시지 포함), 선물 받은 사람마다 21, 커뮤니티 선물 묶음 35
 *    (2026-12-06 실제 방송에서 확인). 치지직처럼 선물도 구독 알림에 넣는다
 *  - 비트: bits > 0. 응원은 type 0(일반 메시지)으로 온다
 *  - 이모티콘만: messageParts가 이모티콘(6)과 공백 글자뿐이고 이모티콘이 하나 이상.
 *    응원 이모티콘(cheermote)도 6이라 cheerAmount가 있는 조각은 이모티콘으로 치지 않는다.
 * inject(MAIN world)가 쓰므로 확장 API를 쓰는 모듈은 가져오지 않는다.
 */
export const TWITCH_SUBSCRIPTION_TYPES: readonly unknown[] = [14, 15, 21, 35];

interface TwitchMessagePart { type?: number; content?: unknown }

export function twitchKinds(message: { type?: unknown; bits?: unknown; messageParts?: unknown }): ChatKind[] {
    const kinds: ChatKind[] = [];
    if (TWITCH_SUBSCRIPTION_TYPES.includes(message.type)) kinds.push('subscription');
    if (typeof message.bits === 'number' && message.bits > 0) kinds.push('bits');
    const parts = Array.isArray(message.messageParts) ? message.messageParts as TwitchMessagePart[] : [];
    const isEmote = (p: TwitchMessagePart) => p.type === 6 && !(p.content && typeof p.content === 'object' && 'cheerAmount' in p.content);
    const isBlank = (p: TwitchMessagePart) => p.type === 0 && typeof p.content === 'string' && p.content.trim() === '';
    if (parts.some(isEmote) && parts.every(p => isEmote(p) || isBlank(p))) kinds.push('emote_only');
    return kinds;
}

/**
 * 다시보기. 메시지 내용의 모양을 확인하지 못해(한국 IP에서는 목록이 비어 있다) 배지로 구독자 여부만 읽고 나머지는 모름으로 둔다.
 * 배지를 못 읽으면 null(종류 전체를 모름).
 */
export function twitchVodKindInfo(badges: unknown): KindInfo | null {
    if (!badges || typeof badges !== 'object' || Array.isArray(badges)) return null;
    return { kinds: 'subscriber' in badges || 'founder' in badges ? ['subscriber'] : [], unknownKinds: ['bits', 'subscription', 'emote_only'] };
}

/**
 * 종류와 거기 딸린 수(비트 수, 구독 개월). 구독자는 배지(subscriber, 초기 구독자는 founder)로 가린다.
 * 배지 번호는 배지 단계라 개월과 다르다(13개월 구독자도 9). 개월은 badgeDynamicData에 온다(2026-12-27 실제 방송 확인).
 * badges를 못 읽으면 구독자인지 모름으로 둔다.
 */
export function twitchKindInfo(message: { type?: unknown; bits?: unknown; messageParts?: unknown; badges?: unknown; badgeDynamicData?: unknown }): KindInfo {
    const kinds = twitchKinds(message);
    const amounts: KindInfo['kindAmounts'] = {};
    if (kinds.includes('bits')) amounts.bits = message.bits as number;
    const badges = message.badges && typeof message.badges === 'object' ? message.badges : null;
    const badge = badges && ['subscriber', 'founder'].find(b => b in badges);
    if (badge) {
        kinds.push('subscriber');
        const months = positiveNumber((message.badgeDynamicData as Record<string, unknown> | null | undefined)?.[badge]);
        if (months) amounts.subscriber = months;
    }
    return {
        kinds,
        ...(Object.keys(amounts).length ? { kindAmounts: amounts } : {}),
        ...(badges ? {} : { unknownKinds: ['subscriber' as const] }),
    };
}
