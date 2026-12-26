// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import type { CollectTab } from '@/filter/tabs';
import type { CompositeFilterElement } from '@/interfaces/filter';

// 팝업과 수집 창은 browser.i18n으로 문구를 받는다. 키를 그대로 돌려 문구 대신 키로 찾는다
const messages: Record<string, string> = { collectTabDefault: '기본' };
vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => messages[k] ?? k } });
const { PopupTabRow } = await import('./PopupTabRow');
const { CollectTabPicker } = await import('../Extension/CollectTabPicker');
const { TabPickerList } = await import('./CollectTabParts');
const { GlobalSettingContext } = await import('@/context/GlobalSetting');
const { default: useGlobalSetting } = await import('@/hooks/useGlobalSettingExtension');

const onAddTab = vi.fn();
function Popup() {
    return <GlobalSettingContext.Provider value={useGlobalSetting()}><PopupTabRow platform="chzzk" channelId="me" onAddTab={onAddTab} /></GlobalSettingContext.Provider>;
}

const tabs: CollectTab[] = [{ id: 'default', name: '' }, { id: 'don', name: '후원' }, { id: 'ch', name: '채널 전용' }];
const filter = (id: string, tabId: string | undefined, over: Partial<CompositeFilterElement> = {}): CompositeFilterElement => ({
    id, tabId, platform: 'chzzk', filterType: 'include', filterNote: '',
    filters: [{ id: `${id}a`, category: 'kind', type: 'include', value: 'donation' }], ...over,
});
const filters = [filter('a', undefined), filter('b', 'don'), filter('c', 'ch', { filterChannelId: 'other' })];

describe('PopupTabRow (팝업 탭 고르기)', () => {
    beforeEach(() => { fakeBrowser.reset(); onAddTab.mockClear(); });
    afterEach(cleanup);

    it('탭이 하나뿐이면 탭 추가로 보낸다', async () => {
        await fakeBrowser.storage.local.set({ filter: [filter('a', undefined)] });
        render(<Popup />);
        fireEvent.click(await screen.findByRole('button', { name: /collectTabAdd/ }));
        expect(onAddTab).toHaveBeenCalledOnce();
        expect(screen.queryByRole('switch')).toBeNull();
    });

    it('저장소를 읽기 전에는 탭 추가를 그리지 않는다', async () => {
        await fakeBrowser.storage.local.set({ collectTabs: tabs, filter: filters });
        render(<Popup />);
        expect(screen.queryByRole('button')).toBeNull();
        await screen.findByRole('button', { name: /collectTab.*기본/ });
        expect(screen.queryByRole('button', { name: /collectTabAdd/ })).toBeNull();
    });

    it('탭은 여럿인데 이 채널에서 고를 탭이 둘 미만이면 탭 추가로 보낸다', async () => {
        await fakeBrowser.storage.local.set({ collectTabs: [tabs[0], tabs[2]], filter: [filter('a', undefined), filter('c', 'ch', { filterChannelId: 'other' })] });
        render(<Popup />);
        fireEvent.click(await screen.findByRole('button', { name: /collectTabAdd/ }));
        expect(onAddTab).toHaveBeenCalledOnce();
        expect(screen.queryByRole('switch')).toBeNull();
    });

    it('탭이 여럿이면 펼친 목록 끝에 탭 추가가 있다', async () => {
        await fakeBrowser.storage.local.set({ collectTabs: tabs, filter: filters });
        render(<Popup />);
        const row = await screen.findByRole('button', { name: /collectTab.*기본/ });
        expect(screen.queryByRole('button', { name: 'collectTabAdd' })).toBeNull();
        fireEvent.click(row);
        const add = screen.getByRole('button', { name: /collectTabAdd/ });
        // 스크롤되는 목록 안에 있으면 탭이 많을 때 가려진다
        expect(screen.getByRole('listbox').contains(add)).toBe(false);
        fireEvent.click(add);
        expect(onAddTab).toHaveBeenCalledOnce();
    });

    it('방금 만든 빈 탭도 고를 수 있다', async () => {
        await fakeBrowser.storage.local.set({ collectTabs: tabs.slice(0, 2), filter: [filter('a', undefined)] });
        render(<Popup />);
        fireEvent.click(await screen.findByRole('button', { name: /collectTab.*기본/ }));
        expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['기본', '후원']);
    });

    it('이 채널에서 고를 수 있는 탭만 보이고, 고르면 저장한다', async () => {
        await fakeBrowser.storage.local.set({ collectTabs: tabs, filter: filters });
        render(<Popup />);
        fireEvent.click(await screen.findByRole('button', { name: /collectTab.*기본/ }));
        expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['기본', '후원']);
        fireEvent.click(screen.getByRole('option', { name: '후원' }));
        await waitFor(async () => expect((await fakeBrowser.storage.local.get('collectTabActive')).collectTabActive).toBe('don'));
        expect(screen.queryByRole('option')).toBeNull();
        expect(screen.getByRole('button', { name: /후원/ })).toBeTruthy();
    });

    it('스위치로 수집 창에서 탭 고르기를 켜고 끈다. 다른 설정은 건드리지 않고 목록도 열지 않는다', async () => {
        await fakeBrowser.storage.local.set({ collectTabs: tabs, filter: filters, maximumNumberChats: 300 });
        render(<Popup />);
        const sw = await screen.findByRole('switch', { name: 'collectTabPicker' });
        expect(sw.getAttribute('aria-checked')).toBe('false');
        const before = await fakeBrowser.storage.local.get(null);
        fireEvent.click(sw);
        await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('true'));
        expect(await fakeBrowser.storage.local.get(null)).toEqual({ ...before, collectTabPicker: 'on' });
        expect(screen.queryByRole('option')).toBeNull();
        fireEvent.click(sw);
        await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('false'));
        expect((await fakeBrowser.storage.local.get('collectTabPicker')).collectTabPicker).toBe('off');
    });
});

describe('CollectTabPicker (수집 창 탭 고르기)', () => {
    afterEach(() => { cleanup(); document.body.innerHTML = ''; });

    it('팝오버 모드면 창 머리 줄에 놓고, 고르면 넘긴다', () => {
        const head = document.createElement('div');
        head.className = 'tbcv2-float-head';
        document.body.append(head);
        const onPick = vi.fn();
        render(<CollectTabPicker type="chzzk" tabs={tabs.slice(0, 2)} value={tabs[0]} onPick={onPick} />);
        const button = head.querySelector('button')!;
        expect(button.textContent).toContain('기본');
        fireEvent.click(button);
        fireEvent.click(screen.getByRole('option', { name: '후원' }));
        expect(onPick).toHaveBeenCalledWith('don');
        expect(screen.queryByRole('option')).toBeNull();
    });

    it('합치기 모드면 손잡이 막대에 놓고, 바깥을 누르면 목록을 닫는다', () => {
        const handle = document.createElement('div');
        handle.id = 'handle-container';
        document.body.append(handle);
        render(<CollectTabPicker type="chzzk" tabs={tabs.slice(0, 2)} value={tabs[1]} onPick={vi.fn()} />);
        fireEvent.click(handle.querySelector('button')!);
        expect(screen.getAllByRole('option')).toHaveLength(2);
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole('option')).toBeNull();
    });

    it('놓을 자리가 없으면 그리지 않는다', () => {
        render(<CollectTabPicker type="chzzk" tabs={tabs} value={tabs[0]} onPick={vi.fn()} />);
        expect(screen.queryByRole('button')).toBeNull();
    });
});

describe('TabPickerList', () => {
    afterEach(cleanup);
    const text = { defaultName: '기본', search: '검색', noMatch: '없음' };
    const many: CollectTab[] = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, name: `탭${i}` }));

    it('add를 넘기지 않으면(설정, 수집 창) 추가 줄이 없다', () => {
        render(<TabPickerList tabs={tabs} value="default" text={text} onPick={vi.fn()} />);
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('탭이 적으면 검색칸이 없다', () => {
        render(<TabPickerList tabs={tabs} value="default" text={text} onPick={vi.fn()} />);
        expect(screen.queryByPlaceholderText('검색')).toBeNull();
    });

    it('탭이 많으면 검색칸: 걸러 보이고 Enter는 첫 결과, Escape는 닫기, 없으면 안내', () => {
        const onPick = vi.fn();
        const onClose = vi.fn();
        render(<TabPickerList tabs={many} value="t0" text={text} onPick={onPick} onClose={onClose} />);
        const search = screen.getByPlaceholderText('검색');
        fireEvent.change(search, { target: { value: '탭7' } });
        expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['탭7']);
        fireEvent.keyDown(search, { key: 'Enter' });
        expect(onPick).toHaveBeenCalledWith('t7');
        fireEvent.keyDown(search, { key: 'Escape' });
        expect(onClose).toHaveBeenCalled();
        fireEvent.change(search, { target: { value: 'zz' } });
        expect(screen.getByText('없음')).toBeTruthy();
    });
});
