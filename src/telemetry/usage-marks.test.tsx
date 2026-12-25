// @vitest-environment happy-dom
/** v2.33.0에 더한 "그날 한 일" 표시가 그 동작에서 남는지(탭 바꾸기, AI로 만들기, AI 프롬프트 복사, JSON 붙여넣기) */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, renderHook, act } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '@/translate/i18n';

vi.stubGlobal('browser', fakeBrowser);
const markUsage = vi.fn();
vi.mock('@/telemetry/usage-mark', async orig => ({ ...await orig<typeof import('./usage-mark')>(), markUsage: (f: string) => markUsage(f) }));
vi.mock('@/context/Alert', () => ({ useAlertContext: () => ({ addAlert: vi.fn() }) }));
vi.mock('@/context/GlobalSetting', () => ({ useGlobalSettingContext: () => ({ globalSetting: { platform: 'chzzk' } }) }));
vi.mock('@/context/FilterGroup', () => ({ useFilterGroupContext: () => ({ run: vi.fn(), tabs: [], filterGroup: [] }) }));
vi.mock('@/utils/badgeCache', () => ({ fetchBadgesCached: async () => [] }));
vi.mock('@/components/filter/FilterIO', () => ({ ImportFilter: () => null, ExportFilter: () => null, useFilterImport: () => [() => {}, null] }));
vi.mock('@/filter/jev/plan', async orig => ({ ...await orig<typeof import('@/filter/jev/plan')>(), planRequest: async () => ({ drafts: [], hints: [] }) }));

const { default: useActiveTab } = await import('@/hooks/useActiveTab');
const { FilterEntryActions } = await import('@/components/filter/FilterEntryActions');
const { JevCard } = await import('@/components/filter/JevCard');

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('그날 한 일 표시', () => {
    beforeEach(() => { fakeBrowser.reset(); markUsage.mockReset(); });
    afterEach(cleanup);

    it('수집 창이나 팝업에서 탭을 바꾸면 tabSwitch', () => {
        const { result } = renderHook(() => useActiveTab());
        act(() => result.current.setActive('donation'));
        expect(markUsage).toHaveBeenCalledWith('tabSwitch');
    });

    it('AI 프롬프트를 복사하면 aiPromptCopy (⋯ 메뉴 안, 헤더에는 없다)', async () => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => {}) } });
        wrap(<FilterEntryActions tabs={[]} onAdd={vi.fn()} onPasted={vi.fn()} />);
        expect(screen.queryByRole('button', { name: new RegExp(i18n.t('ai_filter.copy_prompt')) })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: i18n.t('ai_filter.more') }));
        fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(i18n.t('ai_filter.copy_prompt')) }));
        await waitFor(() => expect(markUsage).toHaveBeenCalledWith('aiPromptCopy'));
    });

    it('JSON 붙여넣기로 읽으면 jsonPaste, 읽지 못하면 남기지 않는다', async () => {
        const onPasted = vi.fn();
        wrap(<FilterEntryActions tabs={[]} onAdd={vi.fn()} onPasted={onPasted} />);
        fireEvent.click(screen.getByRole('button', { name: i18n.t('ai_filter.more') }));
        fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(i18n.t('ai_filter.paste_json')) }));
        const box = await screen.findByPlaceholderText(i18n.t('ai_filter.paste_placeholder'));
        const load = () => fireEvent.click(screen.getByRole('button', { name: i18n.t('ai_filter.paste_load') }));
        fireEvent.change(box, { target: { value: '아무 글' } });
        load();
        await screen.findByText(i18n.t('ai_filter.paste_invalid'));
        expect(markUsage).not.toHaveBeenCalledWith('jsonPaste');
        fireEvent.change(box, { target: { value: '{"filters":[{"action":"include","conditions":[{"type":"keyword","value":"공지"}]}]}' } });
        load();
        await waitFor(() => expect(onPasted).toHaveBeenCalled());
        expect(markUsage).toHaveBeenCalledWith('jsonPaste');
    });

    it('AI로 만들기를 보내면 jevMake', async () => {
        await fakeBrowser.storage.local.set({ filterJev: { apiKey: '', quota: {}, noticeSeen: true } });
        wrap(<JevCard tabs={[]} onResult={vi.fn()} />);
        fireEvent.change(await screen.findByPlaceholderText(i18n.t('jev_filter.placeholder')), { target: { value: '매니저 채팅' } });
        fireEvent.click(screen.getAllByRole('button').find(b => b.textContent?.includes(i18n.t('jev_filter.make')))!);
        await waitFor(() => expect(markUsage).toHaveBeenCalledWith('jevMake'));
    });
});
