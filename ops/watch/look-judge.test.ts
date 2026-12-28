import { describe, expect, it } from 'vitest';
import { diffLook, judgeKind, lookFindings, type Look, type Pair } from './look-judge.ts';
import { looksHtml } from './looks-page.ts';

const look = (over: Partial<Look> = {}): Look => ({ images: ['a.png'], texts: [{ text: '홍길동 님이', color: 'rgb(1, 1, 1)', size: '13px', weight: '400', font: 'A' }], fills: ['rgb(2, 2, 2)'], width: 300, height: 90, ...over });
const pair = (ours: Partial<Look> = {}, over: Partial<Pair> = {}): Pair => ({ id: 'x', kind: 'donation', name: '후원', host: look(), ours: look(ours), ...over });

describe('원본 비교', () => {
    it('글자를 나눈 자리, 눈에 안 보이는 차이는 같은 것으로 본다', () => {
        const parts = ['홍길동', '님이'].map((text) => ({ text, color: 'rgb(1, 1, 1)', size: '13.0004px', weight: '500', font: 'A' }));
        expect(diffLook(look(), look({ texts: parts, height: 91 }))).toEqual({});
    });
    it('다른 점마다 이름이 붙는다', () => {
        expect(Object.keys(diffLook(look(), look({ images: ['b.png'], fills: ['rgb(3, 3, 3)'], height: 120, texts: [{ text: '홍길동 님이', color: 'red', size: '16px', weight: '700', font: 'B' }] })))).toEqual(['그림', '배경색', '글자 색', '글자 크기', '글꼴', '글자 굵기', '높이']);
        expect(diffLook(look(), look({ texts: [{ text: '홍길동 님', color: '', size: '', weight: '', font: '' }] }))['글자']).toBe('5번째부터 원본 "이", 수집 창 ""');
    });
    it('절반 넘게 같아야 다른 점으로 남긴다', () => {
        expect(judgeKind('후원', 1, [pair({ height: 120 }), pair(), pair()]).diffs).toEqual({});
        expect(judgeKind('후원', 1, [pair({ height: 120 }), pair({ height: 120 }), pair()]).diffs['높이'].n).toBe(2);
    });
    it('예시와 실제 방송에서 같은 차이면 하나만, 기준일 전에는 참고로', () => {
        const kinds = { 'sample-d': judgeKind('후원 1,000원', 1, [pair({ height: 120 }, { base: 'donation' })]), donation: judgeKind('후원 1단계', 1, [pair({ height: 120 })]) };
        expect(lookFindings({ at: 1, kinds }, 5, 9).map((f) => [f.key, f.level])).toEqual([['look:sample-d', 'info']]);
        kinds.donation = judgeKind('후원 1단계', 1, [pair({ height: 120, images: [] })]);
        expect(lookFindings({ at: 1, kinds, missing: ['파티 후원'] }, 9, 9).map((f) => [f.key, f.level])).toEqual([['look:sample-d', 'risk'], ['look:donation', 'risk'], ['look:missing', 'risk']]);
    });
    it('화면은 글자를 그대로 넣지 않는다', () => {
        expect(looksHtml({ at: 1, kinds: { x: { name: '<b>', at: 1, pairs: 1, diffs: {} } } })).toContain('&lt;b&gt;');
    });
});
