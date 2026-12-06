import { describe, it, expect } from 'vitest';
import { planFilters, planRequest, contextOf, takeTab, type JevAnswers, type PlanInput } from './plan';
import { buildQuestions, cutPoints, keywordSpans, spans, NO, type QuestionSpec } from './questions';
import type { BadgeInterface } from '@/interfaces/chat';

const badge = (channel: string, badgeName: string, url: string, note = ''): BadgeInterface => ({
    id: url, channel, badgeName, note, filterType: 'include', badgeSetId: '',
    badgeImage: { badge_img_url_1x: url, badge_img_url_2x: url, badge_img_url_4x: url },
});
const STREAMER = 'https://x/streamer.png';
const MANAGER = 'https://x/manager.png';
const input = (request: string, over: Partial<PlanInput> = {}): PlanInput => ({
    request, platform: 'chzzk',
    badges: [badge('역할', '스트리머', STREAMER), badge('역할', '채널 관리자', MANAGER), badge('후원 순위', '영광의 1등', 'https://x/1.png', '주간 후원 1위')],
    kinds: ['donation', 'subscription', 'emote_only'],
    tabs: [{ id: 'default', name: '' }, { id: 'don', name: '후원' }],
    defaultTabName: '기본',
    ...over,
});

/** 차수마다 정해 둔 답을 돌려주는 가짜 Jev. 받은 질문도 남긴다(사전으로 만들어지는지 같이 본다) */
function fake(steps: JevAnswers[], req: PlanInput) {
    const asked: Record<string, QuestionSpec>[] = [];
    const ctx = contextOf(req);
    return {
        asked,
        ask: async (specs: Record<string, QuestionSpec>, request: string) => {
            buildQuestions(specs, { ...ctx, request });
            asked.push(specs);
            return steps[asked.length - 1] ?? {};
        },
    };
}

const r1 = (over: JevAnswers = {}): JevAnswers => ({
    action: { choice: 'collect' }, hasKeyword: { noul: 0.1 }, hasName: { noul: 0.1 }, keyword: { choice: NO }, name: { choice: NO },
    kind: { choice: NO }, hasBadge: { noul: 0.9 }, twoBadges: { noul: 0.1 }, tab: { choice: NO }, ...over,
});

describe('planFilters', () => {
    it('배지 하나: 3차까지, 메모는 문장', async () => {
        const req = input('매니저 채팅만 모아줘');
        const f = fake([r1(), { badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(f.asked).toHaveLength(3);
        expect(d).toHaveLength(1);
        expect(d[0]).toMatchObject({ type: 'include', note: '매니저 채팅만 모아줘' });
        expect(d[0].rows.map(r => [r.category, r.type, r.value])).toEqual([['badge', 'include', MANAGER]]);
    });
    it('배지 조건이 없으면 배지 목록을 보내지 않는다', async () => {
        const req = input("'ㅋㅋ' 들어간 채팅은 빼줘");
        const f = fake([r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, hasKeyword: { noul: 0.9 }, keyword: { choice: 'ㅋㅋ' } }), { p0: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(f.asked).toHaveLength(2);
        expect(f.asked[1]).not.toHaveProperty('badge');
        expect(d[0]).toMatchObject({ type: 'exclude' });
        expect(d[0].rows.map(r => [r.category, r.type, r.value])).toEqual([['keyword', 'include', 'ㅋㅋ']]);
    });
    it('하나라도 가진 배지 둘은 필터 둘, 탭과 채팅 종류', async () => {
        const req = input('후원 탭에 스트리머와 매니저 후원 채팅');
        const f = fake([
            r1({ twoBadges: { noul: 0.9 }, kind: { choice: 'donation' }, tab: { choice: 't1' } }),
            { badge: { choice: '스트리머' }, p0: { choice: 'has' } },
            { p0: { choice: 'has' }, badge: { choice: '채널 관리자' }, join: { choice: 'any' }, kindAlso: { noul: 0.9 } },
            { p0: { choice: 'has' } },
        ], req);
        const d = await planFilters(req, f.ask);
        expect(f.asked[2]).toHaveProperty('kindAlso');
        expect(d).toHaveLength(2);
        expect(d.map(x => x.tabId)).toEqual(['don', 'don']);
        expect(d.map(x => x.rows.map(r => r.value))).toEqual([[STREAMER, 'donation'], [MANAGER, 'donation']]);
    });
    it('모두 가진 배지 둘, 불일치 배지는 필터 하나', async () => {
        const req = input('스트리머는 빼고 매니저만');
        const f = fake([
            r1({ twoBadges: { noul: 0.9 } }),
            { badge: { choice: '채널 관리자' } },
            { p0: { choice: 'has' }, badge: { choice: '스트리머' }, join: { choice: 'all' } },
            { p0: { choice: 'lacks' } },
        ], req);
        const d = await planFilters(req, f.ask);
        expect(d).toHaveLength(1);
        expect(d[0].rows.map(r => [r.value, r.type])).toEqual([[MANAGER, 'include'], [STREAMER, 'exclude']]);
    });
    it('필터 요청이 아니면 1차에서 멈춘다', async () => {
        const req = input('채팅창 글씨 좀 키워줘');
        const f = fake([r1({ action: { choice: 'none' }, hasBadge: { noul: 0.1 } })], req);
        expect(await planFilters(req, f.ask)).toEqual([]);
        expect(f.asked).toHaveLength(1);
    });
    it('이름만 말해 필터 요청이 아니라고 해도 배지 조건이 뚜렷하면 모은다', async () => {
        const req = input('주간 후원 1위 배지');
        const f = fake([r1({ action: { choice: 'none', probabilities: { collect: 0.15, exclude: 0.01, none: 0.84 } }, hasBadge: { noul: 0.97 } }),
            { badge: { choice: NO, probabilities: { '영광의 1등': 0.4, [NO]: 0.5 } } }, { p0: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(d[0]).toMatchObject({ type: 'include' });
        expect(d[0].rows.map(r => r.value)).toEqual(['https://x/1.png']);
    });
    it('모으기와 빼기가 반반이면 만들지 않는다', async () => {
        const req = input('후원 알림은 빼고');
        const f = fake([r1({ action: { choice: 'collect', probabilities: { collect: 0.55, exclude: 0.44, none: 0.01 } }, kind: { choice: 'donation' } })], req);
        expect(await planFilters(req, f.ask)).toEqual([]);
    });
        it('트위치는 배지와 탭 질문이 없다', async () => {
        const req = input('nightbot 채팅 빼', { platform: 'twitch', badges: [], kinds: ['bits', 'subscription', 'emote_only'], tabs: [{ id: 'default', name: '' }] });
        const f = fake([r1({ action: { choice: 'exclude' }, hasName: { noul: 0.9 }, name: { choice: 'nightbot' } }), { p0: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(Object.keys(f.asked[0])).not.toContain('hasBadge');
        expect(Object.keys(f.asked[0])).not.toContain('tab');
        expect(d[0].rows.map(r => [r.category, r.value])).toEqual([['name', 'nightbot']]);
    });
    it('닉네임 조건이 없다고 해도 다른 조건이 없고 아이디 꼴을 확실히 골랐으면 닉네임으로', async () => {
        const req = input('Streamlabs 채팅 빼', { platform: 'twitch', badges: [], kinds: ['bits', 'subscription', 'emote_only'], tabs: [{ id: 'default', name: '' }] });
        const name = (choice: string, p: number) => ({ name: { choice, probabilities: { [choice]: p, [NO]: 1 - p } } });
        const f = fake([r1({ action: { choice: 'exclude' }, hasName: { noul: 0.05 }, ...name('Streamlabs', 0.85) }), { p0: { choice: 'has' } }], req);
        expect((await planFilters(req, f.ask))[0].rows.map(r => [r.category, r.value])).toEqual([['name', 'Streamlabs']]);
        const g = fake([r1({ action: { choice: 'exclude' }, hasName: { noul: 0.05 }, ...name('홍길동', 0.85) })], req);
        expect(await planFilters(req, g.ask)).toEqual([]);
    });
});

describe('takeTab', () => {
    it('말한 탭을 찾고 문장에서 지운다', () => {
        expect(takeTab(input('후원 탭에 매니저 채팅'))).toMatchObject({ request: '매니저 채팅', tab: { id: 'don' } });
        expect(takeTab(input('기본탭으로 매니저 채팅'))).toMatchObject({ request: '매니저 채팅', tab: { id: 'default' } });
        expect(takeTab(input('매니저 채팅은 후원 탭으로'))).toMatchObject({ request: '매니저 채팅은', tab: { id: 'don' } });
    });
    it('없는 탭은 말만 지우고, 낱말 가운데는 탭으로 보지 않는다', () => {
        expect(takeTab(input('게임 탭에 매니저 채팅'))).toEqual({ request: '매니저 채팅' });
        expect(takeTab(input('추가후원 탭에 매니저 채팅')).tab).toBeUndefined();
        expect(takeTab(input('탭댄스 채팅 모아'))).toEqual({ request: '탭댄스 채팅 모아' });
    });
});

describe('planRequest', () => {
    it('자를 자리가 없으면 쪼개기를 묻지 않는다', async () => {
        const req = input('매니저 채팅만 모아줘');
        const f = fake([r1(), { badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' } }], req);
        expect((await planRequest(req, f.ask)).drafts).toHaveLength(1);
        expect(f.asked[0]).toHaveProperty('action');
    });
    it('Jev가 아니라고 하면 한 필터로 둔다', async () => {
        const req = input('스트리머는 빼고 매니저만');
        expect(cutPoints(req.request)).toEqual([8]);
        const f = fake([{ s0: { noul: 0.2 } }, r1({ twoBadges: { noul: 0.9 } }), { badge: { choice: '채널 관리자' } },
            { p0: { choice: 'has' }, badge: { choice: '스트리머' }, join: { choice: 'all' } }, { p0: { choice: 'lacks' } }], req);
        const { drafts: d } = await planRequest(req, f.ask);
        expect(d).toHaveLength(1);
        expect(d[0].rows).toHaveLength(2);
    });
    it('조각이 넷을 넘으면 뒤는 버린다', async () => {
        const req = input('매니저 채팅 모으고, 스트리머 채팅 모으고, 후원 채팅 모으고, 구독 알림 모으고, ㅋㅋ 들어간 건 빼');
        const asked: string[] = [];
        const ask = async (specs: Record<string, QuestionSpec>, request: string): Promise<JevAnswers> => {
            asked.push(request);
            if ('s0' in specs) return Object.fromEntries(Object.keys(specs).map(k => [k, { noul: 0.9 }]));
            return r1({ action: { choice: 'none' }, hasBadge: { noul: 0.1 } });
        };
        await planRequest(req, ask);
        expect(asked.slice(1)).toEqual(['매니저 채팅 모으고', '스트리머 채팅 모으고', '후원 채팅 모으고', '구독 알림 모으고']);
    });
    it('자른 조각마다 필터를 만들고 메모는 문장 전체', async () => {
        const req = input("매니저 채팅은 모으고 'ㅋㅋ' 들어간 건 빼줘");
        const asked: string[] = [];
        const ask = async (specs: Record<string, QuestionSpec>, request: string): Promise<JevAnswers> => {
            asked.push(request);
            if ('s0' in specs) return { s0: { noul: 0.9 } };
            const manager = request.startsWith('매니저');
            if ('action' in specs) return manager
                ? r1()
                : r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, hasKeyword: { noul: 0.9 }, keyword: { choice: 'ㅋㅋ' } });
            if ('badge' in specs) return { badge: { choice: '채널 관리자' } };
            return { p0: { choice: 'has' } };
        };
        const { drafts: d } = await planRequest(req, ask);
        expect(asked).toContain('매니저 채팅은 모으고');
        expect(asked).toContain("'ㅋㅋ' 들어간 건 빼줘");
        expect(d.map(x => [x.type, x.rows.map(r => r.value)])).toEqual([['include', [MANAGER]], ['exclude', ['ㅋㅋ']]]);
        expect(d.every(x => x.note === req.request)).toBe(true);
    });
    it('수정, 삭제 요청은 만들지 않고 알리며 다른 조각은 만든다', async () => {
        const req = input('ㅋㅋ 필터는 지우고 매니저 채팅 모아줘');
        const ask = async (specs: Record<string, QuestionSpec>, request: string): Promise<JevAnswers> => {
            if ('s0' in specs) return Object.fromEntries(Object.keys(specs).map(k => [k, { noul: 0.9 }]));
            if ('action' in specs) return request.startsWith('ㅋㅋ') ? r1({ action: { choice: 'edit' } }) : r1();
            if ('badge' in specs) return { badge: { choice: '채널 관리자' } };
            return { p0: { choice: 'has' } };
        };
        const plan = await planRequest(req, ask);
        expect(plan.edit).toBe(true);
        expect(plan.drafts.map(x => x.rows.map(r => r.value))).toEqual([[MANAGER]]);
    });
    it('자를 자리는 문맥으로 검사한다', () => {
        const ctx = contextOf(input('매니저 채팅, 후원 채팅'));
        expect(() => buildQuestions({ s: { t: 'split', at: 7 } }, ctx)).not.toThrow();
        expect(() => buildQuestions({ s: { t: 'split', at: 3 } }, ctx)).toThrow();
    });
});

describe('questions', () => {
    const ctx = contextOf(input('매니저가 쓴 "공지" 채팅'));
    it('키워드 보기는 문장에서 뽑는다', () => {
        expect(spans('매니저가 쓴 "공지" 채팅')).toEqual(expect.arrayContaining(['공지', '매니저', '매니저가 쓴']));
    });
    it('문맥에 없는 값은 던진다', () => {
        expect(() => buildQuestions({ p: { t: 'pol', cat: 'keyword', value: '아무 글' } }, ctx)).toThrow();
        expect(() => buildQuestions({ p: { t: 'pol', cat: 'badge', value: '없는 배지' } }, ctx)).toThrow();
        expect(() => buildQuestions({ b: { t: 'badge', except: '없는 배지' } }, ctx)).toThrow();
        expect(() => buildQuestions({ x: { t: 'nope' } as never }, ctx)).toThrow();
        expect(() => buildQuestions({}, ctx)).toThrow();
    });
    it('따옴표나 "~라는 글자"가 있으면 키워드 보기는 그것만', () => {
        expect(keywordSpans('매니저가 쓴 "공지" 채팅')).toEqual(['공지']);
        expect(keywordSpans('매니저가 쓴 공지 라는 글자 있는 채팅')).toContain('공지');
        expect(keywordSpans('매니저가 쓴 공지 라는 글자 있는 채팅')).not.toContain('매니저가 쓴');
        expect(keywordSpans('광고 채팅 빼')).toEqual(spans('광고 채팅 빼'));
    });
    it('"~고 싶어"는 자르지 않고 "근데"는 자른다', () => {
        const t = '파트너 채팅만 모아보고 싶어 근데 후원 알림은 빼고.';
        expect(cutPoints(t).map(at => t.slice(0, at).trim())).toEqual(['파트너 채팅만 모아보고 싶어']);
    });
    it('붙은 자를 자리는 하나만', () => {
        expect(cutPoints('매니저 채팅 모으고, 후원 채팅도')).toHaveLength(1);
    });
    it('낱말 묶음은 "채팅"과 동작 말을 넘지 않는다', () => {
        expect(spans('후원 메시지 빼줘')).toEqual(['후원', '후원 메시지', '메시지']);
        expect(spans('ㅋㅋ 채팅 없애줘')).toEqual(['ㅋㅋ']);
        expect(spans('hide donation messages')).not.toContain('hide donation messages');
    });
    it('배지 보기는 목록 그대로, 별칭 설명 포함', () => {
        const q = buildQuestions({ b: { t: 'badge' } }, ctx).b;
        expect(Object.keys(q.criteria!)).toEqual(['스트리머', '채널 관리자', '영광의 1등', NO]);
        expect(q.criteria!['채널 관리자']).toContain('매니저');
        expect(q.criteria!['영광의 1등']).toContain('주간 후원 1위');
    });
});
