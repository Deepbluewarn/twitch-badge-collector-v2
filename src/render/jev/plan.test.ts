import { describe, expect, it } from 'vitest';
import { DEFAULT_CHZZK_TEMPLATES, buildTemplates, detectLook } from '../chzzk-templates';
import { DEFAULT_STYLE, PART_SPEC, PRESETS, templatesToStore, withStyle } from '../chzzk-style';
import { alphaOf, contrast } from '../color';
import { applyPlan, detailsOf, readTargets, undoChange, type ApplyResult, type StyleAnswers, type StyleState } from './plan';
import { COLORS, MAX_CLAUSES, MAX_DETAILS, NO, PRESET_TEXT, STYLE_PARTS, STYLE_PROPS, amountOf, clausesOf, detailQuestions, firstQuestions, type StyleTarget } from './questions';

const base = (o: Partial<StyleState> = {}): StyleState => ({ style: DEFAULT_STYLE, templates: {}, custom: 'on', chatTime: 'on', ...o });
const styled = (change: Parameters<typeof withStyle>[1]) => base({ style: withStyle(DEFAULT_STYLE, change) });
/** 절마다 [부분들, { 항목: { 2차 열쇠: 고른 것이나 단계 } }] */
type Say = [string[], Record<string, Record<string, string | number>>];
const one = (list: Say[], preset = NO): StyleAnswers => Object.assign({ preset: { choice: preset } }, ...list.map(([parts, props], i) => ({
    ...Object.fromEntries(parts.map(p => [`c${i}part_${p}`, { noul: 0.9 }])),
    ...Object.fromEntries(Object.keys(props).map(p => p === 'reset' ? [`c${i}reset`, { noul: 0.9 }] : [`c${i}prop_${p}`, { noul: 0.9 }])),
})));
const two = (list: Say[]): StyleAnswers => Object.assign({}, ...list.flatMap(([, props], i) => Object.entries(props).flatMap(([p, d]) =>
    Object.entries(d).map(([k, v]) => ({ [`c${i}${p}_${k}`]: typeof v === 'number' ? { score: v } : { choice: v } })))));
const run = (text: string, list: Say[], s = base(), o: { preset?: string; recent?: StyleTarget[] } = {}) =>
    applyPlan(readTargets(clausesOf(text), one(list, o.preset), o.recent), two(list), s);
const done = (r: ApplyResult) => { if (!r.ok) throw new Error(r.why); return r; };
const st = (...a: Parameters<typeof run>) => done(run(...a)).state.style;
const lookOf = (s: StyleState) => detectLook({ ...DEFAULT_CHZZK_TEMPLATES, ...s.templates });

describe('절 나누기', () => {
    it.each([
        ['닉네임 크게, 배경은 검은색', ['닉네임 크게', '배경은 검은색']],
        ['닉네임은 크게 하고 본문은 작게', ['닉네임은 크게 하고', '본문은 작게']],
        ['닉네임하고 본문 크게', ['닉네임하고 본문 크게']],
        ['글자 키우고 배지 숨겨줘', ['글자 키우고', '배지 숨겨줘']],
        ['글자를 크게 보고 싶어', ['글자를 크게 보고 싶어']],
        ['글자 1.5배로', ['글자 1.5배로']],
        ['배지는 가려줘. 닉네임도 없애줘', ['배지는 가려줘', '닉네임도 없애줘']],
    ])('%s', (text, want) => expect(clausesOf(text)).toEqual(want));
});

describe('숨기기에서 후원 카드를 지킨다', () => {
    const hide = { show: { go: 'hide' } };
    it('"후원 카드 빼고 닉네임 숨겨"는 카드를 두고 닉네임만 숨긴다', () => {
        const s = st('후원 카드 빼고 닉네임 전부 숨겨', [[['card'], hide], [['nick'], hide]]);
        expect([s.card.hide, s.nick.hide]).toEqual([false, true]);
    });
    it('"시간 빼고 배지는 작게", "배지 빼고 시간도 숨겨줘"의 빼고는 숨기라는 말이다', () => {
        expect(done(run('시간 빼고 배지는 작게', [[['time'], hide], [['badge'], { size: { go: 'down' } }]])).state.chatTime).toBe('off');
        expect(st('배지 빼고 시간도 숨겨줘', [[['badge'], hide], [['time'], hide]]).badge.hide).toBe(true);
    });
    it('구독만 숨기면 후원까지 사라지므로 바꾸지 않는다. 구독 배지와 후원 카드는 숨긴다', () => {
        expect(run('구독 알림은 안 보고 싶어', [[['card'], hide]])).toEqual({ ok: false, why: 'cannot' });
        expect(st('구독 배지 숨겨', [[['badge'], hide]]).badge.hide).toBe(true);
        expect(st('후원 카드 숨겨줘', [[['card'], hide]]).card.hide).toBe(true);
    });
});

describe('없는 기능을 비슷한 것으로 바꾸지 않는다', () => {
    it.each(['매니저 닉네임만 빨간색으로', '스트리머 채팅만 크게 보여줘', '수집 창 높이 늘려줘', '채팅 느리게 올라가게 해줘'])('%s', text =>
        expect(run(text, [[['nick'], { color: { hue: 'red' }, size: { go: 'up' } }]])).toEqual({ ok: false, why: 'cannot' }));
    it('채팅창 글자 크기는 바꾼다', () => expect(st('채팅창 글자 크기 키워줘', [[['window'], { size: { go: 'up' } }]]).window.size).toBeGreaterThan(14));
});

describe('질문', () => {
    it('문장에 없는 절, 너무 많은 절, 빈 문장은 던진다', () => {
        expect(() => firstQuestions('닉네임 크게', ['다른 말'])).toThrow();
        expect(() => firstQuestions('가', Array(MAX_CLAUSES + 1).fill('가'))).toThrow();
        expect(() => firstQuestions(' ', [' '])).toThrow();
    });
    it('2차는 정해 둔 항목만 받는다', () => {
        const bad = (d: unknown) => expect(() => detailQuestions('닉네임 크게', ['닉네임 크게'], d as never)).toThrow();
        [[], [[1, 'size']], [[0, 'toString']], [['length', 'size']], [null], 'size', Array(MAX_DETAILS + 1).fill([0, 'size'])].forEach(bad);
        for (const p of STYLE_PROPS) expect(Object.keys(detailQuestions('닉네임 크게', ['닉네임 크게'], [[0, p]])).length).toBeGreaterThan(0);
    });
    it('부분과 프리셋 목록이 스타일 정의와 같다', () => {
        expect(Object.keys(PART_SPEC).filter(p => !(p in STYLE_PARTS))).toEqual([]);
        expect(Object.keys(PRESET_TEXT).sort()).toEqual(PRESETS.map(p => p.id).sort());
    });
    it('숫자, 색 코드, 다른 부분을 말했을 때만 그 보기를 준다', () => {
        const q = detailQuestions('글자 18px, 배경 #112233, 본문이랑 같은 크기로', ['글자 18px', '배경 #112233', '본문이랑 같은 크기로'], [[0, 'size'], [1, 'size'], [1, 'bg'], [2, 'size']]);
        expect(q.c0size_go.criteria).toHaveProperty('exact');
        expect(q.c1size_go.criteria).not.toHaveProperty('exact');
        expect(q.c1bg_hue.criteria).toHaveProperty('hex');
        expect([q.c0size_ref, q.c2size_ref].map(Boolean)).toEqual([false, true]);
    });
    it('크기 말을 숫자로 읽는다', () => {
        expect(['1.5배로', '두 배로', '절반으로', '120%', '18px', '크게'].map(amountOf)).toEqual([
            { n: 1.5, unit: 'x' }, { n: 2, unit: 'x' }, { n: 0.5, unit: 'x' }, { n: 120, unit: '%' }, { n: 18, unit: 'px' }, undefined]);
    });
});

describe('대상 읽기', () => {
    const targets = (parts: string[][], text = parts.map(() => '가').join(', '), recent?: StyleTarget[]) =>
        readTargets(clausesOf(text), one(parts.map(p => [p, {}])), recent).clauses.map(c => c.targets);
    it('세부 부분을 말했으면 그것이 든 부분은 뺀다', () => {
        expect(targets([['card', 'nick', 'cardnick']])).toEqual([['cardnick']]);
        expect(targets([['card', 'amount']])).toEqual([['amount']]);
        expect(targets([['nick', 'badge', 'window']])).toEqual([['badge', 'nick']]);
    });
    it('부분 없는 말은 앞 절, 없으면 직전 요청의 부분을 잇는다', () => {
        expect(targets([['nick'], []])).toEqual([['nick'], ['nick']]);
        expect(targets([['window']], '더 크게', ['badge'])).toEqual([['badge']]);
        expect(targets([['window']], '조금만 더 크게', ['badge'])).toEqual([['badge']]);
        expect(targets([['window']], '글자 크게', ['badge'])).toEqual([['window']]);
        expect(targets([[]], '크게')).toEqual([['window']]);
    });
    /** 실제 Jev가 준 확률(2026-12-26 평가) */
    const real = (text: string, p: Record<string, number>, o: { preset?: string; recent?: StyleTarget[] } = {}) =>
        readTargets(clausesOf(text), { preset: { choice: o.preset ?? NO }, ...Object.fromEntries(Object.entries(p).map(([k, noul]) => [`c0${k in STYLE_PARTS ? 'part' : 'prop'}_${k}`, { noul }])) }, o.recent);
    it.each<[string, Record<string, number>, string[], string[]]>([
        ['닉네임 굵게', { nick: 0.97, effect: 0.6, weight: 0.93 }, ['nick'], ['weight']],
        ['닉네임 그라데이션 꺼줘', { nick: 0.8, effect: 0.97, show: 0.72, color: 0.68 }, ['effect'], ['color', 'show']],
        ['글자 크게', { window: 0.91, text: 0.65, size: 0.96 }, ['window'], ['size']],
        ['본문 아주 두껍게', { text: 0.9, window: 0.7, weight: 0.96, size: 0.73 }, ['text'], ['weight']],
        ['채팅 사이 간격 넓혀줘', { line: 0.83, bubble: 0.64, space: 0.97 }, ['line'], ['space']],
        ['인증 마크 빼줘', { verified: 0.93, badge: 0.78, show: 0.9 }, ['verified'], ['show']],
        ['후원 카드 더 둥글게', { card: 0.69, radius: 0.96, border: 0.87 }, ['card'], ['radius']],
        ['채팅마다 구분선 넣어줘', { line: 0.96, rows: 0.82, space: 0.58 }, ['line'], ['rows']],
        ['채팅끼리 딱 붙여줘', { line: 0.79, bubble: 0.66, space: 0.72 }, ['line'], ['space']],
        ['두 줄로 보여줘', { window: 0.63, text: 0.62, layout: 0.66, lineheight: 0.7, space: 0.56 }, ['window'], ['layout']],
        ['아이디 좀 키워줘', { nick: 0.92, size: 0.38, order: 0.36 }, ['nick'], ['size']],
    ])('곁다리로 높게 나온 부분과 항목은 뺀다: %s', (text, p, targets, props) => {
        const c = real(text, p).clauses[0];
        expect([c.targets, c.props]).toEqual([targets, props]);
    });
    it.each<[string, string[]]>([
        ['닉은 핑크 시간은 파랑', ['닉은 핑크', '시간은 파랑']],
        ['배지 24px 이모티콘 40px', ['배지 24px', '이모티콘 40px']],
        ['배지 다시 보이게 하되 첫 번째 것만', ['배지 다시 보이게 하되', '첫 번째 것만']],
    ])('쉼표 없이 이은 말을 나눈다: %s', (text, want) => expect(clausesOf(text)).toEqual(want));
    it('바꾸지 말라는 절은 건너뛰고, 문장에 적힌 부분만 본다', () => {
        const s = st('배지는 그대로 두고 닉네임만 크게', [[['badge'], { size: { go: 'up' } }], [['nick', 'window'], { size: { go: 'up' } }]]);
        expect([s.badge.size, s.nick.size, s.window.size]).toEqual([18, 120, 14]);
        expect(real('시각 글자 작게', { window: 0.64, time: 0.3, size: 0.8 }).clauses[0].targets).toEqual(['time']);
        expect(real('구독 뱃지 숨겨줘', { badge: 0.9, card: 0.57, show: 0.88 }).clauses[0].targets).toEqual(['badge']);
    });
    it('콜론을 없애도 닉네임은 남고, 글꼴 이름의 라운드는 모서리가 아니다', () => {
        expect(real('닉네임 뒤에 콜론 없애줘', { nick: 0.6, show: 0.93, colon: 0.95 }).clauses[0].props).toEqual(['colon']);
        expect(real('나눔스퀘어라운드로 해주세요', { window: 0.64, radius: 0.83, font: 0.87 }).clauses[0].props).toEqual(['font']);
    });
    it('더하고 빼는 양, 비교, 나열한 순서를 문장에서 읽는다', () => {
        expect(st('글자 1px만 줄여줘', [[['window'], { size: { go: 'exact' } }]]).window.size).toBe(13);
        expect(st('글자 13px로 줄여줘', [[['window'], { size: { go: 'exact' } }]]).window.size).toBe(13);
        expect(st('닉네임 본문보다 작게', [[['nick'], { size: { go: 'down' } }]], styled({ nick: { size: 160 } })).nick.size).toBe(85);
        expect(lookOf(done(run('닉네임, 배지, 시간, 내용 순서로', [[['nick'], {}], [['badge'], {}], [['time'], {}], [['text'], {}]])).state)!.arrange?.seq).toEqual(['nick', 'badge', 'time', 'text']);
    });
    it('설정에 없는 것은 가까운 항목으로 바꾸지 않는다', () => {
        expect(run('글자에 그림자 넣어줘', [[['window'], { weight: { go: 'bold' } }]])).toEqual({ ok: false, why: 'cannot' });
    });
    it('부분을 말했거나 이어 말한 것은 프리셋으로 갈아 끼우지 않는다', () => {
        expect(real('채팅 간격 좁게', { line: 0.88, window: 0.64, space: 0.98 }, { preset: 'compact' })).toMatchObject({ preset: undefined, clauses: [{ targets: ['line'], props: ['space'] }] });
        expect(real('더 크게', { window: 0.68, size: 0.91 }, { preset: 'big', recent: ['nick'] })).toMatchObject({ preset: undefined, clauses: [{ targets: ['nick'], props: ['size'] }] });
        expect(real('한 화면에 채팅이 많이 보이게', { window: 0.73, line: 0.51, space: 0.63 }, { preset: 'compact' }).preset).toBe('compact');
        expect(real('싹 다 초기화해줘', { window: 0.71, text: 0.76 }, { preset: 'default' }).preset).toBe('default');
    });
    it('물을 것은 한도를 넘지 않는다', () => {
        const all = Object.fromEntries(STYLE_PROPS.map(p => [p, {}]));
        expect(detailsOf(readTargets(['가', '나'], one([[['nick'], all], [['nick'], all]])))).toHaveLength(MAX_DETAILS);
    });
});

describe('크기와 간격', () => {
    it('세기에 따라 이어서 바뀌고, 아주 조금이라도 한 칸은 바뀐다', () => {
        const nick = (deg: number, go = 'up') => st('닉네임 크게', [[['nick'], { size: { go, deg } }]]).nick.size;
        expect([0, 1, 2, 2.5, 3, 4].map(d => nick(d))).toEqual([105, 110, 120, 130, 135, 160]);
        expect([0, 2, 4].map(d => nick(d, 'down'))).toEqual([95, 85, 65]);
        expect(st('글자 살짝 크게', [[['window'], { size: { go: 'up', deg: 0 } }]]).window.size).toBe(15);
        expect(st('배지 크게', [[['badge'], { size: { go: 'up' } }]]).badge.size).toBe(22);
    });
    it('숫자, 배수, 최대, 원래대로, 다른 부분에 맞추기', () => {
        const size = (text: string, parts: string[], d: Record<string, string>, s = base()) => st(text, [[parts, { size: d }]], s)[parts[0] as 'nick'].size;
        expect(size('글자 18px', ['window'], { go: 'exact' })).toBe(18);
        expect(size('닉네임 28px', ['nick'], { go: 'exact' })).toBe(200);
        expect(size('이모티콘 두 배', ['emoji'], { go: 'exact' })).toBe(48);
        expect(size('배지 절반', ['badge'], { go: 'exact' }, styled({ badge: { size: 28 } }))).toBe(14);
        expect(size('글자 최대한 크게', ['window'], { go: 'max' })).toBe(28);
        expect(size('닉네임 원래 크기', ['nick'], { go: 'original' }, styled({ nick: { size: 150 } }))).toBe(100);
        expect(size('닉네임을 본문이랑 같은 크기로', ['nick'], { go: 'match', ref: 'text' }, styled({ text: { size: 130 } }))).toBe(130);
        expect(size('배지를 이모티콘이랑 같은 크기로', ['badge'], { go: 'match', ref: 'emoji' })).toBe(24);
    });
    it('줄 간격은 줄 사이, 다른 부분은 안쪽 여백이다', () => {
        expect(st('간격 넓게', [[['line'], { space: { go: 'up' } }]]).line.gap).toBe(7);
        expect(st('간격 없애줘', [[['line'], { space: { go: 'min' } }]]).line.gap).toBe(0);
        const card = st('카드 여백 넓게', [[['card'], { space: { go: 'up' } }]]).card;
        expect([card.padX, card.padY]).toEqual([16, 12]);
        expect(st('모서리 각지게', [[['card'], { radius: { go: 'min' } }]]).card.radius).toBe(0);
    });
    it('후원 금액은 카드 전체가 아니라 금액만 바꾼다', () => {
        const { card } = st('후원 금액 크게 아주 굵은 노란색', [[['card', 'amount'], { size: { go: 'up' }, weight: { go: 'heavy' }, color: { hue: 'yellow' } }]]);
        expect([card.amountSize, card.amountWeight, card.amountColor, card.size, card.color]).toEqual([120, 800, '#ffd400', 100, '']);
    });
});

describe('색', () => {
    const color = (d: Record<string, string | number | undefined>, s = base(), text = '닉네임 색') => st(text, [[['nick'], { color: d as Record<string, string | number> }]], s).nick.color as string;
    it('모든 색 이름이 올바른 색이고, 밝기와 선명도에 따라 서로 다르다', () => {
        for (const c of Object.keys(COLORS)) for (const o of [{}, { light: 0 }, { light: 4 }, { sat: 0 }, { sat: 1 }, { sat: 3 }]) expect(color({ hue: c, ...o }), c).toMatch(/^#[0-9a-f]{6}$/);
        expect(new Set([{}, { light: 0 }, { light: 1 }, { light: 3 }, { light: 4 }, { sat: 0 }, { sat: 1 }, { sat: 3 }].map(o => color({ hue: 'blue', ...o }))).size).toBe(8);
        // 말하지 않은 근처는 그대로
        expect(color({ hue: 'blue', light: 2.2, sat: 1.8 })).toBe('#4d8dff');
    });
    it('색 이름 없이 더 어둡게는 지금 색에서 옮긴다. 자동 색은 기준이 없어 바꾸지 않는다', () => {
        const blue = styled({ nick: { color: '#4d8dff' } });
        expect(contrast(color({ hue: 'keep', light: 1 }, blue), '#ffffff')).toBeGreaterThan(contrast('#4d8dff', '#ffffff'));
        expect(run('닉네임 더 어둡게', [[['nick'], { color: { hue: 'keep', light: 1 } }]])).toEqual({ ok: false, why: 'cannot' });
        expect(color({ hue: 'original' }, blue)).toBe('');
        expect(color({ hue: 'hex' }, base(), '닉네임 #ABCDEF')).toBe('#abcdef');
        expect(color({ hue: 'match', ref: 'text' }, styled({ text: { color: '#123456' } }))).toBe('#123456');
    });
    it('배경은 옅게 깔고, 비치는 정도를 말하면 그만큼', () => {
        const bg = (d: Record<string, string | number>, s = base()) => st('말풍선 배경', [[['card'], { bg: d }]], s).card.bg;
        expect(bg({ hue: 'pink' })).toBe('#ff7ab640');
        expect(bg({ hue: 'pink', alpha: 3 })).toBe('#ff7ab6');
        expect(bg({ hue: 'black' })).toBe('#111111');
        expect(bg({ hue: 'black', alpha: 1 })).toBe('#11111180');
        expect(bg({ hue: 'keep', alpha: 0 }, styled({ card: { bg: '#4d8dff' } }))).toBe('#4d8dff1f');
        expect(bg({ hue: 'keep', light: 1 })).toBe('#11111140');
        expect(bg({ hue: 'original' }, styled({ card: { bg: '#4d8dff' } }))).toBe('');
    });
    it('검은색, 흰색 배경은 어둡다, 불투명하다는 답이 섞여도 그 색 그대로 꽉 채운다', () => {
        expect(st('배경 검은색으로', [[['window'], { bg: { hue: 'black', light: 0.2, alpha: 2.67 } }]]).window.bg).toBe('#111111');
        expect(st('배경 하얗게', [[['window'], { bg: { hue: 'white', light: 3.94, alpha: 2.8 } }]]).window.bg).toBe('#ffffff');
        expect(alphaOf(st('배경 반투명한 검은색', [[['window'], { bg: { hue: 'black', alpha: 1 } }]]).window.bg as string)).toBeLessThan(0.6);
    });
    it('조금만 기운 투명도 답도 말한 것으로 본다', () => {
        const { bubble } = st('말풍선 배경 지금보다 더 투명하게', [[['bubble'], { bg: { hue: 'keep', alpha: 1.4 } }]]);
        expect(bubble.bg).not.toBe(DEFAULT_STYLE.bubble.bg);
    });
    it('꽉 찬 배경에 글자가 묻히지 않게 한다. 직접 말한 색 코드는 그대로', () => {
        expect(st('배경 검게', [[['window'], { bg: { hue: 'black' } }]]).window.color).toBe('#ffffff');
        expect(st('배경 하얗게', [[['window'], { bg: { hue: 'white' } }]]).window.color).toBe('#111111');
        const navy = st('본문 배경 검게, 글자는 남색', [[['text'], { bg: { hue: 'black' } }], [['text'], { color: { hue: 'navy' } }]]).text.color as string;
        expect(navy).not.toBe('#1f3a8a');
        expect(contrast(navy, '#111111')).toBeGreaterThanOrEqual(3);
        expect(st('본문 #222222', [[['text'], { color: { hue: 'hex' } }]], styled({ text: { bg: '#111111' } })).text.color).toBe('#222222');
        expect(st('배경 분홍', [[['window'], { bg: { hue: 'pink' } }]]).window.color).toBe('');
    });
    it('테두리의 색, 두께, 위치', () => {
        const { nick } = st('닉네임 왼쪽에 빨간 테두리', [[['nick'], { border: { go: 'on', side: 'left', hue: 'red' } }]]);
        expect([nick.borderWidth, nick.borderSide, nick.borderColor]).toEqual([1, 'left', '#ff5252']);
        expect(st('테두리 두껍게', [[['nick'], { border: { go: 'thick' } }]], styled({ nick: { borderWidth: 1 } })).nick.borderWidth).toBe(2);
        expect(st('테두리 없애줘', [[['nick'], { border: { go: 'off' } }]], styled({ nick: { borderWidth: 3 } })).nick.borderWidth).toBe(0);
    });
});

describe('숨기기', () => {
    const hide = (parts: string[], s = base(), go = 'hide') => done(run('숨겨줘', [[parts, { show: { go } }]], s)).state;
    it('배지는 가려줘. 닉네임도 없애줘', () => {
        const { style } = done(run('배지는 가려줘. 닉네임도 없애줘', [[['badge'], { show: { go: 'hide' } }], [['nick'], { show: { go: 'hide' } }]])).state;
        expect([style.badge.hide, style.nick.hide, style.card.nick]).toEqual([true, true, true]);
    });
    it('카드 닉네임은 카드 닉네임이라고 말했을 때만 숨긴다', () => {
        const { style } = hide(['card', 'nick', 'cardnick']);
        expect([style.nick.hide, style.card.nick, style.card.hide]).toEqual([false, false, false]);
    });
    it('부분마다 숨기고 다시 보인다', () => {
        const parts = ['time', 'badge', 'nick', 'emoji', 'card', 'verified', 'effect', 'hidden'];
        const off = hide(parts.filter(p => p !== 'nick' && p !== 'effect').concat('nick'));
        expect([off.chatTime, off.style.badge.hide, off.style.badge.verified, off.style.nick.hide, off.style.emoji.hide, off.style.card.hide, off.style.hidden.mode])
            .toEqual(['off', true, false, true, true, true, 'hide']);
        const on = hide(['time', 'badge', 'nick', 'emoji', 'card', 'verified', 'hidden'], off, 'show');
        expect([on.style, on.chatTime]).toEqual([DEFAULT_STYLE, 'on']);
        expect(hide(['effect']).style.nick.effects).toBe(false);
        expect(hide(['badge'], base(), 'first').style.badge.firstOnly).toBe(true);
    });
    it('없는 설정은 "이미 적용"이 아니라 지원하지 않는다고 하고, 꺼진 스타일을 켜지 않는다', () => {
        for (const custom of ['on', 'off'] as const) expect(run('본문 숨겨줘', [[['text'], { show: { go: 'hide' } }]], base({ custom }))).toEqual({ ok: false, why: 'cannot' });
        expect(run('배지 빨간색', [[['badge'], { color: { hue: 'red' } }]])).toEqual({ ok: false, why: 'cannot' });
    });
});

describe('배치와 순서', () => {
    const order = (d: Record<string, string>, parts = ['time'], s = base()) => lookOf(done(run('옮겨줘', [[parts, { order: d }]], s)).state)!;
    it('말한 자리로 옮긴다', () => {
        expect(order({ what: 'time', to: 'last' }).arrange!.seq).toEqual(['badge', 'nick', 'text', 'time']);
        expect(order({ what: 'badge', to: 'after_nick' }).arrange!.seq).toEqual(['time', 'nick', 'badge', 'text']);
        const below = order({ what: 'nick', to: 'below' });
        expect([below.layout, below.arrange!.seq]).toEqual(['stacked', ['time', 'badge', 'text', 'nick']]);
        expect(order({ what: 'text', to: 'above' }).arrange!.seq).toEqual(['text', 'time', 'badge', 'nick']);
        // 옮길 것을 못 골랐으면 말한 부분
        expect(order({ to: 'last' }).arrange!.seq.at(-1)).toBe('time');
    });
    it('숨겨 둔 것을 옮기면 다시 보이고, 원래 순서로 돌아간다', () => {
        const { state } = done(run('시간 맨 뒤로', [[['time'], { order: { what: 'time', to: 'last' } }]], base({ chatTime: 'off' })));
        expect(state.chatTime).toBe('on');
        expect(done(run('원래 순서로', [[['time'], { order: { what: 'time', to: 'original' } }]], state)).state.templates).toEqual({});
    });
    it('콜론을 붙이고, 배치를 바꿔도 순서와 콜론이 남는다', () => {
        const a = done(run('닉네임 뒤에 콜론', [[['nick'], { colon: { go: 'on' } }]])).state;
        const b = done(run('두 줄로', [[['window'], { layout: { go: 'stacked' } }]], a)).state;
        expect(lookOf(b)).toMatchObject({ layout: 'stacked', arrange: { colon: true } });
    });
    it('말풍선 색을 말하면 배치도 말풍선으로 바꾼다', () => {
        expect(lookOf(done(run('말풍선 분홍색', [[['bubble'], { bg: { hue: 'pink' } }]])).state)!.layout).toBe('bubble');
    });
    it('줄 표시', () => {
        const { line } = st('구분선 넣고 수집 표시는 막대로', [[['line'], { rows: { go: 'divider_on' } }], [['line'], { rows: { go: 'marker_bar' } }]]);
        expect([line.divider, line.marker]).toEqual([true, 'bar']);
    });
    it('직접 고친 HTML은 덮지 않지만 색과 크기는 바꾼다', () => {
        const html = base({ templates: { chat: '<b>{{nickname}}</b>' } });
        expect(run('두 줄로', [[['window'], { layout: { go: 'stacked' } }]], html)).toEqual({ ok: false, why: 'html' });
        expect(run('시간 뒤로', [[['time'], { order: { what: 'time', to: 'last' } }]], html)).toEqual({ ok: false, why: 'html' });
        expect(run('깔끔하게', [[[], {}]], html, { preset: 'clean' })).toEqual({ ok: false, why: 'html' });
        expect(done(run('닉네임 크게', [[['nick'], { size: { go: 'up' } }]], html)).state.templates).toEqual(html.templates);
    });
});

describe('전체와 결과', () => {
    it('부분만 처음 상태로 되돌린다', () => {
        const style = st('닉네임 초기화', [[['nick'], { reset: {} }]], styled({ nick: { size: 150 }, badge: { size: 30 } }));
        expect([style.nick.size, style.badge.size]).toEqual([100, 30]);
    });
    it('프리셋에 이어 말한 부분을 얹는다. 한마디면 프리셋만, 확률이 낮으면 쓰지 않는다', () => {
        const style = st('큼직하게, 닉네임 빨간색', [[[], {}], [['nick'], { color: { hue: 'red' } }]], base(), { preset: 'big' });
        expect([style.window.size, style.nick.color]).toEqual([18, '#ff5252']);
        expect(st('빽빽하게', [[['window'], { space: { go: 'down' } }]], base(), { preset: 'compact' }).line.gap).toBe(3);
        expect(applyPlan(readTargets(['큼직하게'], { preset: { choice: 'big', probabilities: { big: 0.5 } } }), {}, base())).toEqual({ ok: false, why: 'unclear' });
    });
    it('템플릿이 꺼져 있으면 켠다', () => {
        expect(done(run('닉네임 크게', [[['nick'], { size: { go: 'up' } }]], base({ custom: 'off' }))).state.custom).toBe('on');
    });
    it('못 알아들은 것과 이미 그 상태인 것을 구별하고, 범위를 넘기지 않는다', () => {
        expect(run('안녕', [[[], {}]])).toEqual({ ok: false, why: 'unclear' });
        expect(run('한 줄로', [[['window'], { layout: { go: 'inline' } }]])).toEqual({ ok: false, why: 'same' });
        expect(run('글자 크게', [[['window'], { size: { go: 'up' } }]], styled({ window: { size: 28 } }))).toEqual({ ok: false, why: 'same' });
    });
    it('바꾸지 않은 배치는 저장된 템플릿을 그대로 둔다', () => {
        const templates = templatesToStore(buildTemplates({ layout: 'stacked', badges: true, size: 'normal' }));
        expect(done(run('닉네임 크게', [[['nick'], { size: { go: 'up' } }]], base({ templates }))).state.templates).toEqual(templates);
    });
});

describe('되돌리기', () => {
    const after = styled({ nick: { size: 120, color: '#ff5252' } });
    it('AI가 바꾼 항목만 되돌리고 직접 바꾼 항목은 남긴다', () => {
        const now = styled({ nick: { size: 150, color: '#ff5252' }, badge: { size: 30 } });
        const back = undoChange(now, { before: base({ custom: 'off' }), after }).style;
        expect([back.nick.size, back.nick.color, back.badge.size]).toEqual([150, '', 30]);
    });
    it('AI가 켠 스타일은 남은 것이 없을 때만 끈다', () => {
        const change = { before: base({ custom: 'off' }), after };
        expect(undoChange(after, change)).toEqual(base({ custom: 'off' }));
        expect(undoChange(styled({ nick: { size: 120, color: '#ff5252' }, badge: { size: 30 } }), change).custom).toBe('on');
        expect(undoChange({ ...after, custom: 'off' }, { before: base(), after }).custom).toBe('off');
    });
});
