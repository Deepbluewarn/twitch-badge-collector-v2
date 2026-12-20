import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeBrowser } from '@webext-core/fake-browser';
import type { AtomicFilterElement } from '@/interfaces/filter';
import type { FilterDraft } from '../ai-json';
import { ANONYMOUS_STATS_KEY } from '@/telemetry/usage-stats';
import type { DecisionEvent } from './events';

vi.stubGlobal('browser', fakeBrowser);
const { createDecisionTracker, draftsKey, makeEvent, sendJevEvent } = await import('./events');

const row = (category: AtomicFilterElement['category'], value: string, type: 'include' | 'exclude' = 'include'): AtomicFilterElement => ({ id: value, category, value, type });
const draft = (rows: AtomicFilterElement[], type: 'include' | 'exclude' = 'include'): FilterDraft => ({ type, rows });

describe('makeEvent', () => {
    const base = { id: 'm', platform: 'chzzk', request: '매니저 채팅만 모아줘', calls: 3, ms: 2100.4 };
    it('채움: 필터 수와 조건 종류별 수, 값은 담지 않는다', () => {
        const ev = makeEvent({ ...base, plan: { drafts: [draft([row('badge', 'https://x/m.png'), row('keyword', 'ㅋㅋ')])], hints: [], guessed: true, channel: '나나양' } });
        expect(ev).toEqual({
            kind: 'make', id: 'm', platform: 'chzzk', outcome: 'filled', hints: [], drafts: 1,
            conds: { badge: 1, name: 0, keyword: 1, kind: 0 }, calls: 3, ms: 2100, length: 11, guessed: true, channel: true, tab: false,
        });
        expect(JSON.stringify(ev)).not.toMatch(/ㅋㅋ|나나양|매니저|m\.png/);
    });
    it('만들지 않음은 이유 코드, 이유가 없으면 조건 없음, 던지면 오류', () => {
        expect(makeEvent({ ...base, plan: { drafts: [], hints: ['tab'] } })).toMatchObject({ outcome: 'hint', hints: ['tab'], drafts: 0 });
        expect(makeEvent({ ...base, plan: { drafts: [], hints: [] } }).outcome).toBe('unclear');
        expect(makeEvent({ ...base, plan: { drafts: [], hints: [], removals: [{ id: 'kk', p: 1 }], change: 'sleep' } }).outcome).toBe('filled');
        expect(makeEvent({ ...base, error: true }).outcome).toBe('error');
    });
});

describe('draftsKey', () => {
    it('순서는 보지 않고 값, 일치/불일치, 수집/제외는 본다', () => {
        const a = [draft([row('keyword', 'a'), row('badge', 'b')]), draft([row('name', 'n')], 'exclude')];
        expect(draftsKey([...a].reverse())).toBe(draftsKey(a));
        expect(draftsKey([draft([row('keyword', 'a', 'exclude'), row('badge', 'b')]), a[1]])).not.toBe(draftsKey(a));
        expect(draftsKey([a[0], draft([row('name', 'n')])])).not.toBe(draftsKey(a));
    });
});

describe('createDecisionTracker', () => {
    const list = [draft([row('keyword', 'ㅋㅋ')])];
    let sent: DecisionEvent[];
    let tr: ReturnType<typeof createDecisionTracker>;
    beforeEach(() => { sent = []; tr = createDecisionTracker(ev => sent.push(ev)); });
    const pick = () => sent.map(e => [e.decision, e.edited, e.drafts]);

    it('그대로 추가', () => {
        tr.start('m', 'chzzk', list, 0);
        tr.decide('added', list, 12_000);
        expect(sent).toEqual([{ kind: 'decision', id: 'm', platform: 'chzzk', decision: 'added', edited: false, drafts: 1, secs: 12 }]);
    });
    it('취소한 뒤 고쳐서 추가하면 둘 다, 추가 뒤 닫기는 보내지 않는다', () => {
        tr.start('m', 'chzzk', list, 0);
        tr.decide('cancelled', list);
        tr.decide('added', [draft([row('keyword', 'ㅎㅎ')])]);
        tr.decide('abandoned');
        expect(pick()).toEqual([['cancelled', false, 0], ['added', true, 1]]);
    });
    it('창을 닫으면 떠남, 다시 만들면 앞 결과는 다시 만듦', () => {
        tr.start('a', 'chzzk', list);
        tr.start('b', 'chzzk', list);
        tr.decide('abandoned');
        expect(sent.map(e => [e.id, e.decision])).toEqual([['a', 'remade'], ['b', 'abandoned']]);
    });
    it('다시 만들었는데 결과가 비면 앞 결과는 다시 만듦, 그 뒤 결정은 없다', () => {
        tr.start('a', 'chzzk', list);
        tr.drop();
        tr.decide('abandoned');
        expect(sent.map(e => e.decision)).toEqual(['remade']);
    });
    it('JSON 붙여넣기(reset)는 따라가지 않는다', () => {
        tr.reset();
        tr.decide('added', list);
        expect(sent).toEqual([]);
    });
});

describe('sendJevEvent', () => {
    const ev = makeEvent({ id: 'm', platform: 'chzzk', request: 'x', calls: 1, ms: 1, plan: { drafts: [], hints: [] } });
    beforeEach(() => { fakeBrowser.reset(); fakeBrowser.runtime.getManifest = () => ({ version: '2.33.0' }) as never; });

    it('익명 사용 통계를 켜 두면 설치 ID와 기록, 버전만 보낸다', async () => {
        const f = vi.fn(async () => new Response(null, { status: 204 }));
        await sendJevEvent(ev, f as unknown as typeof fetch);
        expect(f).toHaveBeenCalledOnce();
        const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
        expect(Object.keys(body).sort()).toEqual(['client', 'event']);
        expect(body.event).toMatchObject({ kind: 'make', outcome: 'unclear', v: '2.33.0' });
        expect(body.event).not.toHaveProperty('request');
    });
    it('익명 사용 통계를 끄면 보내지 않는다', async () => {
        await fakeBrowser.storage.local.set({ [ANONYMOUS_STATS_KEY]: 'off' });
        const f = vi.fn();
        await sendJevEvent(ev, f as unknown as typeof fetch);
        expect(f).not.toHaveBeenCalled();
    });
    it('보내다 실패해도 던지지 않는다', async () => {
        await expect(sendJevEvent(ev, (async () => { throw new Error('offline'); }) as unknown as typeof fetch)).resolves.toBeUndefined();
    });
});
