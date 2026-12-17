/** 필터 추가 창(수정 모드 포함) 테스트용 틀. 설정(실제 reducer), 필터, 알림 컨텍스트를 채우고 추가, 저장된 필터를 모은다 */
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
import { runFilterCommand, type FilterCommand } from '@/filter/commands';
import type { FilterState } from '@/filter/store';
import { DEFAULT_TABS } from '@/filter/tabs';
import useFilterState from '@/hooks/useFilterState';

// 배지 목록을 받으러 나가지 않게. 목록은 빈 채로 둔다
vi.stubGlobal('fetch', async () => { throw new Error('no network in tests'); });

export function renderAddDialog(setting: Partial<SettingInterface> = {}, initialDrafts?: FilterDraft[], edit?: { row: CompositeFilterElement; focus?: string; existing?: CompositeFilterElement[] }, target?: { value: string; onChange: (id: string) => void }, existing: CompositeFilterElement[] = []) {
    const added: CompositeFilterElement[] = [];
    const saved: CompositeFilterElement[] = [];
    const addAlert = vi.fn();
    const onClose = vi.fn();
    // 실제 명령(src/filter/commands.ts)을 돌린다. 수정 창의 같은 필터 거절도 실제 규칙으로
    let state: FilterState = { filters: [...existing, ...(edit?.existing ?? []), ...(edit ? [edit.row] : [])], tabs: DEFAULT_TABS };
    const run = (cmd: FilterCommand) => {
        const r = runFilterCommand(state, cmd);
        if (!r.ok) return r;
        if (cmd.type === 'add') added.push(...r.state.filters.filter(f => !state.filters.some(x => x.id === f.id)));
        if (cmd.type === 'save') saved.push(cmd.filter);
        state = r.state;
        return r;
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function Harness() {
        // 탭은 가짜 저장소에서 읽는다(시험이 저장소에 탭을 넣어 둔다)
        const { tabs } = useFilterState();
        state = { ...state, tabs };
        const ctx = { filterGroup: state.filters, tabs, filterGroupRef: { current: [] }, run, checkFilter: vi.fn() };
        const [globalSetting, dispatchGlobalSetting] = useReducer(settingsReducer, { ...initialState, platform: "chzzk", ...setting } as SettingInterface) as [SettingInterface, React.Dispatch<any>];
        return (
            <QueryClientProvider client={client}>
                <GlobalSettingContext.Provider value={{ globalSetting, dispatchGlobalSetting }}>
                    <FilterGroupContext.Provider value={ctx as any}>
                        <AlertContext.Provider value={{ alerts: [], setAlerts: vi.fn(), addAlert }}>
                            <FilterAddDialog open onClose={onClose} initialDrafts={initialDrafts} editing={edit?.row} focus={edit?.focus} target={target} />
                        </AlertContext.Provider>
                    </FilterGroupContext.Provider>
                </GlobalSettingContext.Provider>
            </QueryClientProvider>
        );
    }
    return { ...render(<Harness />), added, saved, addAlert, onClose };
}
