// @vitest-environment happy-dom
/** 필터 그룹 hook: 명령 결과를 저장하고 거절을 알린다. 자기가 쓴 값이 돌아와도 그사이 변경을 덮지 않는다 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import '@/translate/i18n';
import type { CompositeFilterElement } from '@/interfaces/filter';
import { AlertContext } from '@/context/Alert';
import { COLLECT_TABS_KEY } from '@/filter/tabs';

vi.stubGlobal('browser', fakeBrowser);
const { default: useFilterGroup } = await import('./useFilterGroup');

const f = (id: string, value = id, over: Partial<CompositeFilterElement> = {}): CompositeFilterElement =>
    ({ id, filterType: 'include', filterNote: '', platform: 'chzzk', filters: [{ id: `a-${id}`, category: 'keyword', type: 'include', value }], ...over });
const stored = async () => (await fakeBrowser.storage.local.get('filter')).filter as CompositeFilterElement[];

async function setup(filters: CompositeFilterElement[]) {
    await fakeBrowser.storage.local.set({ filter: filters });
    const addAlert = vi.fn(), setAlerts = vi.fn();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
        <AlertContext.Provider value={{ alerts: [], setAlerts, addAlert }}>{children}</AlertContext.Provider>;
    const hook = renderHook(() => useFilterGroup('chzzk'), { wrapper });
    await waitFor(() => expect(hook.result.current.filterGroup).toHaveLength(filters.length));
    return { hook, addAlert, setAlerts };
}

describe('useFilterGroup', () => {
    beforeEach(() => fakeBrowser.reset());

    it('같은 필터를 추가하면 실패를 돌려주고 경고 하나만, 저장하지 않는다', async () => {
        const { hook, addAlert } = await setup([f('a')]);
        let r!: ReturnType<typeof hook.result.current.run>;
        act(() => { r = hook.result.current.run({ type: 'add', filters: [f('b', 'a')] }); });
        expect(r.ok).toBe(false);
        expect(addAlert).toHaveBeenCalledTimes(1);
        expect(addAlert.mock.calls[0][0].serverity).toBe('warning');
        expect((await stored()).map(x => x.id)).toEqual(['a']);
    });

    it('마지막 조건을 빼면 필터가 저장소에서 사라지고, 되돌리면 돌아온다', async () => {
        const { hook } = await setup([f('a'), f('b')]);
        let r!: ReturnType<typeof hook.result.current.run>;
        act(() => { r = hook.result.current.run({ type: 'removeCondition', id: 'a', conditionId: 'a-a' }); });
        await waitFor(async () => expect((await stored()).map(x => x.id)).toEqual(['b']));
        expect(r.ok && r.removedFilter).toBe(true);
        act(() => { if (r.ok) r.undo!(); });
        await waitFor(async () => expect((await stored()).map(x => x.id)).toEqual(['a', 'b']));
    });

    it('연달아 바꿔도 먼저 쓴 값이 돌아와 나중 변경을 덮지 않는다', async () => {
        const { hook } = await setup([f('a')]);
        act(() => { hook.result.current.run({ type: 'add', filters: [f('b')] }); });
        act(() => { hook.result.current.run({ type: 'add', filters: [f('c')] }); });
        await new Promise(r => setTimeout(r, 20));
        expect(hook.result.current.filterGroup.map(x => x.id)).toEqual(['a', 'b', 'c']);
        expect((await stored()).map(x => x.id)).toEqual(['a', 'b', 'c']);
    });

    it('탭을 지우면 탭과 그 탭 필터를 한 번에 쓴다', async () => {
        await fakeBrowser.storage.local.set({ [COLLECT_TABS_KEY]: [{ id: 'default', name: '' }, { id: 't2', name: '둘' }] });
        const { hook } = await setup([f('a'), f('b', 'b', { tabId: 't2' })]);
        await waitFor(() => expect(hook.result.current.tabs).toHaveLength(2));
        const writes = vi.fn();
        fakeBrowser.storage.local.onChanged.addListener(writes);
        act(() => { hook.result.current.run({ type: 'deleteTab', id: 't2' }); });
        await waitFor(() => expect(writes).toHaveBeenCalledTimes(1));
        expect(Object.keys(writes.mock.calls[0][0]).sort()).toEqual([COLLECT_TABS_KEY, 'filter'].sort());
    });

    it('다른 곳(다른 설정 탭, 업데이트 이전)에서 바꾼 값은 따라간다', async () => {
        const { hook } = await setup([f('a')]);
        await fakeBrowser.storage.local.set({ filter: [f('a'), f('z')] });
        await waitFor(() => expect(hook.result.current.filterGroup.map(x => x.id)).toEqual(['a', 'z']));
    });

    it('판정은 지금 플랫폼 필터만 본다', async () => {
        const { hook } = await setup([f('a', '안녕', { platform: 'twitch' }), f('b', '반가워')]);
        const chat = (text: string) => ({ badges: [], textContents: [text], loginName: 'x', nickName: 'x' });
        expect(hook.result.current.checkFilter(chat('안녕')).pass).toBe(false);
        expect(hook.result.current.checkFilter(chat('반가워')).pass).toBe(true);
    });

    describe('저장 실패', () => {
        const failOnce = () => vi.spyOn(fakeBrowser.storage.local, 'set').mockRejectedValueOnce(new Error('disk'));

        it('저장하지 못하면 알리고, 화면을 저장된 필터로 되돌린다', async () => {
            const { hook, setAlerts } = await setup([f('a')]);
            failOnce();
            act(() => { hook.result.current.run({ type: 'add', filters: [f('b')] }); });
            await waitFor(() => expect(setAlerts).toHaveBeenCalledTimes(1));
            expect(setAlerts.mock.calls[0][0]).toMatchObject([{ serverity: 'error' }]);
            await waitFor(() => expect(hook.result.current.filterGroup.map(x => x.id)).toEqual(['a']));
        });

        it('실패한 뒤 이어서 바꾼 것은 저장되고, 화면과 저장소가 같다', async () => {
            const { hook } = await setup([f('a')]);
            failOnce();
            act(() => { hook.result.current.run({ type: 'add', filters: [f('b')] }); });
            act(() => { hook.result.current.run({ type: 'add', filters: [f('c')] }); });
            await new Promise(r => setTimeout(r, 30));
            expect(hook.result.current.filterGroup).toEqual(await stored());
            expect(hook.result.current.filterGroup.map(x => x.id)).toContain('c');
        });
    });
});
