import type { ChatKind } from "@/interfaces/filter";

/**
 * 트위치 채팅 종류. 채팅 노드 props의 message(type, bits, messageParts)로 가린다(#16 조사, 2026-12-03).
 *  - 구독 알림: 첫 구독 14, 연속 구독 15(본인 메시지 포함), 선물 받은 사람마다 21, 커뮤니티 선물 묶음 35
 *    (2026-12-06 실제 방송에서 확인). 치지직처럼 선물도 구독 알림에 넣는다
 *  - 비트: bits > 0. 응원은 type 0(일반 메시지)으로 온다
 *  - 이모티콘만: messageParts가 이모티콘(6)과 공백 글자뿐이고 이모티콘이 하나 이상.
 *    응원 이모티콘(cheermote)도 6이라 cheerAmount가 있는 조각은 이모티콘으로 치지 않는다.
 * inject(MAIN world)가 쓰므로 import를 두지 않는다(타입만).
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
