import { describe, expect, it } from 'vitest';
import { judgeUpdate, problemsOf, type UpdateRun } from './update-judge.ts';

const keys = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `u${from + i}_1_r`);
const tab = (k: string[], over = {}) => ({ pane: k.length, stale: 0, notice: false, keys: k, ...over });
const good: UpdateRun = {
    name: 'a', socket: false, from: '1.0.0', to: '1.0.1',
    before: tab(keys(20)), after: { ...tab(keys(24)), version: '1.0.1' }, resumed: true,
    gap: ['0ms 모아보기 30', '7800ms 모아보기 30 안내 띠'],
};
const of = (over: Partial<UpdateRun>) => problemsOf({ ...good, ...over });
const after = (k: string[], over = {}) => ({ ...tab(k, over), version: '1.0.1' });

describe('실제 업데이트 시험 판정', () => {
    it('채팅이 남고 수집이 이어지면 정상', () => { expect(of({})).toEqual({ problems: [] }); });
    it('채팅이 사라지면 찾는다. 상한에 가까우면 오래된 채팅은 지워져도 된다', () => {
        expect(of({ after: after(keys(8, 20)) }).problems).toEqual(['lost']);
        expect(of({ after: after([]) }).problems).toContain('pane');
        expect(of({ after: after(keys(98, 10)) }).problems).toEqual([]);
    });
    it('옛 창이 남거나, 안내가 뜨거나, 수집이 멈추거나, 버전이 그대로면 찾는다', () => {
        expect(of({ after: after(keys(24), { stale: 1 }) }).problems).toEqual(['pane']);
        expect(of({ after: after(keys(24), { notice: true }) }).problems).toEqual(['notice']);
        expect(of({ resumed: false }).problems).toEqual(['stopped']);
        expect(of({ after: { ...after(keys(24)), version: '1.0.0' } }).problems).toEqual(['version']);
    });
    it('빈틈 동안 창이 비면 찾는다 (v2.24.0). 안내가 뜬 뒤의 변화는 보지 않는다', () => {
        expect(of({ gap: ['0ms 모아보기 30', '900ms 모아보기 0', '7800ms 모아보기 0 안내 띠'] }).problems).toEqual(['gap']);
        expect(of({ gap: ['0ms 모아보기 30', '900ms 모아보기 창 없음', '7800ms 모아보기 창 없음 안내 띠'] }).problems).toEqual(['gap']);
        expect(of({ gap: ['0ms 모아보기 30'] }).problems).toEqual(['gap-notice']);
    });
    it('소켓이 꺼지지 않았거나 방송이 조용하면 확인 못 함', () => {
        expect(of({ before: tab(['u_1', 'v_2']) }).unknown).toBe('소켓이 꺼지지 않음');
        const r = judgeUpdate([{ ...good, error: '방송 채팅이 적음' }, { ...good, name: 'b' }], 1);
        expect(r).toMatchObject({ status: 'ok', unknownParts: [{ part: 'a' }] });
        expect(judgeUpdate([{ ...good, error: 'x' }], 1).status).toBe('unknown');
    });
});
