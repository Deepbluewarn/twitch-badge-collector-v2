// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { chzzkKindInfo, normalizeChzzkMessage, subscriberFromProps, toChatInfo } from './chzzk-socket';
import { readKindAttrs, setKindAttrs } from './kind-detail';
import { twitchKindInfo, twitchVodKindInfo } from './twitch-kinds';

const raw = (over: object, profile: unknown = { nickname: 'a' }) => normalizeChzzkMessage({
    uid: 'u'.repeat(32), msgTime: 1, msgTypeCode: 1, msgStatusType: 'NORMAL', msg: 'hi', extras: '{}', profile: JSON.stringify(profile), ...over })!;

describe('치지직', () => {
    it('소켓: 구독자와 누적 개월', () => {
        const info = toChatInfo(raw({}, { nickname: 'a', streamingProperty: { subscription: { accumulativeMonth: 13, tier: 1 } } }));
        expect(info).toMatchObject({ kinds: ['subscriber'], kindAmounts: { subscriber: 13 } });
        expect(toChatInfo(raw({}, { nickname: 'a', streamingProperty: { subscription: { tier: 1 } } }))).toMatchObject({ kinds: ['subscriber'] });
        expect(toChatInfo(raw({})).kinds).toEqual([]);
    });
    it('소켓: 후원 금액. 익명 후원은 구독자가 아니다', () => {
        const info = toChatInfo(raw({ uid: 'anonymous', msgTypeCode: 10, extras: JSON.stringify({ payAmount: 5000, isAnonymous: true }) }, null));
        expect(info).toMatchObject({ kinds: ['donation'], kindAmounts: { donation: 5000 } });
        expect(info.unknownKinds).toBeUndefined();
    });
    it('화면 읽기: profile이 객체든 JSON이든 읽고, 없으면 모름', () => {
        const p = { streamingProperty: { subscription: { accumulativeMonth: 3 } } };
        expect(subscriberFromProps(p)).toEqual({ months: 3 });
        expect(subscriberFromProps(JSON.stringify(p))).toEqual({ months: 3 });
        expect(subscriberFromProps(null)).toBeUndefined();
        expect(chzzkKindInfo({ type: 1, message: '', emojis: {}, payAmount: undefined, subscriber: subscriberFromProps(undefined) })).toEqual({ kinds: [], unknownKinds: ['subscriber'] });
    });
});

describe('트위치', () => {
    it('개월은 배지 번호가 아니라 badgeDynamicData', () => {
        expect(twitchKindInfo({ type: 0, badges: { subscriber: '9' }, badgeDynamicData: { subscriber: '13' } })).toEqual({ kinds: ['subscriber'], kindAmounts: { subscriber: 13 } });
        expect(twitchKindInfo({ type: 0, badges: { founder: '0' }, badgeDynamicData: { founder: '28' } })).toEqual({ kinds: ['subscriber'], kindAmounts: { subscriber: 28 } });
    });
    it('다시보기는 구독자인지만 알고 나머지는 모름', () => {
        expect(twitchVodKindInfo({ subscriber: '12' })).toEqual({ kinds: ['subscriber'], unknownKinds: ['bits', 'subscription', 'emote_only'] });
        expect(twitchVodKindInfo({})!.kinds).toEqual([]);
        for (const bad of [undefined, null, []]) expect(twitchVodKindInfo(bad)).toBeNull();
    });
    it('이름이 비슷한 배지는 구독자가 아니고, 배지를 못 읽으면 모름', () => {
        expect(twitchKindInfo({ type: 0, badges: { 'mod-founder': '1' }, badgeDynamicData: {} })).toEqual({ kinds: [] });
        expect(twitchKindInfo({ type: 0, bits: 100 })).toEqual({ kinds: ['bits'], kindAmounts: { bits: 100 }, unknownKinds: ['subscriber'] });
    });
});

it('줄에 단 속성을 그대로 되읽는다', () => {
    const el = document.createElement('div');
    expect(readKindAttrs(el)).toBeNull();
    const info = { kinds: ['donation' as const], kindAmounts: { donation: 1000 }, unknownKinds: ['subscriber' as const] };
    setKindAttrs(el, info);
    expect(readKindAttrs(el)).toEqual(info);
    setKindAttrs(el, { kinds: [] });
    expect(readKindAttrs(el)).toEqual({ kinds: [] });
});
