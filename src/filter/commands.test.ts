import { describe, it, expect } from 'vitest';
import type { AtomicFilterElement, CompositeFilterElement } from '@/interfaces/filter';
import { runFilterCommand, type FilterCommand, type FilterCommandResult } from './commands';
import type { FilterState } from './store';
import { findDuplicateFilterIds } from './duplicate';
import { exportFilters } from './import';
import { DEFAULT_TABS } from './tabs';

const atom = (value: string, over: Partial<AtomicFilterElement> = {}): AtomicFilterElement =>
    ({ id: `a-${value}`, category: 'keyword', type: 'include', value, ...over });
const f = (id: string, over: Partial<CompositeFilterElement> = {}): CompositeFilterElement =>
    ({ id, filterType: 'include', filterNote: '', platform: 'chzzk', filters: [atom(id)], ...over });
const twoTabs = [{ id: 'default', name: '' }, { id: 't2', name: '둘' }, { id: 't3', name: '셋' }];
const state = (filters: CompositeFilterElement[], tabs = twoTabs): FilterState => ({ filters, tabs });

function ok(r: FilterCommandResult) {
    if (!r.ok) throw new Error(`거절됨: ${r.reason}`);
    return r;
}
const run = (s: FilterState, cmd: FilterCommand) => runFilterCommand(s, cmd);

describe('추가', () => {
    it('같은 필터만 있으면 거절하고, 추가했다고 하지 않는다', () => {
        const r = run(state([f('a')]), { type: 'add', filters: [f('b', { filters: [atom('a')] })] });
        expect(r).toEqual({ ok: false, reason: 'duplicate' });
    });

    it('여럿 중 같은 필터는 건너뛰고 나머지는 넣는다', () => {
        const r = ok(run(state([f('a')]), { type: 'add', filters: [f('b', { filters: [atom('a')] }), f('c')] }));
        expect(r.state.filters.map(x => x.id)).toEqual(['a', 'c']);
        expect([r.count, r.skipped]).toEqual([1, 1]);
    });

    it('넣는 것끼리 같아도 하나만', () => {
        const r = ok(run(state([]), { type: 'add', filters: [f('b', { filters: [atom('x')] }), f('c', { filters: [atom('x')] })] }));
        expect(r.state.filters.map(x => x.id)).toEqual(['b']);
    });

    it('값이 빈 조건이 하나라도 있으면 아무것도 넣지 않는다', () => {
        const r = run(state([]), { type: 'add', filters: [f('b'), f('c', { filters: [atom('')] })] });
        expect(r).toEqual({ ok: false, reason: 'empty_sub_filter_value' });
    });

    it('조건 없는 필터는 넣지 않는다', () => {
        expect(run(state([]), { type: 'add', filters: [f('b', { filters: [] })] })).toEqual({ ok: false, reason: 'missing_sub_filters' });
    });

    it('조건 순서가 달라도 같은 필터이고, 목록의 중복 표시와 같은 기준이다', () => {
        const existing = f('a', { filters: [atom('x'), atom('y')] });
        const reordered = f('b', { filters: [atom('y'), atom('x')] });
        expect(run(state([existing]), { type: 'add', filters: [reordered] })).toEqual({ ok: false, reason: 'duplicate' });
        expect(findDuplicateFilterIds([existing, reordered]).size).toBe(2);
    });

    it('사람으로 고른 닉네임은 ID가 같으면 닉네임이 달라도 같은 필터', () => {
        const old = f('a', { filters: [atom('옛닉', { category: 'name', userId: 'u1' })] });
        const renamed = f('b', { filters: [atom('새닉', { category: 'name', userId: 'u1' })] });
        expect(run(state([old]), { type: 'add', filters: [renamed] })).toEqual({ ok: false, reason: 'duplicate' });
    });

    it('탭이 없는 필터는 고른 탭에 넣고, 다른 탭의 같은 필터는 중복이 아니다', () => {
        const r = ok(run(state([f('a')]), { type: 'add', filters: [f('b', { filters: [atom('a')] })], tab: 't2' }));
        expect(r.state.filters.map(x => x.tabId)).toEqual([undefined, 't2']);
    });

    it('탭을 정한 필터는 고른 탭으로 바꾸지 않는다', () => {
        const r = ok(run(state([]), { type: 'add', filters: [f('b', { tabId: 't3' })], tab: 't2' }));
        expect(r.state.filters[0].tabId).toBe('t3');
    });
});

describe('고치기', () => {
    it('checkDuplicate면 다른 필터와 같아질 때 거절한다', () => {
        const s = state([f('a'), f('b')]);
        expect(run(s, { type: 'save', filter: f('b', { filters: [atom('a')] }), checkDuplicate: true })).toEqual({ ok: false, reason: 'duplicate' });
        expect(ok(run(s, { type: 'save', filter: f('b', { filters: [atom('a')] }) })).state.filters[1].filters[0].value).toBe('a');
    });

    it('조건을 모두 지운 채 저장하지 않는다', () => {
        expect(run(state([f('a')]), { type: 'save', filter: f('a', { filters: [] }) })).toEqual({ ok: false, reason: 'missing_sub_filters' });
    });

    it('patch의 undefined는 칸을 지운다', () => {
        const r = ok(run(state([f('a', { filterChannelId: 'c', filterChannelName: '채널' })]), {
            type: 'patch', id: 'a', patch: { filterChannelId: undefined, filterChannelName: undefined, filterNote: '메모' },
        }));
        expect(r.state.filters[0]).not.toHaveProperty('filterChannelId');
        expect(r.state.filters[0]).not.toHaveProperty('filterChannelName');
        expect(r.state.filters[0].filterNote).toBe('메모');
    });
});

describe('조건 빼기', () => {
    it('조건이 여럿이면 그 조건만 뺀다', () => {
        const r = ok(run(state([f('a', { filters: [atom('x'), atom('y')] })]), { type: 'removeCondition', id: 'a', conditionId: 'a-x' }));
        expect(r.state.filters[0].filters.map(a => a.value)).toEqual(['y']);
        expect(r.removedFilter).toBeFalsy();
    });

    it('마지막 조건을 빼면 필터째 지우고, 되돌리면 원래 자리로', () => {
        const r = ok(run(state([f('a'), f('b'), f('c')]), { type: 'removeCondition', id: 'b', conditionId: 'a-b' }));
        expect(r.removedFilter).toBe(true);
        expect(r.state.filters.map(x => x.id)).toEqual(['a', 'c']);
        expect(r.state.filters.every(x => x.filters.length > 0)).toBe(true);
        expect(r.undo!(r.state).filters.map(x => x.id)).toEqual(['a', 'b', 'c']);
    });
});

describe('삭제', () => {
    it('되돌리면 원래 자리로, 그사이 같은 id가 다시 생겼으면 건너뛴다', () => {
        const r = ok(run(state([f('a'), f('b'), f('c')]), { type: 'delete', ids: new Set(['a', 'c']) }));
        expect(r.count).toBe(2);
        expect(r.undo!(r.state).filters.map(x => x.id)).toEqual(['a', 'b', 'c']);
        const readded = { ...r.state, filters: [...r.state.filters, f('c', { filterNote: '다시' })] };
        expect(r.undo!(readded).filters.filter(x => x.id === 'c')).toHaveLength(1);
    });
});

describe('탭 옮기기', () => {
    const s = () => state([f('a'), f('b', { tabId: 't2' }), f('c', { tabId: 't2' })]);

    it('고른 필터만 옮기고 센다', () => {
        const r = ok(run(s(), { type: 'move', ids: new Set(['a', 'b', 'x']), to: 't3' }));
        expect(r.count).toBe(2);
        expect(r.state.filters.map(x => x.tabId)).toEqual(['t3', 't3', 't2']);
    });

    it('되돌리면 원래 탭으로, tabId가 없던 필터는 없는 채로', () => {
        const r = ok(run(s(), { type: 'move', ids: new Set(['a', 'b']), to: 't3' }));
        const back = r.undo!(r.state).filters;
        expect(back.map(x => x.tabId)).toEqual([undefined, 't2', 't2']);
        expect('tabId' in back[0]).toBe(false);
    });

    it('되돌리기 전에 고친 다른 필터는 그대로 둔다', () => {
        const r = ok(run(s(), { type: 'move', ids: new Set(['a']), to: 't3' }));
        const edited = { ...r.state, filters: r.state.filters.map(x => x.id === 'c' ? { ...x, filterNote: '메모' } : x) };
        expect(r.undo!(edited).filters.find(x => x.id === 'c')!.filterNote).toBe('메모');
    });

    it('없는 탭으로는 옮기지 않는다', () => {
        expect(run(s(), { type: 'move', ids: new Set(['a']), to: 'gone' })).toEqual({ ok: false, reason: 'not_found' });
    });
});

describe('탭', () => {
    it('탭을 지우면 두 플랫폼의 그 탭 필터도 지우고, 되돌리면 탭과 필터가 함께 돌아온다', () => {
        const s = state([f('a'), f('b', { tabId: 't2' }), f('c', { tabId: 't2', platform: 'twitch' })]);
        const r = ok(run(s, { type: 'deleteTab', id: 't2' }));
        expect(r.state.filters.map(x => x.id)).toEqual(['a']);
        expect(r.state.tabs.map(x => x.id)).toEqual(['default', 't3']);
        expect(r.undo!(r.state)).toEqual(s);
    });

    it('첫 탭을 지우면 탭이 없던 필터(첫 탭 소속)도 지운다', () => {
        const r = ok(run(state([f('a'), f('b', { tabId: 't2' })]), { type: 'deleteTab', id: 'default' }));
        expect(r.state.filters.map(x => x.id)).toEqual(['b']);
    });

    it('마지막 탭은 지우지 않는다', () => {
        expect(run(state([f('a')], DEFAULT_TABS), { type: 'deleteTab', id: 'default' })).toEqual({ ok: false, reason: 'last_tab' });
    });

    it('같은 id 탭은 바꾸고 새 탭은 끝에. 색을 비우면 칸이 없다', () => {
        let s = ok(run(state([]), { type: 'saveTab', tab: { id: 't2', name: '이름', color: undefined } })).state;
        expect(s.tabs[1]).toEqual({ id: 't2', name: '이름' });
        s = ok(run(s, { type: 'saveTab', tab: { id: 'new', name: '새 탭', color: '#f00' } })).state;
        expect(s.tabs.map(x => x.id)).toEqual(['default', 't2', 't3', 'new']);
    });
});

describe('가져오기', () => {
    const cur = state([f('t1', { platform: 'twitch' }), f('c1')]);

    it('지금 플랫폼 필터만 바꾸고 다른 플랫폼은 그대로', () => {
        const r = ok(run(cur, { type: 'import', filters: [f('c2')], platform: 'chzzk', mode: 'replace' }));
        expect(r.state.filters.map(x => x.id)).toEqual(['t1', 'c2']);
    });

    it('가져온 것끼리 겹치면 하나만(추가와 같은 기준이라 조건 순서는 상관없다)', () => {
        const dup = [f('c2', { filters: [atom('x'), atom('y')] }), f('c3', { filters: [atom('y'), atom('x')] })];
        const r = ok(run(cur, { type: 'import', filters: dup, platform: 'chzzk', mode: 'replace' }));
        expect(r.state.filters.map(x => x.id)).toEqual(['t1', 'c2']);
        expect(r.skipped).toBe(1);
    });

    it('탭이 다르면 같은 필터도 중복이 아니고, 없는 탭은 백업에 적힌 이름으로 만든다', () => {
        const backup = exportFilters([f('a'), f('b', { filters: [atom('a')], tabId: 'don' })], [{ id: 'default', name: '' }, { id: 'don', name: '후원' }]);
        const r = ok(run(state([], DEFAULT_TABS), { type: 'import', filters: backup, platform: 'chzzk', mode: 'replace' }));
        expect(r.state.filters).toHaveLength(2);
        expect(r.state.tabs).toEqual([{ id: 'default', name: '' }, { id: 'don', name: '후원' }]);
    });
});

describe('가져오기: 추가, 되돌리기', () => {
    const cur = state([f('t1', { platform: 'twitch' }), f('c1'), f('c2')]);
    const imp = (s: FilterState, filters: CompositeFilterElement[], mode: 'add' | 'replace') => run(s, { type: 'import', filters, platform: 'chzzk', mode });

    it('추가는 지금 필터를 두고 더한다. 같은 필터는 건너뛰고 다른 플랫폼 필터는 넣지 않는다', () => {
        const r = ok(imp(cur, [f('c1'), f('c3'), f('t2', { platform: 'twitch' })], 'add'));
        expect(r.state.filters.map(x => x.id)).toEqual(['t1', 'c1', 'c2', 'c3']);
        expect([r.count, r.skipped]).toEqual([1, 1]);
    });

    it('id가 같고 내용이 다르면 새 id로 넣어 id가 겹치지 않는다', () => {
        const r = ok(imp(cur, [f('c1', { filters: [atom('고친 것')] })], 'add'));
        const ids = r.state.filters.map(x => x.id);
        expect(ids).toHaveLength(4);
        expect(new Set(ids).size).toBe(4);
        expect(r.state.filters[1]).toEqual(cur.filters[1]);
        expect(r.undo!(r.state)).toEqual(cur);
    });

    it('모두 같은 필터면 추가했다고 하지 않는다', () => {
        expect(imp(cur, [f('c1')], 'add')).toEqual({ ok: false, reason: 'duplicate' });
    });

    it('새 탭은 실제로 넣은 이 플랫폼 필터가 있을 때만 만든다', () => {
        const from = [...twoTabs, { id: 'x1', name: '쓰는 탭' }, { id: 'x2', name: '트위치 탭' }];
        const backup = exportFilters([f('n', { tabId: 'x1' }), f('t9', { platform: 'twitch', tabId: 'x2' })], from);
        const r = ok(imp(cur, backup, 'add'));
        expect(r.state.tabs.map(x => x.id)).toEqual(['default', 't2', 't3', 'x1']);
        expect(r.undo!(r.state)).toEqual(cur);
    });

    it('모두 교체를 되돌리면 원래 필터가 원래 자리로 돌아온다(id가 같은 것이 섞여도)', () => {
        const r = ok(imp(cur, [f('c1', { filterNote: '백업' }), f('c9')], 'replace'));
        expect(r.state.filters.map(x => x.id)).toEqual(['t1', 'c1', 'c9']);
        expect(r.undo!(r.state)).toEqual(cur);
    });

    it('되돌려도 그사이 추가한 필터와 그 탭은 남는다', () => {
        const backup = exportFilters([f('n', { tabId: 'x1' })], [...twoTabs, { id: 'x1', name: '새 탭' }]);
        const r = ok(imp(cur, backup, 'replace'));
        const later = ok(run(r.state, { type: 'add', filters: [f('mine', { tabId: 'x1' })] })).state;
        const back = r.undo!(later);
        expect(new Set(back.filters.map(x => x.id))).toEqual(new Set(['t1', 'c1', 'c2', 'mine']));
        expect(back.tabs.some(x => x.id === 'x1')).toBe(true);
    });
});

describe('채널 사진 채우기', () => {
    it('사진이 없는 치지직 채널 필터에만', () => {
        const s = state([f('a', { filterChannelId: 'c1' }), f('b', { filterChannelId: 'c1', filterChannelImage: 'old' }), f('t', { filterChannelId: 'c1', platform: 'twitch' })]);
        const r = ok(run(s, { type: 'channelImages', images: new Map([['c1', 'img']]) }));
        expect(r.state.filters.map(x => x.filterChannelImage)).toEqual(['img', 'old', undefined]);
        expect(r.count).toBe(1);
    });
});
