import { describe, it, expect } from 'vitest';
import { CUT, planFilters, planRequest, contextOf, takeTab, type Hint, type JevAnswers, type PlanInput } from './plan';
import { buildQuestions, cutPoints, quoted, spans, NO, type QuestionSpec } from './questions';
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
    action: { choice: 'collect' }, hasKeyword: { noul: 0.1 }, hasName: { noul: 0.1 },
    kind: { choice: NO }, hasBadge: { noul: 0.9 }, twoBadges: { noul: 0.1 }, tab: { choice: NO }, ...over,
});

describe('planFilters', () => {
    it('배지 하나: 3차까지, 메모는 비운다', async () => {
        const req = input('매니저 채팅만 모아줘');
        const f = fake([r1(), { badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(f.asked).toHaveLength(3);
        expect(d).toHaveLength(1);
        expect(d[0]).toMatchObject({ type: 'include' });
        expect(d[0].note).toBeUndefined();
        expect(d[0].rows.map(r => [r.category, r.type, r.value])).toEqual([['badge', 'include', MANAGER]]);
    });
    it('배지 조건이 없으면 배지 목록을 보내지 않는다', async () => {
        const req = input("'ㅋㅋ' 들어간 채팅은 빼줘");
        const f = fake([r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, hasKeyword: { noul: 0.9 }, q0: { choice: 'keyword' } }), { p0: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(f.asked).toHaveLength(2);
        expect(f.asked[1]).not.toHaveProperty('badge');
        expect(d[0]).toMatchObject({ type: 'exclude' });
        expect(d[0].rows.map(r => [r.category, r.type, r.value])).toEqual([['keyword', 'include', 'ㅋㅋ']]);
    });
    describe('닉네임과 함께 고른 채팅 종류는 뚜렷할 때만 조건으로 쓴다', () => {
        const rows = async (request: string, kind: JevAnswers[string]) => {
            const req = input(request);
            const f = fake([r1({ hasBadge: { noul: 0.1 }, hasName: { noul: 0.8 }, name: { choice: '고차비' }, kind }), { p0: { choice: 'has' }, p1: { choice: 'has' } }], req);
            return (await planFilters(req, f.ask)).map(d => d.rows.map(r => [r.category, r.value]));
        };
        it('돈처럼 들리는 닉네임을 후원으로도 읽으면 닉네임만', async () => {
            expect(await rows('고차비 채팅만 모아줘', { choice: 'donation', probabilities: { donation: 0.54, [NO]: 0.39 } })).toEqual([[['name', '고차비']]]);
        });
        it('후원을 정말 말하면 둘 다', async () => {
            expect(await rows('고차비가 후원한 채팅만', { choice: 'donation', probabilities: { donation: 0.97, [NO]: 0.03 } })).toEqual([[['name', '고차비'], ['kind', 'donation']]]);
        });
        it('이모티콘만은 맞는 답도 확률이 낮아 1위면 받는다', async () => {
            expect(await rows('고차비 채팅 중 이모티콘만 있는 채팅', { choice: 'emote_only', probabilities: { emote_only: 0.55, [NO]: 0.45 } })).toEqual([[['name', '고차비'], ['kind', 'emote_only']]]);
        });
    });
    describe('닉네임과 채팅 종류에 배지까지 겹치면 낱말마다 역할을 물어 가른다', () => {
        const first = r1({ hasBadge: { noul: 0.85 }, hasName: { noul: 0.9 }, name: { choice: '홍길동' }, kind: { choice: 'donation', probabilities: { donation: 0.98 } } });
        const pols = { p0: { choice: 'has' }, p1: { choice: 'has' } };
        const none = { choice: NO, probabilities: { badge: 0.1 } };
        it('배지인 낱말이 없으면 배지 조건을 버리고, 배지를 못 찾았다는 안내도 띄우지 않는다', async () => {
            const req = input('홍길동이 후원한 채팅만');
            const f = fake([first, { r0: none, r1: { choice: 'kind', probabilities: { kind: 0.8, badge: 0.2 } }, r2: none }, pols], req);
            const hints = new Set<Hint>();
            const d = await planFilters(req, f.ask, hints);
            expect(Object.keys(f.asked[1])).toEqual(['r0', 'r1', 'r2']);
            expect(f.asked[2]).not.toHaveProperty('badge');
            expect([...hints]).toEqual([]);
            expect(d.map(x => x.rows.map(r => [r.category, r.value]))).toEqual([[['name', '홍길동'], ['kind', 'donation']]]);
        });
        it('배지인 낱말이 있으면 배지를 그대로 묻는다', async () => {
            const req = input('매니저 홍길동이 후원한 채팅');
            const f = fake([first, { r0: { choice: 'badge', probabilities: { badge: 0.9 } }, r1: none, r2: none, r3: none }, { ...pols, badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' }, kindAlso: { noul: 0.9 } }], req);
            const d = await planFilters(req, f.ask);
            expect(d[0].rows.map(r => r.category)).toEqual(['badge', 'name', 'kind']);
        });
        it('겹치지 않으면 더 묻지 않는다', async () => {
            const req = input('홍길동이 후원한 채팅만');
            const f = fake([{ ...first, hasBadge: { noul: 0.2 } }, pols], req);
            await planFilters(req, f.ask);
            expect(f.asked).toHaveLength(2);
        });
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
        const hints = new Set<Hint>();
        expect(await planFilters(req, f.ask, hints)).toEqual([]);
        expect([...hints]).toEqual(['action']);
    });
    it('따옴표가 없으면 1차에 낱말 보기에서 키워드와 닉네임을 함께 고른다', async () => {
        const req = input('ㅋㅋ 들어간 채팅 빼');
        const f = fake([r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, hasKeyword: { noul: 0.9 }, keyword: { choice: 'ㅋㅋ' }, name: { choice: NO } }), { p0: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(f.asked[0]).toMatchObject({ keyword: { t: 'keyword' }, name: { t: 'name' } });
        expect(d.map(x => [x.type, x.rows.map(r => [r.category, r.value])])).toEqual([['exclude', [['keyword', 'ㅋㅋ']]]]);
    });
    it('글자 조건을 뚜렷하게 말했는데 값을 못 고르면 만들지 않고 안내한다', async () => {
        const req = input('매니저가 쓴 ㅋㅋ 채팅');
        const f = fake([r1({ hasKeyword: { noul: 0.8 }, keyword: { choice: NO } })], req);
        const hints = new Set<Hint>();
        expect(await planFilters(req, f.ask, hints)).toEqual([]);
        expect([...hints]).toEqual(['quote']);
        expect(f.asked).toHaveLength(1);
    });
    it('따옴표 없이 고른 값이 있으면 guessed', async () => {
        const req = input('ㅋㅋ 들어간 채팅 빼');
        const f = fake([r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, hasKeyword: { noul: 0.9 }, keyword: { choice: 'ㅋㅋ' } }), { p0: { choice: 'has' } }], req);
        expect(await planRequest(req, f.ask)).toMatchObject({ hints: [], guessed: true });
        const q = input('"ㅋㅋ" 들어간 채팅 빼');
        const g = fake([r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, q0: { choice: 'keyword' } }), { p0: { choice: 'has' } }], q);
        const plan = await planRequest(q, g.ask);
        expect(plan.guessed).toBeUndefined();
        expect(g.asked[0]).not.toHaveProperty('keyword');
    });
    it('따옴표 없는 채널 이름은 낱말에서 고르고 같은 값의 닉네임 조건은 뺀다', async () => {
        const req = input('나나양 채널에서 매니저 채팅만 모아줘');
        const f = fake([r1({ channel: { noul: 0.9 }, channelName: { choice: '나나양' }, hasName: { noul: 0.6 }, name: { choice: '나나양' } }), { badge: { choice: '채널 관리자' }, p0: { choice: 'has' } }, { p0: { choice: 'has' } }], req);
        const plan = await planRequest(req, f.ask);
        expect(plan).toMatchObject({ channel: '나나양', hints: [], guessed: true });
        expect(plan.drafts.map(x => x.rows.map(r => r.value))).toEqual([[MANAGER]]);
    });
    it('값만 입력하면(모으거나 빼라는 말이 없으면) 만들지 않는다', async () => {
        for (const text of ['매', "'ㅋㅋ'"]) {
            const req = input(text);
            const f = fake([r1({ hasBadge: { noul: 0.1 }, hasKeyword: { noul: 0.81 }, keyword: { choice: text.replace(/'/g, '') }, q0: { choice: 'keyword' } }), { p0: { choice: 'has' } }], req);
            expect(await planRequest(req, f.ask)).toEqual({ drafts: [], hints: [] });
            expect(f.asked).toHaveLength(1);
        }
    });
    describe('따옴표 없는 값을 닉네임으로도 채널로도 고르면 무엇인지 따로 묻는다', () => {
        const req = input('리제 채팅만 모아보고 싶어');
        const first = r1({ hasBadge: { noul: 0.1 }, hasName: { noul: 0.8 }, name: { choice: '리제' }, channel: { noul: 0.76 }, channelName: { choice: '리제' } });
        const run = (term: JevAnswers['term']) => {
            const f = fake([first, { p0: { choice: 'has' } }, { term }], req);
            return planRequest(req, f.ask).then(plan => ({ plan, asked: f.asked }));
        };
        it('조건 쪽이 앞서면 닉네임 조건으로 만들고 채널은 넣지 않는다', async () => {
            const { plan, asked } = await run({ choice: 'name', probabilities: { name: 0.68, keyword: 0.12, channel: 0.19, [NO]: 0.01 } });
            expect(asked[2]).toEqual({ term: { t: 'term', value: '리제' } });
            expect(plan.channel).toBeUndefined();
            expect(plan.drafts.map(x => x.rows.map(r => [r.category, r.value]))).toEqual([[['name', '리제']]]);
        });
        it('채널 쪽이 앞서도 남는 조건이 없으면 만들지 않고 값과 함께 안내한다', async () => {
            const { plan } = await run({ choice: 'channel', probabilities: { name: 0.13, keyword: 0.08, channel: 0.78 } });
            expect(plan).toEqual({ drafts: [], hints: ['term'], term: '리제' });
        });
        it('둘이 비슷하면 만들지 않고 안내한다', async () => {
            const { plan } = await run({ choice: 'channel', probabilities: { name: 0.38, keyword: 0.09, channel: 0.53 } });
            expect(plan).toEqual({ drafts: [], hints: ['term'], term: '리제' });
        });
        it('닉네임 조건을 못 잡아 채널만 남아도 값과 함께 안내한다', async () => {
            const r = input('리제 방송에서 리제 채팅만 모아줘');
            const f = fake([r1({ hasBadge: { noul: 0.1 }, hasName: { noul: 0.31 }, name: { choice: '리제' }, channel: { noul: 0.93 }, channelName: { choice: '리제' } }), { badge: { choice: NO } }], r);
            expect(await planRequest(r, f.ask)).toEqual({ drafts: [], hints: ['term'], term: '리제' });
        });
        it('문장에 두 번 나오면 채널이자 조건이라 묻지 않고 둘 다 둔다', async () => {
            const r = input('리제 방송에서 리제 채팅만 모아줘');
            const f = fake([r1({ hasBadge: { noul: 0.1 }, hasName: { noul: 0.9 }, name: { choice: '리제' }, channel: { noul: 0.87 }, channelName: { choice: '리제' } }), { p0: { choice: 'has' } }], r);
            const plan = await planRequest(r, f.ask);
            expect(f.asked.some(x => 'term' in x)).toBe(false);
            expect(plan).toMatchObject({ channel: '리제', hints: [] });
            expect(plan.drafts.map(x => x.rows.map(r => [r.category, r.value]))).toEqual([[['name', '리제']]]);
        });
        it('겹치지 않으면 묻지 않는다', async () => {
            const r = input('나나양 채널에서 매니저 채팅만 모아줘');
            const f = fake([r1({ channel: { noul: 0.9 }, channelName: { choice: '나나양' } }), { badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' } }], r);
            const plan = await planRequest(r, f.ask);
            expect(f.asked.some(x => 'term' in x)).toBe(false);
            expect(plan).toMatchObject({ channel: '나나양', hints: [] });
        });
    });
    describe('따옴표 없이 고른 값을 기준으로 나머지 낱말도 같은 값인지 묻는다', () => {
        const req = input('지누 나나양 탬탬버린 세 명의 채팅을 모아줘');
        const first = r1({ hasBadge: { noul: 0.1 }, hasName: { noul: 0.9 }, name: { choice: '지누' } });
        it('2차에 낱말마다 끼워 묻고, 새 값이 있으면 방향만 한 번 더 묻는다', async () => {
            const f = fake([first, { p0: { choice: 'has' }, an1: { noul: 0.9 }, an2: { noul: 0.8 }, an3: { noul: 0.1 } }, { p0: { choice: 'has' }, p1: { choice: 'has' } }], req);
            const d = await planFilters(req, f.ask);
            expect(f.asked[1]).toMatchObject({ an1: { t: 'also', cat: 'name', anchor: '지누', at: 1 } });
            expect(f.asked[1]).not.toHaveProperty('an0');
            expect(f.asked).toHaveLength(3);
            expect(d.map(x => x.rows.map(r => r.value))).toEqual([['지누'], ['나나양'], ['탬탬버린']]);
        });
        it('같은 값이 더 없으면 호출이 늘지 않는다', async () => {
            const f = fake([first, { p0: { choice: 'has' } }], req);
            expect(await planFilters(req, f.ask)).toHaveLength(1);
            expect(f.asked).toHaveLength(2);
        });
        it('따옴표 값이면 묻지 않는다', async () => {
            const q = input("'지누' 채팅 모아줘");
            const f = fake([r1({ hasBadge: { noul: 0.1 }, q0: { choice: 'name' } }), { p0: { choice: 'has' } }], q);
            await planFilters(q, f.ask);
            expect(Object.keys(f.asked[1]).some(k => k.startsWith('a'))).toBe(false);
        });
        it('낱말 끝 조사를 뗀 값으로 넣는다', async () => {
            const r = input('지누랑 나나양이 쓴 채팅 모아');
            const f = fake([r1({ hasBadge: { noul: 0.1 }, hasName: { noul: 0.9 }, name: { choice: '지누' } }),
                { p0: { choice: 'has' }, an1: { noul: 0.9 } }, { p0: { choice: 'has' } }], r);
            expect((await planFilters(r, f.ask)).map(x => x.rows.map(r => r.value))).toEqual([['지누'], ['나나양']]);
        });
    });
    it('글자를 늘어놓으면 하나라도 들어간 채팅이라 필터를 나누고, 없는 쪽은 한 필터', async () => {
        const req = input("'ㅋㅋ', 'ㅎㅎ' 들어간 채팅 빼");
        const two = (pol: string) => fake([r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, q0: { choice: 'keyword' }, q1: { choice: 'keyword' } }),
            { p0: { choice: pol }, p1: { choice: pol } }], req);
        expect((await planFilters(req, two('has').ask)).map(x => x.rows.map(r => r.value))).toEqual([['ㅋㅋ'], ['ㅎㅎ']]);
        expect((await planFilters(req, two('lacks').ask)).map(x => x.rows.map(r => r.value))).toEqual([['ㅋㅋ', 'ㅎㅎ']]);
    });
    it('따옴표 값마다 키워드인지 닉네임인지 묻는다', async () => {
        const req = input('"홍길동"이 쓴 "공지" 채팅 모아');
        const f = fake([r1({ hasBadge: { noul: 0.1 }, q0: { choice: 'name' }, q1: { choice: 'keyword' } }), { p0: { choice: 'has' }, p1: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(f.asked[0]).toMatchObject({ q0: { t: 'quote', value: '홍길동' }, q1: { t: 'quote', value: '공지' } });
        expect(d[0].rows.map(r => [r.category, r.value])).toEqual([['name', '홍길동'], ['keyword', '공지']]);
    });
    it('닉네임 둘은 필터 둘(한 사람이 두 닉네임일 수 없다), 둘 다 아닌 쪽은 한 필터', async () => {
        const req = input("'나나양', '홍길동' 닉네임을 가진 채팅을 모아줘");
        const two = (p0: string, p1: string) => fake([r1({ hasBadge: { noul: 0.1 }, q0: { choice: 'name' }, q1: { choice: 'name' } }),
            { p0: { choice: p0 }, p1: { choice: p1 } }], req);
        const d = await planFilters(req, two('has', 'has').ask);
        expect(d.map(x => x.rows.map(r => r.value))).toEqual([['나나양'], ['홍길동']]);
        const e = await planFilters(req, two('lacks', 'lacks').ask);
        expect(e.map(x => x.rows.map(r => [r.value, r.type]))).toEqual([[['나나양', 'exclude'], ['홍길동', 'exclude']]]);
    });
    it('따옴표 값이 닉네임인지 글자인지 애매해도 더 그럴듯한 쪽으로 채운다', async () => {
        const req = input("'nightbot' 빼");
        const f = fake([r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, q0: { choice: 'keyword', probabilities: { keyword: 0.55, name: 0.43, [NO]: 0.02 } } }), { p0: { choice: 'has' } }], req);
        expect((await planFilters(req, f.ask))[0].rows.map(r => r.category)).toEqual(['keyword']);
        const g = fake([r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, q0: { choice: 'name', probabilities: { keyword: 0.14, name: 0.85, [NO]: 0.01 } } }), { p0: { choice: 'has' } }], req);
        expect((await planFilters(req, g.ask))[0].rows.map(r => r.category)).toEqual(['name']);
    });
    it('배지를 뚜렷하게 말했는데 목록에서 못 찾으면 만들지 않는다', async () => {
        const req = input('구독 12개월 배지 단 사람 "ㅋㅋ"');
        const f = fake([r1({ q0: { choice: 'keyword' } }), { badge: { choice: NO, probabilities: { [NO]: 0.95 } }, p0: { choice: 'has' } }], req);
        const hints = new Set<Hint>();
        expect(await planFilters(req, f.ask, hints)).toEqual([]);
        expect([...hints]).toEqual(['badge']);
    });
        it('트위치는 배지와 탭 질문이 없다', async () => {
        const req = input('"nightbot" 채팅 빼', { platform: 'twitch', badges: [], kinds: ['bits', 'subscription', 'emote_only'], tabs: [{ id: 'default', name: '' }] });
        const f = fake([r1({ action: { choice: 'exclude' }, hasName: { noul: 0.9 }, q0: { choice: 'name' } }), { p0: { choice: 'has' } }], req);
        const d = await planFilters(req, f.ask);
        expect(Object.keys(f.asked[0])).not.toContain('hasBadge');
        expect(Object.keys(f.asked[0])).not.toContain('tab');
        expect(d[0].rows.map(r => [r.category, r.value])).toEqual([['name', 'nightbot']]);
    });
});

describe('takeTab', () => {
    it('말한 탭을 찾고 문장에서 지운다', () => {
        expect(takeTab(input('후원 탭에 매니저 채팅'))).toMatchObject({ request: '매니저 채팅', tab: { id: 'don' } });
        expect(takeTab(input('기본탭으로 매니저 채팅'))).toMatchObject({ request: '매니저 채팅', tab: { id: 'default' } });
        expect(takeTab(input('매니저 채팅은 후원 탭으로'))).toMatchObject({ request: '매니저 채팅은', tab: { id: 'don' } });
    });
    it('없는 탭은 말만 지우고, 낱말 가운데는 탭으로 보지 않는다', () => {
        expect(takeTab(input('게임 탭에 매니저 채팅'))).toEqual({ request: '매니저 채팅', unknown: '게임' });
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
    it('조각이 넷을 넘으면 조각을 묻지 않고 만들지 않는다', async () => {
        const req = input('매니저 채팅 모으고, 스트리머 채팅 모으고, 후원 채팅 모으고, 구독 알림 모으고, ㅋㅋ 들어간 건 빼');
        const asked: string[] = [];
        const ask = async (specs: Record<string, QuestionSpec>, request: string): Promise<JevAnswers> => {
            asked.push(request);
            if ('s0' in specs) return Object.fromEntries(Object.keys(specs).filter(k => k.startsWith('s')).map(k => [k, { noul: 0.9 }]));
            return r1({ action: { choice: 'none' }, hasBadge: { noul: 0.1 } });
        };
        const plan = await planRequest(req, ask);
        expect(plan).toEqual({ drafts: [], hints: ['parts'] });
        expect(asked).toHaveLength(1);
    });
    it('자른 조각마다 필터를 만든다', async () => {
        const req = input("매니저 채팅은 모으고 'ㅋㅋ' 들어간 건 빼줘");
        const asked: string[] = [];
        const ask = async (specs: Record<string, QuestionSpec>, request: string): Promise<JevAnswers> => {
            asked.push(request);
            if ('s0' in specs) return { s0: { noul: 0.9 }, q0: { choice: 'keyword' } };
            const manager = request.startsWith('매니저');
            if ('action' in specs) return manager
                ? r1()
                : r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 }, hasKeyword: { noul: 0.9 } });
            if ('badge' in specs) return { badge: { choice: '채널 관리자' } };
            return { p0: { choice: 'has' } };
        };
        const { drafts: d } = await planRequest(req, ask);
        expect(asked).toContain('매니저 채팅은 모으고');
        expect(asked).toContain("'ㅋㅋ' 들어간 건 빼줘");
        expect(d.map(x => [x.type, x.rows.map(r => r.value)])).toEqual([['include', [MANAGER]], ['exclude', ['ㅋㅋ']]]);
    });
    describe('앞 조각에서 말한 탭은 뒤 조각에도 이어진다', () => {
        const run = async (text: string) => {
            const ask = async (specs: Record<string, QuestionSpec>, request: string): Promise<JevAnswers> => {
                if ('s0' in specs) return { s0: { noul: 0.9 }, q0: { choice: 'keyword' } };
                if ('action' in specs) return request.includes('매니저') ? r1() : r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.1 } });
                if ('badge' in specs) return { badge: { choice: '채널 관리자' } };
                return { p0: { choice: 'has' } };
            };
            return (await planRequest(input(text), ask)).drafts.map(x => x.tabId);
        };
        it('뒤 조각이 탭을 말하지 않으면 앞의 탭', async () => {
            expect(await run("후원 탭에 매니저 채팅은 모으고 'ㅋㅋ' 들어간 건 빼줘")).toEqual(['don', 'don']);
        });
        it('뒤 조각이 다른 탭을 말하면 그 탭', async () => {
            expect(await run("후원 탭에 매니저 채팅은 모으고 기본 탭에서 'ㅋㅋ' 들어간 건 빼줘")).toEqual(['don', 'default']);
        });
        it('뒤 조각의 탭은 앞 조각으로 가지 않는다', async () => {
            expect(await run("매니저 채팅은 모으고 후원 탭에서 'ㅋㅋ' 들어간 건 빼줘")).toEqual([undefined, 'don']);
        });
    });
    it('따옴표 값의 종류는 자르기 전에 문장 전체로 묻고 조각에서는 다시 묻지 않는다', async () => {
        const req = input("닉네임 '나나양'은 모으고 '홍길동'은 빼");
        const asked: Record<string, QuestionSpec>[] = [];
        const ask = async (specs: Record<string, QuestionSpec>, request: string): Promise<JevAnswers> => {
            asked.push(specs);
            if ('s0' in specs) return { s0: { noul: 0.9 }, q0: { choice: 'name' }, q1: { choice: 'name' } };
            if ('action' in specs) return r1({ action: { choice: request.includes('빼') ? 'exclude' : 'collect' }, hasBadge: { noul: 0.1 } });
            return { p0: { choice: 'has' } };
        };
        const { drafts: d } = await planRequest(req, ask);
        expect(asked[0]).toMatchObject({ q0: { t: 'quote', value: '나나양' }, q1: { t: 'quote', value: '홍길동' } });
        expect(asked.slice(1).some(x => Object.values(x).some(q => q.t === 'quote'))).toBe(false);
        expect(d.map(x => [x.type, x.rows.map(r => [r.category, r.value])])).toEqual([['include', [['name', '나나양']]], ['exclude', [['name', '홍길동']]]]);
    });
    it('특정 채널에서만 쓰라는데 따옴표 채널이 없으면 만들지 않고 안내한다', async () => {
        const req = input('매니저 채팅만 모아줘');
        const f = fake([r1({ channel: { noul: 0.9 } }), { badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' } }], req);
        const plan = await planRequest(req, f.ask);
        expect(f.asked[0]).toHaveProperty('channel');
        expect(plan).toEqual({ drafts: [], hints: ['channel'] });
    });
    it('따옴표로 감싼 채널 이름은 조건이 아니라 적용 채널로 돌려준다', async () => {
        const req = input('"나나양" 채널에서만 매니저 채팅 모아줘');
        const f = fake([r1({ channel: { noul: 0.9 }, q0: { choice: 'channel' } }), { badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' } }], req);
        const plan = await planRequest(req, f.ask);
        expect(plan.channel).toBe('나나양');
        expect(plan.hints).toEqual([]);
        expect(plan.drafts.map(x => x.rows.map(r => r.value))).toEqual([[MANAGER]]);
    });
    it('채널 검색이 없는 트위치는 적용 채널을 폼에서 고르게 안내한다', async () => {
        const req = input('"nana" 채널에서만 매니저 채팅 모아줘', { platform: 'twitch' });
        const f = fake([r1({ channel: { noul: 0.9 }, q0: { choice: 'channel' } }), { badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' } }], req);
        const plan = await planRequest(req, f.ask);
        expect(plan).toEqual({ drafts: [], hints: ['channelManual'] });
    });
    it('없는 탭을 말하면 탭 없이 만들지 않고 안내한다', async () => {
        const req = input('공지 탭에 매니저 채팅 모아줘');
        const f = fake([r1(), { badge: { choice: '채널 관리자' } }, { p0: { choice: 'has' } }], req);
        expect(await planRequest(req, f.ask)).toEqual({ drafts: [], hints: ['tab'], missingTab: '공지' });
    });
    it('조각 하나가 수정, 삭제 요청이면 다른 조각도 만들지 않는다', async () => {
        const req = input('ㅋㅋ 필터는 지우고 매니저 채팅 모아줘');
        const ask = async (specs: Record<string, QuestionSpec>, request: string): Promise<JevAnswers> => {
            if ('s0' in specs) return Object.fromEntries(Object.keys(specs).filter(k => k.startsWith('s')).map(k => [k, { noul: 0.9 }]));
            if ('action' in specs) return request.startsWith('ㅋㅋ') ? r1({ action: { choice: 'edit' } }) : r1();
            if ('badge' in specs) return { badge: { choice: '채널 관리자' } };
            return { p0: { choice: 'has' } };
        };
        const plan = await planRequest(req, ask);
        expect(plan).toEqual({ drafts: [], hints: ['edit'] });
    });
    it('자를 자리는 문맥으로 검사한다', () => {
        const ctx = contextOf(input('매니저 채팅, 후원 채팅'));
        expect(() => buildQuestions({ s: { t: 'split', at: 7 } }, ctx)).not.toThrow();
        expect(() => buildQuestions({ s: { t: 'split', at: 3 } }, ctx)).toThrow();
    });
});

describe('지우기', () => {
    const f = (id: string, filters: any[], over: Record<string, unknown> = {}): any =>
        ({ id, filterType: 'exclude', filterNote: '', platform: 'chzzk', filters: filters.map((x, i) => ({ id: `${id}${i}`, type: 'include', ...x })), ...over });
    const existing = [
        f('kk', [{ category: 'keyword', value: 'ㅋㅋ' }]),
        f('hh', [{ category: 'keyword', value: 'ㅎㅎ' }], { tabId: 'don' }),
        f('jn', [{ category: 'name', value: '지누' }], { filterType: 'include' }),
        f('nn', [{ category: 'name', value: '나나양' }], { filterType: 'include' }),
        f('mg', [{ category: 'badge', value: MANAGER, badgeName: '역할:채널 관리자' }], { filterType: 'include' }),
        f('dn', [{ category: 'kind', value: 'donation' }], { filterType: 'include', tabId: 'don' }),
    ];
    const edit = (over: JevAnswers = {}) => r1({ action: { choice: 'edit' }, hasBadge: { noul: 0.05 }, ...over });
    const yesRemove = (over: JevAnswers = {}): JevAnswers => ({ change: { choice: 'remove' }, removeAll: { noul: 0.1 }, ...over });
    /** 받은 질문 어디에도 필터 내용이 없어야 한다 */
    const noFilterText = (asked: Record<string, QuestionSpec>[], req: PlanInput) => {
        const text = JSON.stringify(asked.map(specs => buildQuestions(specs, contextOf(req))));
        for (const x of ['ㅎㅎ', '나나양']) if (!req.request.includes(x)) expect(text).not.toContain(x);
    };

    it('Jev가 고른 값과 같은 필터를 코드가 찾아 체크해 둔다. 필터 내용은 Jev에 보내지 않는다', async () => {
        const req = input('지누 필터 지워줘', { existing });
        const fk = fake([edit(), yesRemove({ findValue: { choice: '지누' } }), {}], req);
        const plan = await planRequest(req, fk.ask);
        expect(fk.asked).toHaveLength(3);
        expect(plan).toEqual({ drafts: [], hints: [], removals: [{ id: 'jn', p: 1 }] });
        noFilterText(fk.asked, req);
    });

    it('필터가 많아도 Jev 질문 수는 같다', async () => {
        const many = Array.from({ length: 300 }, (_, i) => f(`n${i}`, [{ category: 'name', value: `사람${i}` }]));
        const req = input('사람7 필터 지워줘', { existing: many });
        const fk = fake([edit(), yesRemove({ findValue: { choice: '사람7' } }), {}], req);
        const plan = await planRequest(req, fk.ask);
        expect(fk.asked).toHaveLength(3);
        expect(fk.asked.every(q => Object.keys(q).length < 15)).toBe(true);
        expect(plan.removals).toEqual([{ id: 'n7', p: 1 }]);
    });

    it('늘어놓은 값은 also로 함께 찾는다', async () => {
        const req = input('지누랑 나나양 필터 지워줘', { existing });
        const fk = fake([edit(), yesRemove({ findValue: { choice: '지누' } }), { an1: { noul: 0.9 } }], req);
        const plan = await planRequest(req, fk.ask);
        expect(fk.asked[2]).toHaveProperty('an1');
        expect(plan.removals?.map(r => r.id).sort()).toEqual(['jn', 'nn']);
    });

    it('닉네임과 글자를 바꿔 골라도 값으로 찾는다', async () => {
        const req = input('나나양 필터 삭제', { existing });
        const fk = fake([edit(), yesRemove({ findValue: { choice: '나나양' }, findWhere: { choice: 'keyword' } }), {}], req);
        expect((await planRequest(req, fk.ask)).removals).toEqual([{ id: 'nn', p: 1 }]);
    });

    it('배지와 채팅 종류도 값으로 찾는다', async () => {
        const req = input('매니저 필터 지워', { existing });
        const fk = fake([edit({ hasBadge: { noul: 0.9 } }), yesRemove({ badge: { choice: '채널 관리자' } })], req);
        expect((await planRequest(req, fk.ask)).removals).toEqual([{ id: 'mg', p: 1 }]);
        const req2 = input('후원 채팅 필터 지워', { existing });
        const fk2 = fake([edit({ kind: { choice: 'donation' } }), yesRemove()], req2);
        expect((await planRequest(req2, fk2.ask)).removals).toEqual([{ id: 'dn', p: 1 }]);
    });

    it('같은 값이 없으면 비슷한 값을 체크하지 않은 채 보여 준다', async () => {
        const req = input('나나앙 필터 지워', { existing });
        const fk = fake([edit(), yesRemove({ findValue: { choice: '나나앙' } }), {}], req);
        const plan = await planRequest(req, fk.ask);
        expect(plan.removals?.map(r => r.id)).toEqual(['nn']);
        expect(plan.removals![0].p).toBeLessThan(CUT.target);
    });

    it('말한 탭의 필터만 찾는다', async () => {
        const req = input('기본 탭 ㅋㅋ 필터 지워', { existing: [...existing, f('kd', [{ category: 'keyword', value: 'ㅋㅋ' }], { tabId: 'don' })] });
        const fk = fake([edit(), yesRemove({ findValue: { choice: 'ㅋㅋ' } }), {}], req);
        expect((await planRequest(req, fk.ask)).removals).toEqual([{ id: 'kk', p: 1 }]);
    });

    it('값 없이 종류나 탭만 말하면 그 필터 전부. 전부라는 말이 있을 때만 체크', async () => {
        const req = input('닉네임 필터 전부 삭제', { existing });
        const fk = fake([edit(), yesRemove({ removeAll: { noul: 0.9 }, findWhere: { choice: 'name' } })], req);
        expect((await planRequest(req, fk.ask)).removals).toEqual([{ id: 'jn', p: 1 }, { id: 'nn', p: 1 }]);
        const req2 = input('후원 탭 필터 다 지워줘', { existing });
        const fk2 = fake([edit(), yesRemove({ removeAll: { noul: 0.9 } })], req2);
        expect((await planRequest(req2, fk2.ask)).removals?.map(r => r.id)).toEqual(['hh', 'dn']);
    });

    it('메모와 채널은 똑같으면 체크, 들어 있기만 하면 체크하지 않은 채로', async () => {
        const memo = [...existing,
            f('m1', [{ category: 'name', value: 'a' }], { filterNote: 'ㅇㅇ' }),
            f('m2', [{ category: 'name', value: 'b' }], { filterNote: 'ㅇㅇ방송 손님' }),
            f('c1', [{ category: 'name', value: 'c' }], { filterChannelId: 'x', filterChannelName: '감자TV' }),
        ];
        const req = input('메모에 ㅇㅇ 적힌 필터 지워줘', { existing: memo });
        const plan = await planRequest(req, fake([edit(), yesRemove({ findValue: { choice: 'ㅇㅇ' }, findWhere: { choice: 'note' } })], req).ask);
        expect(plan.removals).toEqual([{ id: 'm1', p: 1 }, { id: 'm2', p: CUT.target / 2 }]);
        const req2 = input('감자TV 채널 필터 지워', { existing: memo });
        const plan2 = await planRequest(req2, fake([edit(), yesRemove({ findValue: { choice: '감자TV' }, findWhere: { choice: 'channel' } })], req2).ask);
        expect(plan2.removals).toEqual([{ id: 'c1', p: 1 }]);
    });

    it('상태를 말하면 그 상태의 필터 안에서 찾고, 상태만 말하면 그 상태 전부', async () => {
        const withSleep = [...existing, f('sl', [{ category: 'keyword', value: 'ㅋㅋ' }], { filterType: 'sleep' })];
        const req = input('꺼 둔 ㅋㅋ 필터 지워', { existing: withSleep });
        const plan = await planRequest(req, fake([edit(), yesRemove({ findValue: { choice: 'ㅋㅋ' }, findState: { choice: 'sleep', probabilities: { sleep: 0.9 } } }), {}], req).ask);
        expect(plan.removals).toEqual([{ id: 'sl', p: 1 }]);
        const req2 = input('수집 필터 전부 지워', { existing: withSleep });
        const plan2 = await planRequest(req2, fake([edit(), yesRemove({ removeAll: { noul: 0.9 }, findState: { choice: 'include', probabilities: { include: 0.9 } } })], req2).ask);
        expect(plan2.removals?.map(r => r.id)).toEqual(['jn', 'nn', 'mg', 'dn']);
    });

    it('상태는 뚜렷할 때만 쓰고, 상태로 좁혀 못 찾으면 상태를 빼고 찾는다', async () => {
        const req = input('지누 필터 지워', { existing });
        const vague = await planRequest(req, fake([edit(), yesRemove({ findValue: { choice: '지누' }, findState: { choice: 'exclude', probabilities: { exclude: 0.46 } } }), {}], req).ask);
        expect(vague.removals).toEqual([{ id: 'jn', p: 1 }]);
        const wrong = await planRequest(req, fake([edit(), yesRemove({ findValue: { choice: '지누' }, findState: { choice: 'exclude', probabilities: { exclude: 0.9 } } }), {}], req).ask);
        expect(wrong.removals).toEqual([{ id: 'jn', p: 1 }]);
    });

    it('없는 값이면 못 찾았다고 안내, 조건 값을 바꾸는 고치기는 안내', async () => {
        const req = input('똘복이 필터 지워줘', { existing });
        expect(await planRequest(req, fake([edit(), yesRemove({ findValue: { choice: '똘복이' } }), {}], req).ask)).toEqual({ drafts: [], hints: ['target'] });
        const req2 = input('ㅋㅋ 필터를 ㅎㅎ로 바꿔줘', { existing });
        expect((await planRequest(req2, fake([edit(), { change: { choice: NO } }], req2).ask)).hints).toEqual(['edit']);
    });

    describe('고치기: 찾은 필터에 할 일', () => {
        const ask = (op: string, over: JevAnswers = {}) => yesRemove({ change: { choice: op }, ...over });

        it('끄기, 수집으로, 제외로는 할 일과 대상을 함께 돌려준다', async () => {
            const req = input('ㅋㅋ 필터 꺼줘', { existing });
            expect(await planRequest(req, fake([edit(), ask('sleep', { findValue: { choice: 'ㅋㅋ' } }), {}], req).ask))
                .toEqual({ drafts: [], hints: [], removals: [{ id: 'kk', p: 1 }], change: 'sleep' });
            const req2 = input('매니저 필터를 제외로 바꿔줘', { existing });
            const plan2 = await planRequest(req2, fake([edit({ hasBadge: { noul: 0.9 } }), ask('exclude', { badge: { choice: '채널 관리자' } })], req2).ask);
            expect(plan2).toMatchObject({ removals: [{ id: 'mg', p: 1 }], change: 'exclude' });
        });

        it('바꿀 상태를 찾을 상태로 골라도 그 상태로 좁히지 않는다', async () => {
            const req = input('매니저 필터를 제외로 바꿔줘', { existing });
            const plan = await planRequest(req, fake([edit({ hasBadge: { noul: 0.9 } }), ask('exclude', { badge: { choice: '채널 관리자' }, findState: { choice: 'exclude', probabilities: { exclude: 0.84 } } })], req).ask);
            expect(plan.removals).toEqual([{ id: 'mg', p: 1 }]);
        });

        it('되돌릴 수 있는 할 일은 상태로 고른 목록을 "전부" 없이도 체크해 둔다', async () => {
            const withSleep = [...existing, f('s1', [{ category: 'keyword', value: 'ㄷㄷ' }], { filterType: 'sleep' })];
            const req = input('꺼 둔 필터 다시 켜줘', { existing: withSleep });
            const plan = await planRequest(req, fake([edit(), ask('include', { findState: { choice: 'sleep', probabilities: { sleep: 0.9 } } })], req).ask);
            expect(plan).toMatchObject({ removals: [{ id: 's1', p: 1 }], change: 'include' });
        });

        it('이미 그 상태인 필터는 대상에서 뺀다', async () => {
            const req = input('ㅋㅋ 필터 제외로 바꿔', { existing });
            expect(await planRequest(req, fake([edit(), ask('exclude', { findValue: { choice: 'ㅋㅋ' } }), {}], req).ask)).toEqual({ drafts: [], hints: ['target'] });
        });

        it('탭 옮기기는 말한 탭이 옮길 곳이고, 모든 탭에서 찾는다', async () => {
            const req = input('나나양 필터 후원 탭으로 옮겨', { existing });
            expect(await planRequest(req, fake([edit(), ask('move', { findValue: { choice: '나나양' } }), {}], req).ask))
                .toEqual({ drafts: [], hints: [], removals: [{ id: 'nn', p: 1 }], change: 'move', moveTo: 'don' });
            const req2 = input('나나양 필터 옮겨줘', { existing });
            expect((await planRequest(req2, fake([edit(), ask('move', { findValue: { choice: '나나양' } }), {}], req2).ask)).hints).toEqual(['edit']);
        });
    });

    it('지우기와 다른 요청을 함께 하면 나눠 입력하라고 안내', async () => {
        const req = input('ㅋㅋ 필터 지우고, 매니저 채팅 모아', { existing });
        const plan = await planRequest(req, async (specs, request) => {
            if ('s0' in specs) return { s0: { noul: 0.9 } };
            if ('action' in specs) return request.includes('ㅋㅋ') ? edit() : r1();
            if ('change' in specs) return yesRemove({ findValue: { choice: 'ㅋㅋ' } });
            if ('badge' in specs && !('p0' in specs)) return { badge: { choice: '채널 관리자' } };
            return { p0: { choice: 'has' } };
        });
        expect(plan).toEqual({ drafts: [], hints: ['mixed'] });
    });

    it('쉼표에서 잘려 지우기 조각이 일부만 남으면 문장 전체로 다시 묻는다', async () => {
        const req = input('ㅋㅋ, ㅎㅎ 필터 삭제', { existing });
        const asked: string[] = [];
        const plan = await planRequest(req, async (specs, request) => {
            if ('s0' in specs) return { s0: { noul: 0.9 } };
            if ('action' in specs) {
                asked.push(request);
                return request === 'ㅋㅋ' ? r1({ action: { choice: NO } }) : edit();
            }
            if ('change' in specs) return yesRemove({ findValue: { choice: request === 'ㅎㅎ 필터 삭제' ? 'ㅎㅎ' : 'ㅋㅋ' }, findWhere: { choice: 'keyword' } });
            return Object.fromEntries(Object.keys(specs).map(k => [k, { noul: k === 'ak1' ? 0.9 : 0.1 }]));
        });
        expect(asked).toContain('ㅋㅋ, ㅎㅎ 필터 삭제');
        expect(plan.removals?.map(r => r.id).sort()).toEqual(['hh', 'kk']);
    });

    describe('그만 모으라는 요청은 같은 값만 모으는 필터를 지울 후보로', () => {
        // "나나양 이제 안 모아도 돼"는 Jev가 닉네임 제외로 읽는다
        const stop = (value: string, over: Partial<PlanInput> = {}) => {
            const req = input(`${value} 이제 안 모아도 돼`, { existing, ...over });
            return planRequest(req, async specs => {
                if ('action' in specs) return r1({ action: { choice: 'exclude' }, hasBadge: { noul: 0.05 }, hasName: { noul: 0.9 }, name: { choice: value } });
                return Object.fromEntries(Object.keys(specs).map(k => [k, k.startsWith('p') ? { choice: 'has' } : { noul: 0.05 }]));
            });
        };

        it('제외 필터를 만들지 않고 그 필터를 체크해 둔다', async () => {
            expect(await stop('나나양')).toEqual({ drafts: [], hints: [], removals: [{ id: 'nn', p: 1 }] });
        });

        it('모으는 필터가 없으면 예전처럼 제외 필터 초안', async () => {
            const plan = await stop('똘복이');
            expect(plan.removals).toBeUndefined();
            expect(plan.drafts.map(d => [d.type, d.rows.map(r => [r.category, r.type, r.value])])).toEqual([['exclude', [['name', 'include', '똘복이']]]]);
        });

        it('조건이 둘인 필터, 채널을 지정한 필터는 지울 후보로 보지 않는다', async () => {
            const two = [f('n2', [{ category: 'name', value: '나나양' }, { category: 'keyword', value: 'ㅋㅋ' }], { filterType: 'include' })];
            expect((await stop('나나양', { existing: two })).drafts).toHaveLength(1);
            const scoped = [f('nc', [{ category: 'name', value: '나나양' }], { filterType: 'include', filterChannelId: 'abc' })];
            expect((await stop('나나양', { existing: scoped })).drafts).toHaveLength(1);
        });
    });

    it('있는 필터를 넘기지 않으면 예전처럼 고치기 안내', async () => {
        const req = input('ㅋㅋ 필터 지워');
        const fk = fake([edit({ hasKeyword: { noul: 0.9 } })], req);
        expect((await planRequest(req, fk.ask)).hints).toEqual(['edit']);
        expect(fk.asked).toHaveLength(1);
    });
});

describe('questions', () => {
    const ctx = contextOf(input('매니저가 쓴 "공지" 채팅'));
    it('따옴표 안 글', () => {
        expect(quoted('매니저가 쓴 "공지" 채팅')).toEqual(['공지']);
        expect(quoted("'ㅋㅋ' 빼고 “ㅎㅎ”, 「草」도")).toEqual(['ㅋㅋ', 'ㅎㅎ', '草']);
        expect(quoted('ㅋㅋ 채팅 빼')).toEqual([]);
        expect(() => buildQuestions({ q: { t: 'quote', value: '매니저' } }, ctx)).toThrow();
    });
    it('따옴표가 없을 때 값 보기는 1에서 3 낱말 묶음과 조사를 뗀 것', () => {
        expect(spans('ㅋㅋ 들어간 채팅')).toEqual(['ㅋㅋ', 'ㅋㅋ 들어간', 'ㅋㅋ 들어간 채팅', '들어간', '들어간 채팅', '채팅']);
        expect(spans('나나양이 쓴')).toContain('나나양');
        expect(spans('지누, 나나양 채팅')).not.toContain('지누 나나양');
    });
    it('질문의 지시문과 보기에 실제 스트리머 이름을 쓰지 않는다', () => {
        const c = { ...ctx, request: '"ㅋㅋ" 채팅', badges: [] };
        const text = JSON.stringify([
            buildQuestions({ a: { t: 'action' }, k: { t: 'hasKeyword' }, n: { t: 'hasName' }, c: { t: 'hasChannel' }, r: { t: 'role', at: 0 }, kind: { t: 'kind' }, f: { t: 'findValue' }, q: { t: 'quote', value: 'ㅋㅋ' } }, c),
        ]);
        for (const name of ['우왁굳', '리제', '침착맨', '풍월량', '지누', '나나양', '탬탬버린', '한동숙']) expect(text).not.toContain(name);
    });
    it('문맥에 없는 값은 던진다', () => {
        expect(() => buildQuestions({ r: { t: 'role', at: 99 } }, ctx)).toThrow();
        expect(() => buildQuestions({ p: { t: 'pol', cat: 'keyword', value: '아무 글' } }, ctx)).toThrow();
        expect(() => buildQuestions({ p: { t: 'pol', cat: 'badge', value: '없는 배지' } }, ctx)).toThrow();
        expect(() => buildQuestions({ b: { t: 'badge', except: '없는 배지' } }, ctx)).toThrow();
        expect(() => buildQuestions({ x: { t: 'nope' } as never }, ctx)).toThrow();
        expect(() => buildQuestions({}, ctx)).toThrow();
    });
    it('"~고 싶어"는 자르지 않고 "근데"는 자른다', () => {
        const t = '파트너 채팅만 모아보고 싶어 근데 후원 알림은 빼고.';
        expect(cutPoints(t).map(at => t.slice(0, at).trim())).toEqual(['파트너 채팅만 모아보고 싶어']);
    });
    it('따옴표 값 사이 쉼표는 자르지 않는다', () => {
        expect(cutPoints("'나나양', '홍길동' 닉네임 채팅 모아")).toEqual([]);
        expect(cutPoints("'ㅋㅋ' 빼고, '공지' 모아")).toHaveLength(1);
    });
    it('붙은 자를 자리는 하나만', () => {
        expect(cutPoints('매니저 채팅 모으고, 후원 채팅도')).toHaveLength(1);
    });
    it('배지 보기는 목록 그대로, 별칭 설명 포함', () => {
        const q = buildQuestions({ b: { t: 'badge' } }, ctx).b;
        expect(Object.keys(q.criteria!)).toEqual(['스트리머', '채널 관리자', '영광의 1등', NO]);
        expect(q.criteria!['채널 관리자']).toContain('매니저');
        expect(q.criteria!['영광의 1등']).toContain('주간 후원 1위');
    });
});
