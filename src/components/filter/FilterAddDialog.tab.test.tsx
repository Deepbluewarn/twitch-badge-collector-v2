// @vitest-environment happy-dom
/** 필터 추가 창 제목 옆 탭 칩(#53): 탭이 둘 이상이면 새 필터가 들어갈 탭을 보이고, 수정 창에는 없다 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, cleanup, waitFor, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import { COLLECT_TABS_KEY } from '@/filter/tabs';

vi.stubGlobal('browser', { ...fakeBrowser, permissions: { contains: async () => false, request: async () => false } });
const { renderAddDialog } = await import('./add-dialog-harness');

describe('필터 추가 창의 탭 칩', () => {
    afterEach(() => { cleanup(); fakeBrowser.reset(); });

    it('탭이 둘 이상이면 제목 옆에 들어갈 탭이 보인다', async () => {
        await fakeBrowser.storage.local.set({ [COLLECT_TABS_KEY]: [{ id: 'default', name: '' }, { id: 'donation', name: '후원' }] });
        renderAddDialog({}, undefined, undefined, { value: 'donation', onChange: () => {} });
        const dialog = screen.getByRole('dialog');
        const chip = await waitFor(() => within(dialog).getByRole('button', { name: i18n.t('collect_tab.target') }));
        expect(chip.textContent).toContain('후원');
    });

    it('탭이 하나면 칩이 없다', async () => {
        renderAddDialog({}, undefined, undefined, { value: 'default', onChange: () => {} });
        await screen.findByRole('dialog');
        expect(screen.queryByRole('button', { name: i18n.t('collect_tab.target') })).toBeNull();
    });
});
