import { describe, it, expect } from 'vitest';
import i18n from '@/translate/i18n';
import type { AtomicFilterElement, FilterType } from '@/interfaces/filter';
import { filterSentence, sentenceText } from './sentence';

let n = 0;
const r = (category: AtomicFilterElement['category'], value: string, has = true, badgeName?: string): AtomicFilterElement =>
    ({ id: String(n++), category, value, type: has ? 'include' : 'exclude', ...(badgeName ? { badgeName } : {}) });
const MGR = (has = true) => r('badge', 'm', has, '역할: 채널 관리자');
const FIRST = (has = true) => r('badge', 'f', has, '후원 순위: 영광의 1등');
const NAME = (has = true) => r('name', '리제', has);
const KW = (has = true) => r('keyword', 'ㅋㅋ', has);
const KIND = (v: string, has = true) => r('kind', v, has);

const say = (lng: string, rows: AtomicFilterElement[], type: FilterType = 'include', channel?: { id: string; name: string }) =>
    sentenceText(filterSentence(i18n.getFixedT(lng), type, rows, channel));
const ko = (rows: AtomicFilterElement[], type: FilterType = 'include') => say('ko', rows, type);

describe('filterSentence (한국어)', () => {
    it('조건 하나', () => {
        expect(ko([MGR()])).toBe('채널 관리자 배지가 있는 채팅을 수집합니다.');
        expect(ko([MGR(false)])).toBe('채널 관리자 배지가 없는 채팅을 수집합니다.');
        expect(ko([NAME()])).toBe("닉네임이 '리제'인 채팅을 수집합니다.");
        expect(ko([NAME(false)])).toBe("'리제' 닉네임이 아닌 채팅을 수집합니다.");
        expect(ko([KW()])).toBe("'ㅋㅋ' 키워드가 포함된 채팅을 수집합니다.");
        expect(ko([KW(false)])).toBe("'ㅋㅋ' 키워드가 포함되지 않은 채팅을 수집합니다.");
    });

    it('채팅 종류는 끝 이름 자리를 바꾼다(채팅인 채팅이 되지 않게)', () => {
        expect(ko([KIND('donation')])).toBe('후원 채팅을 수집합니다.');
        expect(ko([KIND('emote_only')])).toBe('이모티콘만 있는 채팅을 수집합니다.');
        expect(ko([MGR(), KIND('donation')])).toBe('채널 관리자 배지가 있는 후원 채팅을 수집합니다.');
        expect(ko([MGR(), KIND('emote_only')])).toBe('채널 관리자 배지가 있고 이모티콘만 있는 채팅을 수집합니다.');
    });

    it('종류 아님은 받침에 맞는 조사로, 이모티콘만 아님은 긍정으로', () => {
        expect(ko([KIND('donation', false)])).toBe('후원이 아닌 채팅을 수집합니다.');
        expect(ko([KIND('bits', false)])).toBe('비트가 아닌 채팅을 수집합니다.');
        expect(ko([KIND('emote_only', false)])).toBe('텍스트가 포함된 채팅을 수집합니다.');
        expect(ko([KIND('donation'), KIND('emote_only', false)])).toBe('텍스트가 포함된 후원 채팅을 수집합니다.');
    });

    it('조건은 ~고로 잇고 마지막만 끝맺음꼴', () => {
        expect(ko([NAME(), MGR()])).toBe("닉네임이 '리제'이고 채널 관리자 배지가 있는 채팅을 수집합니다.");
        expect(ko([MGR(), KW()])).toBe("채널 관리자 배지가 있고 'ㅋㅋ' 키워드가 포함된 채팅을 수집합니다.");
        expect(ko([KW(), MGR()])).toBe("'ㅋㅋ' 키워드가 포함되어 있고 채널 관리자 배지가 있는 채팅을 수집합니다.");
        expect(ko([NAME(false), KW()])).toBe("'리제' 닉네임이 아니고 'ㅋㅋ' 키워드가 포함된 채팅을 수집합니다.");
        expect(ko([KW(false), MGR()])).toBe("'ㅋㅋ' 키워드가 포함되지 않고 채널 관리자 배지가 있는 채팅을 수집합니다.");
        expect(ko([KIND('donation', false), MGR()])).toBe('후원이 아니고 채널 관리자 배지가 있는 채팅을 수집합니다.');
        expect(ko([FIRST(), MGR(false)])).toBe('영광의 1등 배지가 있고 채널 관리자 배지가 없는 채팅을 수집합니다.');
        expect(ko([MGR(), KW(), KIND('donation')])).toBe("채널 관리자 배지가 있고 'ㅋㅋ' 키워드가 포함된 후원 채팅을 수집합니다.");
    });

    it('제외 필터와 적용 채널', () => {
        expect(ko([KW()], 'exclude')).toBe("'ㅋㅋ' 키워드가 포함된 채팅은 수집하지 않습니다.");
        expect(say('ko', [MGR()], 'include', { id: 'c', name: '나나양' })).toBe("'나나양' 채널에서 채널 관리자 배지가 있는 채팅을 수집합니다.");
    });

    it('값이 빈 조건은 빼고, 조건이 없으면 문장도 없다', () => {
        expect(ko([MGR(), r('keyword', '')])).toBe('채널 관리자 배지가 있는 채팅을 수집합니다.');
        expect(filterSentence(i18n.getFixedT('ko'), 'include', [r('keyword', '')])).toEqual([]);
    });

    it('고른 사람과 채널의 프로필 사진을 칩에 넘긴다', () => {
        const toks = filterSentence(i18n.getFixedT('ko'), 'include', [{ ...NAME(), userImage: 'https://p/user.png' }], { id: 'c', name: '나나양', image: 'https://p/ch.png' });
        expect(toks.filter(x => 'value' in x)).toEqual([
            { value: '나나양', quote: true, avatar: 'https://p/ch.png' },
            { value: '리제', quote: true, avatar: 'https://p/user.png' },
        ]);
    });

    it('강조와 값 칩', () => {
        const toks = filterSentence(i18n.getFixedT('ko'), 'include', [MGR(false)]);
        expect(toks).toContainEqual({ text: '없는', em: 'neg' });
        expect(toks).toContainEqual({ text: '수집합니다', em: 'strong' });
        expect(toks.find(x => 'value' in x)).toMatchObject({ value: '채널 관리자', quote: false, badge: { value: 'm' } });
    });
});

describe('filterSentence (다른 언어)', () => {
    it('영어는 조건을 뒤에 and로', () => {
        expect(say('en', [MGR(), KW()])).toBe("Collects chats that have the 채널 관리자 badge and contain 'ㅋㅋ'.");
        expect(say('en', [KW()], 'exclude')).toBe("Does not collect chats that contain 'ㅋㅋ'.");
    });

    it('모든 언어에 틀이 있다(키 이름이 그대로 나오지 않는다)', () => {
        const rows = [MGR(), NAME(false), KW(false), KIND('donation', false), KIND('bits', false), KIND('subscription', false), KIND('emote_only', false)];
        for (const lng of ['ko', 'en', 'ja', 'zh-CN', 'zh-TW', 'de', 'es', 'fr', 'pt-BR', 'ru', 'uk']) {
            for (const type of ['include', 'exclude'] as const) {
                for (const list of [rows, [KIND('donation')], [MGR(), KIND('emote_only')]]) {
                    const text = say(lng, list, type, { id: 'c', name: 'nana' });
                    expect(text, lng).not.toMatch(/filter_sentence|\{\{|<\/?[bn]>/);
                }
            }
        }
    });
});
