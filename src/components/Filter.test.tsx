// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { fakeBrowser } from '@webext-core/fake-browser';
import { DEFAULT_TABS } from '@/filter/tabs';
import { setCollectTabPicker } from '@/reducer/setting';

vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => k, getUILanguage: () => 'ko' } });
vi.mock('react-i18next', async orig => ({ ...await orig<object>(), useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'ko' } }) }));
// 배지 목록을 네트워크로 받는 부분은 이 시험과 무관하다
vi.mock('./filter/FilterEntryActions', () => ({ FilterEntryActions: () => null }));
vi.mock('./filter/FilterAddDialog', () => ({ default: () => null }));
const { default: Filter } = await import('./Filter');
const { GlobalSettingContext } = await import('@/context/GlobalSetting');
const { AlertContext } = await import('@/context/Alert');
const { FilterGroupContext } = await import('@/context/FilterGroup');

let search = '';
function Where() { search = useLocation().search; return null; }
const dispatch = vi.fn();
const open = (path: string, tabs = DEFAULT_TABS, setting = {}) => render(
    <MemoryRouter initialEntries={[path]}>
        <GlobalSettingContext.Provider value={{ globalSetting: { platform: 'chzzk', darkTheme: 'light', position: 'up', collectTabPicker: 'off', ...setting }, dispatchGlobalSetting: dispatch } as any}>
            <FilterGroupContext.Provider value={{ filterGroup: [], tabs, run: () => ({ ok: true }) } as any}>
                <AlertContext.Provider value={{ alerts: [], setAlerts: vi.fn(), addAlert: vi.fn() } as any}>
                    <Filter /><Where />
                </AlertContext.Provider>
            </FilterGroupContext.Provider>
        </GlobalSettingContext.Provider>
    </MemoryRouter>);

describe('Filter (팝업의 탭 추가로 열기)', () => {
    beforeEach(() => fakeBrowser.reset());
    afterEach(cleanup);
    const settle = () => act(() => new Promise<void>(r => setTimeout(r, 30)));

    it('addTab으로 열면 탭 추가 창이 열리고 주소에서 빠진다', async () => {
        open('/filter?addTab=1');
        expect(await screen.findByPlaceholderText('collect_tab.name_placeholder')).toBeTruthy();
        await waitFor(() => expect(search).toBe(''));
        expect(screen.getByPlaceholderText('collect_tab.name_placeholder')).toBeTruthy();
    });

    it('탭의 쓸모 한 줄은 탭이 하나뿐일 때만 보인다', async () => {
        open('/filter?addTab=1');
        expect(await screen.findByText('collect_tab.intro')).toBeTruthy();
        cleanup();
        open('/filter?addTab=1', [...DEFAULT_TABS, { id: 'don', name: '후원' }]);
        expect(await screen.findByPlaceholderText('collect_tab.name_placeholder')).toBeTruthy();
        expect(screen.queryByText('collect_tab.intro')).toBeNull();
    });

    const addTab = async () => {
        fireEvent.change(await screen.findByPlaceholderText('collect_tab.name_placeholder'), { target: { value: '후원' } });
        fireEvent.keyDown(screen.getByPlaceholderText('collect_tab.name_placeholder'), { key: 'Enter' });
        await waitFor(() => expect(screen.queryByPlaceholderText('collect_tab.name_placeholder')).toBeNull());
    };

    it('첫 탭을 추가하면 탭 전환 소개 창을 띄우고, 활성화하면 설정을 켜고 닫는다', async () => {
        dispatch.mockClear();
        open('/filter?addTab=1');
        await addTab();
        fireEvent.click(await screen.findByRole('button', { name: 'collect_tab.picker_enable' }));
        expect(dispatch).toHaveBeenCalledWith(setCollectTabPicker('on'));
        expect(screen.queryByText('collect_tab.picker_guide')).toBeNull();
    });

    it('소개 창을 닫으면 설정을 바꾸지 않는다', async () => {
        dispatch.mockClear();
        open('/filter?addTab=1');
        await addTab();
        fireEvent.click(await screen.findByRole('button', { name: 'common.close' }));
        expect(screen.queryByText('collect_tab.picker_guide')).toBeNull();
        expect(dispatch).not.toHaveBeenCalled();
    });

    it('소개 창은 설치 후 한 번만 뜬다. 탭을 지우고 다시 추가해도 뜨지 않는다', async () => {
        open('/filter?addTab=1');
        await addTab();
        expect(await screen.findByText('collect_tab.picker_guide')).toBeTruthy();
        cleanup();
        open('/filter?addTab=1');
        await addTab();
        await settle();
        expect(screen.queryByText('collect_tab.picker_guide')).toBeNull();
    });

    it('처음부터 탭이 둘인 새 설치도 탭을 처음 추가하면 뜬다', async () => {
        open('/filter?addTab=1', [...DEFAULT_TABS, { id: 'donation', name: '후원' }]);
        await addTab();
        expect(await screen.findByText('collect_tab.picker_guide')).toBeTruthy();
    });

    it('이미 켠 사람에게는 띄우지 않는다', async () => {
        open('/filter?addTab=1', DEFAULT_TABS, { collectTabPicker: 'on' });
        await addTab();
        await settle();
        expect(screen.queryByText('collect_tab.picker_guide')).toBeNull();
    });

    it('그냥 열면 탭 추가 창이 없다', () => {
        open('/filter');
        expect(screen.queryByPlaceholderText('collect_tab.name_placeholder')).toBeNull();
    });
});
