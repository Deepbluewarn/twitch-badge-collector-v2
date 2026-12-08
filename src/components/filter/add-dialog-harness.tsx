/** 필터 추가 창 테스트용 틀. 설정(실제 reducer), 필터, 알림 컨텍스트를 채우고 추가된 필터를 모은다 */
import { useReducer } from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import '@/translate/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CompositeFilterElement } from '@/interfaces/filter';
import type { SettingInterface } from '@/interfaces/setting';
import { initialState, settingsReducer } from '@/reducer/setting';
import { GlobalSettingContext } from '@/context/GlobalSetting';
import { FilterGroupContext } from '@/context/FilterGroup';
import { AlertContext } from '@/context/Alert';
import FilterAddDialog from './FilterAddDialog';
import type { FilterDraft } from '@/filter/ai-json';

// 배지 목록을 받으러 나가지 않게. 목록은 빈 채로 둔다
vi.stubGlobal('fetch', async () => { throw new Error('no network in tests'); });

export function renderAddDialog(setting: Partial<SettingInterface> = {}, initialDrafts?: FilterDraft[]) {
    const added: CompositeFilterElement[] = [];
    const addAlert = vi.fn();
    const ctx = {
        filterGroup: [], setFilterGroup: vi.fn(), upsertCompositeFilter: vi.fn(() => true), removeSubFilter: vi.fn(), removeFilterField: vi.fn(),
        checkFilter: vi.fn(), addCompositeFilters: (list: CompositeFilterElement[]) => { added.push(...list); return true; },
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function Harness() {
        const [globalSetting, dispatchGlobalSetting] = useReducer(settingsReducer, { ...initialState, platform: "chzzk", ...setting } as SettingInterface) as [SettingInterface, React.Dispatch<any>];
        return (
            <QueryClientProvider client={client}>
                <GlobalSettingContext.Provider value={{ globalSetting, dispatchGlobalSetting }}>
                    <FilterGroupContext.Provider value={ctx as any}>
                        <AlertContext.Provider value={{ alerts: [], setAlerts: vi.fn(), addAlert }}>
                            <FilterAddDialog open onClose={vi.fn()} initialDrafts={initialDrafts} />
                        </AlertContext.Provider>
                    </FilterGroupContext.Provider>
                </GlobalSettingContext.Provider>
            </QueryClientProvider>
        );
    }
    return { ...render(<Harness />), added, addAlert };
}
