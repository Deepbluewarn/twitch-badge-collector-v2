import { describe, it, expect } from 'vitest';
import type { TFunction } from 'i18next';
import i18n from '@/translate/i18n';
import type { ChatInfo } from '@/interfaces/chat';
import type { AtomicFilterElement, CompositeFilterElement } from '@/interfaces/filter';
import { changeCategory } from './draft';
import { filterSignature } from './duplicate';
import { evaluateFilterGroup } from './evaluate';
import { parseFilterImport } from './import';
import { kindChipLabel } from './kind-label';
import { isValidMin, toMin, withMin } from './kind-min';
import { filterSentence, sentenceText } from './sentence';
import { buildAiPrompt, parseAiJson, type AiContext } from './ai-json';

const kind = (value: string, min?: string, type: AtomicFilterElement['type'] = 'include'): AtomicFilterElement =>
    ({ id: `${value}${min}`, category: 'kind', type, value, ...(min ? { min } : {}) });
const filter = (...filters: AtomicFilterElement[]): CompositeFilterElement =>
    ({ id: 'f', platform: 'chzzk', filterType: 'include', filterNote: '', filters });
const chat = (over: Partial<ChatInfo>): ChatInfo => ({ badges: [], textContents: ['?'], loginName: 'a', nickName: 'a', kinds: [], ...over });
const pass = (c: ChatInfo, ...rows: AtomicFilterElement[]) => evaluateFilterGroup(c, [filter(...rows)]).pass;

const sub12 = chat({ kinds: ['subscriber'], kindAmounts: { subscriber: 12 } });
const won = (n: number) => chat({ kinds: ['donation'], kindAmounts: { donation: n } });

describe('구독자, "N 이상" 판정', () => {
    it('구독자만 고르면 개월과 상관없이, 개월을 적으면 그 이상만', () => {
        expect(pass(sub12, kind('subscriber'))).toBe(true);
        expect(pass(chat({ kinds: ['subscriber'] }), kind('subscriber'))).toBe(true);
        expect(pass(chat({}), kind('subscriber'))).toBe(false);
        expect(pass(sub12, kind('subscriber', '12'))).toBe(true);
        expect(pass(sub12, kind('subscriber', '13'))).toBe(false);
    });
    it('구독 알림과 구독자는 다른 종류', () => {
        expect(pass(sub12, kind('subscription'))).toBe(false);
        expect(pass(chat({ kinds: ['subscription'] }), kind('subscriber'))).toBe(false);
    });
    it('후원 금액은 그 이상. 숫자로 견준다', () => {
        expect(pass(won(10000), kind('donation', '10000'))).toBe(true);
        expect(pass(won(9000), kind('donation', '10000'))).toBe(false);
    });
    it('1만 원 미만 후원은 후원이면서 1만 원 이상이 아닌 것', () => {
        const under = [kind('donation'), kind('donation', '10000', 'exclude')];
        expect(pass(won(9000), ...under)).toBe(true);
        expect(pass(won(10000), ...under)).toBe(false);
    });
    it('수나 구독 여부를 못 읽었으면 불일치 조건이 전원 매칭으로 뒤집히지 않는다', () => {
        expect(pass(chat({ kinds: ['donation'] }), kind('donation', '10000', 'exclude'))).toBe(false);
        expect(pass(chat({ unknownKinds: ['subscriber'] }), kind('subscriber', undefined, 'exclude'))).toBe(false);
        // 후원이 아닌 것은 확실하므로 그대로 맞는다
        expect(pass(chat({}), kind('donation', '10000', 'exclude'))).toBe(true);
    });
});

describe('min 다루기', () => {
    it('적은 글자에서 숫자만', () => {
        expect([toMin('10,000원'), toMin('0'), toMin(''), toMin('007')]).toEqual(['10000', undefined, undefined, '7']);
        expect(withMin(kind('donation', '5'), undefined)).not.toHaveProperty('min');
        expect([isValidMin('donation', '5'), isValidMin('donation', 5), isValidMin('donation', '0'), isValidMin('emote_only', '5')]).toEqual([true, false, false, false]);
    });
    it('카테고리를 바꾸면 뗀다', () => {
        expect(changeCategory(kind('donation', '5'), 'keyword', 'chzzk')).not.toHaveProperty('min');
    });
    it('수가 다르면 다른 필터', () => {
        expect(filterSignature(filter(kind('donation', '1000')))).not.toBe(filterSignature(filter(kind('donation', '5000'))));
        expect(filterSignature(filter(kind('donation', '1000')))).toBe(filterSignature(filter(kind('donation', '1000'))));
    });
    it('백업에서 받고, 틀린 수는 필터째 버린다', () => {
        const got = (min: unknown) => parseFilterImport(JSON.stringify([{ ...filter(kind('donation')), filters: [{ ...kind('donation'), min }] }]));
        expect(got('5000')).toMatchObject({ ok: true, skipped: 0, list: [{ filters: [{ min: '5000' }] }] });
        for (const bad of [5000, '-1', 'abc', '']) expect(got(bad)).toMatchObject({ ok: true, skipped: 1, list: [] });
    });
});

describe('글자', () => {
    const t = i18n.getFixedT('ko') as unknown as TFunction;
    it('목록 칩', () => {
        expect(kindChipLabel(t, 'subscriber')).toBe('구독자');
        expect(kindChipLabel(t, 'subscriber', '12')).toBe('구독자 12개월 이상');
        expect(kindChipLabel(t, 'donation', '10000')).toBe('후원 10,000원 이상');
    });
    it('확인 문장', () => {
        const say = (...rows: AtomicFilterElement[]) => sentenceText(filterSentence(t, 'include', rows));
        expect(say(kind('subscriber'))).toBe('구독자 채팅을 수집합니다.');
        expect(say(kind('subscriber', '12'))).toBe('12개월 이상 구독자 채팅을 수집합니다.');
        expect(say(kind('donation', '10000'))).toBe('10,000원 이상 후원 채팅을 수집합니다.');
        expect(say(kind('subscriber', undefined, 'exclude'))).toBe('구독자가 아닌 채팅을 수집합니다.');
    });
});

describe('AI JSON', () => {
    const ctx: AiContext = { platform: 'chzzk', badges: [], kinds: ['donation', 'subscriber', 'subscription', 'emote_only'], tabs: [], defaultTabName: '기본' };
    const read = (c: object) => parseAiJson(JSON.stringify({ filters: [{ action: 'include', conditions: [{ type: 'chat_kind', ...c }] }] }), ctx);
    it('min은 숫자나 글자로 받고, 틀리면 조건째 버린다', () => {
        for (const min of [12, '12']) expect(read({ value: 'subscriber', min })).toMatchObject({ ok: true, drafts: [{ rows: [{ value: 'subscriber', min: '12' }] }] });
        expect(read({ value: 'donation', min: -1 }).ok).toBe(false);
        expect(read({ value: 'emote_only', min: 3 }).ok).toBe(false);
    });
    it('프롬프트에 구독자와 min이 있다', () => {
        expect(buildAiPrompt(ctx)).toContain('subscriber: 구독자가 쓴 채팅');
        expect(buildAiPrompt(ctx, 'en')).toContain('"min": 12');
    });
});
