import { describe, it, expect } from 'vitest';
import { amountOf, joinDigits } from './amount';
import { planRequest, type JevAnswers, type PlanInput } from './plan';
import { NO } from './questions';

const read = (s: string) => { const a = amountOf(joinDigits(s)); return a && [a.kind, a.min, !!a.under]; };

describe('amountOf', () => {
    it.each([
        ['1만원 이상 후원만', ['donation', '10000', false]],
        ['만원 이상 후원', ['donation', '10000', false]],
        ['10,000원 이상', ['donation', '10000', false]],
        ['1만 5천 원 이상', ['donation', '15000', false]],
        ['5천원 넘는 후원', ['donation', '5001', false]],
        ['1.5만 원 이상', ['donation', '15000', false]],
        ['1000치즈 미만 후원 빼', ['donation', '1000', true]],
        ['1000원 이하 후원', ['donation', '1001', true]],
        ['구독 12개월 이상', ['subscriber', '12', false]],
        ['1년 이상 구독자', ['subscriber', '12', false]],
        ['100비트 이상', ['bits', '100', false]],
        ['비트 500개 이상', ['bits', '500', false]],
        ['6 months or more subscribers', ['subscriber', '6', false]],
        ['subscribers for at least 1 year', ['subscriber', '12', false]],
        ['100+ bits', ['bits', '100', false]],
        ['under 1000 won donations', ['donation', '1000', true]],
        ['후원 10000 이상', [undefined, '10000', false]],
    ])('%s', (s, want) => expect(read(s)).toEqual(want));
    it.each(["'1만원 이상' 들어간 채팅", '1만원 후원 채팅', '1등 이상한 채팅', '원 이상', '0원 이상', 'subscribers who sent 100 bits'])('읽지 않는다: %s', s => {
        const got = read(s);
        expect(got).toBeUndefined();
    });
    it('쉼표는 숫자 안에서만, 따옴표 밖에서만 뗀다', () => {
        expect(joinDigits("10,000원 이상, '1,000' 빼고 지누,나나양")).toBe("10000원 이상, '1,000' 빼고 지누,나나양");
    });
});

describe('planRequest: 구독자', () => {
    const go = async (request: string, first: JevAnswers, second: JevAnswers, third: JevAnswers = {}) => {
        const badges = [{ id: 'u', channel: '치트키', badgeName: '치트키 보유자 12개월', note: '', filterType: 'include' as const, badgeSetId: '', badgeImage: { badge_img_url_1x: 'u', badge_img_url_2x: 'u', badge_img_url_4x: 'u' } }];
        const steps: JevAnswers[] = [{ action: { choice: 'collect' }, hasKeyword: { noul: 0.1 }, hasName: { noul: 0.1 }, hasBadge: { noul: 0.89 }, kind: { choice: 'subscriber' }, ...first }, second, third];
        let i = 0;
        const { drafts, hints } = await planRequest({ request, platform: 'chzzk', badges, kinds: ['donation', 'subscriber', 'subscription'], tabs: [{ id: 'default', name: '' }], defaultTabName: '기본' }, async () => steps[i++] ?? {});
        return [drafts.map(d => d.rows.map(r => [r.category, r.value, r.min])), hints];
    };
    it('배지 조건이라고도 답하지만 목록에 없으면 종류로만', async () => {
        expect(await go('구독자 채팅만 모아줘', {}, { badge: { choice: NO }, p0: { choice: 'has' } })).toEqual([[[['kind', 'subscriber', undefined]]], []]);
    });
    it('배지라고 말했는데 목록에 없으면 안내한다', async () => {
        expect(await go('구독자 배지 단 사람', {}, { badge: { choice: NO }, p0: { choice: 'has' } })).toEqual([[], ['badge']]);
    });
    it('개월 수로 치트키 배지를 고르지 않는다', async () => {
        expect(await go('12개월 이상 구독자', {}, { badge: { choice: '치트키 보유자 12개월' }, p0: { choice: 'has' } })).toEqual([[[['kind', 'subscriber', '12']]], []]);
    });
});

describe('planRequest: 금액', () => {
    const base = (request: string, kinds = ['donation', 'subscription', 'emote_only']): PlanInput => ({ request, platform: 'chzzk', badges: [], kinds, tabs: [{ id: 'default', name: '' }], defaultTabName: '기본' });
    const plan = async (request: string, first: JevAnswers = {}, pol: JevAnswers = { p0: { choice: 'has' } }, kinds?: string[]) => {
        const steps: JevAnswers[] = [{ action: { choice: 'collect' }, hasKeyword: { noul: 0.1 }, hasName: { noul: 0.1 }, kind: { choice: 'donation' }, ...first }, pol];
        let i = 0;
        const { drafts } = await planRequest(base(request, kinds), async () => steps[i++] ?? {});
        return drafts.map(d => [d.type, ...d.rows.map(r => [r.type, r.value, r.min])]);
    };
    it('이상은 min으로. 쉼표에서 문장을 나누지 않는다', async () => {
        expect(await plan('10,000원 이상 후원만 모아줘')).toEqual([['include', ['include', 'donation', '10000']]]);
    });
    it('금액을 키워드로도 골랐으면 키워드는 뺀다. 종류를 못 골라도 단위로 안다', async () => {
        expect(await plan('1만원 이상만 모아줘', { hasKeyword: { noul: 0.9 }, keyword: { choice: '1만원 이상' }, kind: { choice: NO } })).toEqual([['include', ['include', 'donation', '10000']]]);
    });
    it('미만은 후원이면서 그 이상이 아닌 것', async () => {
        expect(await plan('1000원 미만 후원은 빼줘', { action: { choice: 'exclude' } })).toEqual([['exclude', ['include', 'donation', undefined], ['exclude', 'donation', '1000']]]);
        expect(await plan('1000원 미만 후원 말고 다', {}, { p0: { choice: 'lacks' } })).toEqual([]);
    });
    it('단위가 종류와 다르면 붙이지 않는다', async () => {
        expect(await plan('구독 12개월 이상', { kind: { choice: 'subscription' } })).toEqual([['include', ['include', 'subscription', undefined]]]);
    });
    it('구독자를 고를 수 있으면 개월은 구독자에', async () => {
        expect(await plan('구독 12개월 이상', { kind: { choice: 'subscription' } }, undefined, ['donation', 'subscriber', 'subscription'])).toEqual([['include', ['include', 'subscriber', '12']]]);
    });
});
