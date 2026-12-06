import { describe, it, expect } from 'vitest';
import { twitchKinds } from './twitch-kinds';

const emote = { type: 6, content: { emoteID: '25', alt: 'Kappa' } };
const cheer = { type: 6, content: { cheerAmount: 1000, alt: 'Corgo' } };
const text = (s: string) => ({ type: 0, content: s });

describe('twitchKinds', () => {
    it('구독 알림은 첫 구독 14, 연속 15, 선물 21, 선물 묶음 35', () => {
        for (const type of [14, 15, 21, 35]) expect(twitchKinds({ type, messageParts: [text('6개월째')] })).toEqual(['subscription']);
        expect(twitchKinds({ type: 51, messageParts: [text('연속 시청')] })).toEqual([]);
        expect(twitchKinds({ type: 0, messageParts: [text('hi')] })).toEqual([]);
    });
    it('비트는 bits가 0보다 클 때', () => {
        expect(twitchKinds({ type: 0, bits: 100, messageParts: [cheer, text(' 고마워')] })).toEqual(['bits']);
        expect(twitchKinds({ type: 0, bits: 0, messageParts: [text('hi')] })).toEqual([]);
    });
    it('이모티콘만: 이모티콘과 공백 조각뿐', () => {
        expect(twitchKinds({ type: 0, messageParts: [emote, text(' '), emote] })).toEqual(['emote_only']);
        expect(twitchKinds({ type: 0, messageParts: [emote, text(' ㅋㅋ')] })).toEqual([]);
        expect(twitchKinds({ type: 0, messageParts: [text(' ')] })).toEqual([]);
    });
    it('응원 이모티콘만 보낸 채팅은 이모티콘만이 아니다', () => {
        expect(twitchKinds({ type: 0, bits: 1000, messageParts: [cheer] })).toEqual(['bits']);
    });
    it('모양이 이상해도 던지지 않는다', () => {
        expect(twitchKinds({})).toEqual([]);
        expect(twitchKinds({ messageParts: 'x' })).toEqual([]);
    });
});
