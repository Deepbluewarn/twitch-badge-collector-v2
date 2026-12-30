import { describe, expect, it } from 'vitest';
import { hasPanel, keepFrame, PANEL_H, PANEL_W, pending, pickTargets, users, type Frame, type Labels } from './screens-judge.ts';

const H = 3_600_000, D = 24 * H, NOW = 100 * D;
const frame = (channelId: string, ago: number, panel = true): Frame => ({ id: `${NOW - ago}_${channelId}`, at: NOW - ago, channelId, channelName: channelId, viewers: 1, title: '', panel });
const label = (f: Frame, answer: 'yes' | 'no'): Labels => ({ [f.id]: { answer, at: NOW, frameAt: f.at, channelId: f.channelId, channelName: f.channelName } });
const pick = (frames: Frame[], labels: Labels = {}) => pickTargets([{ channelId: 'a' }, { channelId: 'b' }, { channelId: 'c' }], frames, labels, NOW, 2).map((t) => t.channelId);

describe('찍을 채널', () => {
    it('시청자 많은 순으로 정한 수만큼', () => expect(pick([])).toEqual(['a', 'b']));
    it('하루 안에 찍은 채널은 건너뛴다', () => {
        expect(pick([frame('a', 5 * H)])).toEqual(['b', 'c']);
        expect(pick([frame('a', D)])).toEqual(['a', 'b']);
    });
    it('쓰는 채널은 다시 찍지 않고, 쓰지 않던 채널은 7일 뒤에 찍는다', () => {
        const old = frame('a', 60 * D), f = frame('a', 3 * D), hidden = frame('a', 3 * D, false);
        expect(pick([old], label(old, 'yes'))).toEqual(['b', 'c']);
        expect(pick([f], label(f, 'no'))).toEqual(['b', 'c']);
        // 채팅창이 안 보인 화면은 답이 아니라 다음 날 다시 본다
        expect(pick([hidden], label(hidden, 'no'))).toEqual(['a', 'b']);
    });
});

it('30일이 지난 화면은 버리고 확장을 쓰는 화면은 남긴다', () => {
    const f = frame('a', 31 * D);
    expect(keepFrame(f, {}, NOW)).toBe(false);
    expect(keepFrame(f, label(f, 'no'), NOW)).toBe(false);
    expect(keepFrame(f, label(f, 'yes'), NOW)).toBe(true);
    expect(keepFrame(frame('a', 29 * D), {}, NOW)).toBe(true);
});

it('확인할 화면: 답한 것과 이미 쓰는 채널은 빼고 최근 것부터', () => {
    const a1 = frame('a', 3 * D), a2 = frame('a', 2 * D), b = frame('b', D), c = frame('c', H), d = frame('d', H, false);
    const labels = { ...label(a1, 'yes'), ...label(c, 'no') };
    expect(pending([a1, a2, b, c, d, frame('e', 0)], labels, true).map((f) => f.channelId)).toEqual(['e', 'b']);
    expect(pending([d], labels, false)).toEqual([d]);
});

it('Jev 확률이 있으면 배경색 규칙 대신 쓰고, 높은 것부터 보인다', () => {
    const f = (id: string, panel: boolean, jev?: number) => ({ ...frame(id, D, panel), jev });
    const all = [f('unasked', true), f('low', true, 0.19), f('edge', false, 0.2), f('high', false, 0.9), f('hidden', false)];
    expect(pending(all, {}, true).map((x) => x.channelId)).toEqual(['high', 'edge', 'unasked']);
    expect(pending(all, {}, false).map((x) => x.channelId)).toEqual(['low', 'hidden']);
    // 채팅창이 보였는데 쓰지 않던 채널은 7일 뒤에
    const a = { ...frame('a', 3 * D, false), jev: 0.9 };
    expect(pick([a], label(a, 'no'))).toEqual(['b', 'c']);
});

it('쓰는 채널은 하나로 묶고 처음 본 때를 적는다', () => {
    const f1 = frame('a', 3 * D), f2 = frame('a', D), b = frame('b', 2 * D);
    expect(users({ ...label(f2, 'yes'), ...label(f1, 'yes'), ...label(b, 'yes') }).map((u) => [u.channelId, u.first])).toEqual([['b', b.at], ['a', f1.at]]);
});

describe('채팅창 구분', () => {
    /** x0부터 폭 w만큼 배경색을 칠하고, 줄마다 글자처럼 share만큼만 남긴다 */
    const draw = (bg: number[], x0: number, w: number, share = 1) => {
        const rgb = new Uint8Array(PANEL_W * PANEL_H * 3).fill(120);
        for (let y = 0; y < PANEL_H * share; y++) for (let x = x0; x < x0 + w; x++) rgb.set(bg, (y * PANEL_W + x) * 3);
        return rgb;
    };
    it('어두운 테마와 밝은 테마의 채팅창을 찾는다', () => {
        expect(hasPanel(draw([18, 22, 23], 400, 70))).toBe(true);
        expect(hasPanel(draw([255, 255, 255], 360, 90))).toBe(true);
        expect(hasPanel(draw([18, 22, 23], 0, 70))).toBe(true);
    });
    it('후원 카드가 많이 덮어도 찾는다', () => expect(hasPanel(draw([18, 22, 23], 400, 70, 0.35))).toBe(true));
    it('좁은 띠, 검은 화면, 다른 색은 아니다', () => {
        expect(hasPanel(draw([18, 22, 23], 400, 20))).toBe(false);
        expect(hasPanel(draw([0, 0, 0], 0, PANEL_W))).toBe(false);
        expect(hasPanel(draw([10, 20, 60], 0, PANEL_W))).toBe(false);
    });
});
