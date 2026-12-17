import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeBrowser } from '@webext-core/fake-browser';
import { COLLECT_TABS_KEY, DEFAULT_TABS } from './tabs';

vi.stubGlobal('browser', fakeBrowser);
const { normalizeFilterGroup, updateStoredFilters, watchFilterState, writeFilterState, FILTER_KEY } = await import('./store');

const composite = (id: string, over: Record<string, unknown> = {}): any =>
    ({ id, filterType: 'include', filterNote: '', platform: 'chzzk', filters: [{ id: `a-${id}`, category: 'keyword', type: 'include', value: id }], ...over });

describe('normalizeFilterGroup', () => {
    it('배열이 아니면 빈 목록', () => {
        expect(normalizeFilterGroup(undefined)).toEqual([]);
        expect(normalizeFilterGroup({})).toEqual([]);
    });

    it('조건 없는 필터는 버린다(모든 채팅에 맞는다)', () => {
        expect(normalizeFilterGroup([composite('a'), composite('b', { filters: [] })]).map(f => f.id)).toEqual(['a']);
    });

    it('값이 문자열이 아닌 조건이 있는 필터는 버린다', () => {
        const bad = composite('b', { filters: [{ id: 'x', category: 'keyword', type: 'include', value: 3 }] });
        expect(normalizeFilterGroup([composite('a'), bad, null]).map(f => f.id)).toEqual(['a']);
    });

    it('플랫폼 없는 옛 필터는 트위치', () => {
        expect(normalizeFilterGroup([composite('a', { platform: undefined })])[0].platform).toBe('twitch');
    });
});

describe('watchFilterState', () => {
    beforeEach(() => fakeBrowser.reset());

    it('읽은 값을 넘기고, 필터나 탭이 바뀌면 한 벌을 다시 넘긴다', async () => {
        await fakeBrowser.storage.local.set({ [FILTER_KEY]: [composite('a')] });
        const seen = vi.fn();
        const stop = watchFilterState(seen);
        await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
        expect(seen.mock.calls[0][0]).toEqual({ filters: [composite('a')], tabs: DEFAULT_TABS });

        const tabs = [{ id: 'default', name: '' }, { id: 't2', name: '둘' }];
        await writeFilterState({ tabs });
        await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(2));
        expect(seen.mock.calls[1][0]).toEqual({ filters: [composite('a')], tabs });

        stop();
        await writeFilterState({ filters: [] });
        expect(seen).toHaveBeenCalledTimes(2);
    });

    it('필터와 탭을 함께 쓰면 한 번에 바뀐다', async () => {
        const seen = vi.fn();
        watchFilterState(seen);
        await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
        await writeFilterState({ filters: [composite('a', { tabId: 't2' })], tabs: [{ id: 'default', name: '' }, { id: 't2', name: '둘' }] });
        await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(2));
        expect(seen.mock.calls[1][0].tabs).toHaveLength(2);
    });

    it('다른 키 변경은 넘기지 않는다', async () => {
        const seen = vi.fn();
        watchFilterState(seen);
        await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));
        await fakeBrowser.storage.local.set({ other: 1 });
        expect(seen).toHaveBeenCalledTimes(1);
    });
});

describe('updateStoredFilters', () => {
    beforeEach(() => fakeBrowser.reset());
    const stored = async () => (await fakeBrowser.storage.local.get(FILTER_KEY))[FILTER_KEY];

    it('다듬어 바뀐 것이 있으면 fn이 null이어도 쓴다(조건 없는 필터 삭제)', async () => {
        await fakeBrowser.storage.local.set({ [FILTER_KEY]: [composite('a'), composite('b', { filters: [] })] });
        await updateStoredFilters(() => null);
        expect((await stored()).map((f: { id: string }) => f.id)).toEqual(['a']);
    });

    it('바뀐 것이 없으면 쓰지 않는다', async () => {
        await fakeBrowser.storage.local.set({ [FILTER_KEY]: [composite('a')] });
        const onChanged = vi.fn();
        fakeBrowser.storage.local.onChanged.addListener(onChanged);
        await updateStoredFilters(() => null);
        expect(onChanged).not.toHaveBeenCalled();
    });

    it('fn 결과를 쓰고 탭은 건드리지 않는다', async () => {
        const tabs = [{ id: 'default', name: '' }, { id: 't2', name: '둘' }];
        await fakeBrowser.storage.local.set({ [FILTER_KEY]: [composite('a')], [COLLECT_TABS_KEY]: tabs });
        await updateStoredFilters(list => list.map(f => ({ ...f, filterNote: '메모' })));
        expect((await stored())[0].filterNote).toBe('메모');
        expect((await fakeBrowser.storage.local.get(COLLECT_TABS_KEY))[COLLECT_TABS_KEY]).toEqual(tabs);
    });
});
