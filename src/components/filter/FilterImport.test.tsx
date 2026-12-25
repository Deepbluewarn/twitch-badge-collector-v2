// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fakeBrowser } from '@webext-core/fake-browser';
import type { CompositeFilterElement } from '@/interfaces/filter';

vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => k, getUILanguage: () => 'ko' } });
vi.mock('@/utils/badgeCache', () => ({ fetchBadgesCached: async () => [] }));
const { default: i18n } = await import('@/translate/i18n');
const { GlobalSettingContext } = await import('@/context/GlobalSetting');
const { FilterGroupTestProvider } = await import('./filter-group-harness');
const { FilterEntryActions } = await import('./FilterEntryActions');

const f = (id: string, platform: 'chzzk' | 'twitch' = 'chzzk'): CompositeFilterElement =>
    ({ id, filterType: 'include', filterNote: '', platform, filters: [{ id: `${id}a`, category: 'keyword', type: 'include', value: id }] });
const addAlert = vi.fn();
const stored = async () => ((await fakeBrowser.storage.local.get('filter')).filter as CompositeFilterElement[]).map(x => x.id);

/** 메뉴를 열고 백업 파일을 고른다 */
async function importFile(current: CompositeFilterElement[], file: unknown) {
    await fakeBrowser.storage.local.set({ filter: current });
    render(
        <QueryClientProvider client={new QueryClient()}>
            <GlobalSettingContext.Provider value={{ globalSetting: { platform: 'chzzk' }, dispatchGlobalSetting: vi.fn() } as any}>
                <FilterGroupTestProvider addAlert={addAlert}><FilterEntryActions tabs={[{ id: 'default', name: '' }]} onAdd={vi.fn()} onPasted={vi.fn()} /></FilterGroupTestProvider>
            </GlobalSettingContext.Provider>
        </QueryClientProvider>);
    await act(() => new Promise<void>(r => setTimeout(r, 30)));
    fireEvent.click(screen.getByRole('button', { name: i18n.t('ai_filter.more') }));
    const input = document.querySelector<HTMLInputElement>('#upload-filter')!;
    fireEvent.change(input, { target: { files: [new File([JSON.stringify(file)], 'backup.tbc')] } });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
}
const rowTexts = () => screen.getAllByRole('listitem').map(x => x.querySelector('p')!.textContent);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('필터 가져오기', () => {
    beforeEach(async () => { fakeBrowser.reset(); addAlert.mockClear(); await i18n.changeLanguage('ko'); });
    afterEach(cleanup);

    it('필터가 있으면 파일의 필터를 보여 주고 묻는다. 고르기 전에는 바꾸지 않고, 취소하면 그대로', async () => {
        await importFile([f('a'), f('b'), f('t', 'twitch')], [f('c')]);
        expect((await screen.findByRole('dialog')).textContent).toContain('필터 1개');
        expect(rowTexts()).toEqual(['c 키워드가 포함된 채팅을 수집합니다.']);
        expect(await stored()).toEqual(['a', 'b', 't']);
        click('취소');
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(await stored()).toEqual(['a', 'b', 't']);
    });

    it('목록에는 이 플랫폼 필터만, 메모와 들어갈 탭과 꺼짐을 함께 적는다. 꺼진 조건은 문장에서 뺀다', async () => {
        const atom = (value: string, type: 'include' | 'sleep') => ({ id: value, category: 'keyword', type, value });
        await importFile([f('a')], [
            { ...f('c'), filterNote: '메모', tabId: 'don', tabName: '후원' },
            { ...f('d'), filterType: 'sleep' },
            { ...f('e'), filters: [atom('켜짐', 'include'), atom('안 쓰는 조건', 'sleep')] },
            f('t', 'twitch'),
        ]);
        await screen.findByRole('dialog');
        const rows = screen.getAllByRole('listitem').map(x => x.textContent!);
        expect(rows).toHaveLength(3);
        expect(rows[0]).toContain('메모');
        expect(rows[0]).toContain('후원');
        expect(rows[1]).toContain('꺼짐');
        expect(rows[2]).toContain('켜짐 키워드가');
        expect(rows[2]).not.toContain('안 쓰는 조건');
    });

    it('추가는 지금 필터에 더한다', async () => {
        await importFile([f('a'), f('t', 'twitch')], [f('a'), f('c')]);
        await screen.findByRole('dialog');
        click('기존 필터에 추가');
        await waitFor(async () => expect(await stored()).toEqual(['a', 't', 'c']));
        // 일부만 겹치면 경고 없이 알림 하나에 함께 적는다
        expect(addAlert.mock.calls.map(c => c[0].message)).toEqual(['필터 1개를 가져왔습니다. 중복된 필터 1개는 제외했습니다.']);
    });

    it('모두 겹치면 이미 있는 필터라고만 알린다', async () => {
        await importFile([f('a')], [f('a')]);
        await screen.findByRole('dialog');
        click('기존 필터에 추가');
        expect(addAlert.mock.calls.map(c => c[0].message)).toEqual([i18n.t('alert.filter_already_exist')]);
        expect(await stored()).toEqual(['a']);
    });

    it('모두 교체는 이 플랫폼 필터만 바꾸고, 알림에서 되돌릴 수 있다', async () => {
        await importFile([f('a'), f('b'), f('t', 'twitch')], [f('c')]);
        await screen.findByRole('dialog');
        click('기존 필터 교체');
        await waitFor(async () => expect(await stored()).toEqual(['t', 'c']));
        const alert = addAlert.mock.calls.map(c => c[0]).find(a => a.action);
        expect(alert.message).toBe('필터 1개를 가져왔습니다.');
        act(() => alert.action.onClick());
        await waitFor(async () => expect(await stored()).toEqual(['a', 'b', 't']));
    });

    it('이 플랫폼 필터가 없으면 묻지 않고 가져온다', async () => {
        await importFile([f('t', 'twitch')], [f('c')]);
        await waitFor(async () => expect(await stored()).toEqual(['t', 'c']));
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});
