import { describe, it, expect, vi } from 'vitest';
import type { AiContext } from '../ai-json';
import type { JevQuota, JevState } from './client';
import { JevError } from './client';
import type { Ask, Plan } from './plan';
import { makeFilters, type MakeDeps } from './make';

const ctx = async (): Promise<AiContext> => ({ platform: 'chzzk', badges: [], kinds: ['donation'], tabs: [], defaultTabName: '기본' });
const plan: Plan = { drafts: [{ type: 'include', rows: [{ id: 'r', category: 'keyword', type: 'include', value: 'ㅋ' }] }], hints: [] };

/** ask를 몇 번 부르고 끝나는 가짜 planRequest. fail이 있으면 그 뒤에 던진다 */
function setup(o: { calls?: number; fail?: unknown } = {}) {
    let state: JevState = { apiKey: '', quota: {}, styleQuota: {}, noticeSeen: true };
    const sent: unknown[] = [];
    const asked: string[] = [];
    const deps: Partial<MakeDeps> = {
        plan: async (_input, ask: Ask) => {
            for (let i = 0; i < (o.calls ?? 2); i++) await ask({}, 'q');
            if (o.fail) throw o.fail;
            return plan;
        },
        direct: () => async () => { asked.push('direct'); return {}; },
        relay: (_c, _p, onQuota: (q: JevQuota) => void) => async () => { asked.push('relay'); onQuota({ remaining: 3 }); return {}; },
        send: async ev => { sent.push(ev); },
        update: async fn => { state = fn(state); },
        newId: () => 'make-1',
        now: () => 0,
    };
    return { deps, sent, asked, state: () => state };
}

describe('AI로 만들기 한 번', () => {
    it('내 키로 만들면 바로 Jev를 쓰고 이용 기록을 보내지 않는다', async () => {
        const t = setup();
        const r = await makeFilters('문장', 'my-key', [], ctx, t.deps);
        expect(r).toEqual({ ok: true, plan });
        expect(t.asked).toEqual(['direct', 'direct']);
        expect(t.sent).toEqual([]);
    });

    it('중계 서버로 만들면 남은 횟수를 저장하고, 호출 수를 담아 결과와 같은 만들기 번호로 보낸다', async () => {
        const t = setup();
        const r = await makeFilters('문장', '', [], ctx, t.deps);
        expect(r).toEqual({ ok: true, plan, makeId: 'make-1' });
        expect(t.asked).toEqual(['relay', 'relay']);
        expect(t.state().quota).toEqual({ remaining: 3 });
        expect(t.sent).toEqual([expect.objectContaining({ kind: 'make', id: 'make-1', outcome: 'filled', calls: 2, platform: 'chzzk' })]);
    });

    it('한도에 걸리면 한도를 저장하고 이용 기록은 보내지 않는다', async () => {
        const t = setup({ calls: 1, fail: new JevError('limit', { cooldownUntil: 99 }) });
        expect(await makeFilters('문장', '', [], ctx, t.deps)).toEqual({ ok: false, failure: 'limit' });
        expect(t.state().quota).toEqual({ remaining: 3, cooldownUntil: 99 });
        expect(t.sent).toEqual([]);
    });

    it('호출이 지나간 뒤 실패하면 오류로 보내고, 호출 전 실패는 보내지 않는다', async () => {
        const after = setup({ calls: 1, fail: new JevError('failed') });
        expect(await makeFilters('문장', '', [], ctx, after.deps)).toEqual({ ok: false, failure: 'failed' });
        expect(after.sent).toEqual([expect.objectContaining({ outcome: 'error', calls: 1 })]);

        const before = setup({ calls: 0, fail: new Error('boom') });
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(await makeFilters('문장', '', [], ctx, before.deps)).toEqual({ ok: false, failure: 'failed' });
        expect(before.sent).toEqual([]);
    });

    it('내 키가 거절되면 bad_key', async () => {
        const t = setup({ calls: 1, fail: new JevError('bad_key') });
        expect(await makeFilters('문장', 'bad', [], ctx, t.deps)).toEqual({ ok: false, failure: 'bad_key' });
        expect(t.sent).toEqual([]);
    });
});
