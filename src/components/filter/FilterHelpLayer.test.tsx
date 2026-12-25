// @vitest-environment happy-dom
/** 필터 추가 창의 기능 설명: 스스로 뜨지 않고, i 버튼을 눌러야 번호가 나오며, 번호를 누르면 설명이 하나씩 나온다 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';

vi.stubGlobal('browser', { ...fakeBrowser, permissions: { contains: async () => false, request: async () => false } });
const { renderAddDialog } = await import('./add-dialog-harness');

const layer = () => screen.queryByRole('group', { name: i18n.t('filter_help.button') });
const openHelp = () => fireEvent.click(screen.getByRole('button', { name: i18n.t('filter_help.button') }));
const marks = () => within(layer()!).getAllByRole('button');

describe('필터 추가 창의 기능 설명', () => {
    afterEach(() => { cleanup(); fakeBrowser.reset(); });

    it('누르기 전에는 번호가 없다', () => {
        renderAddDialog();
        expect(layer()).toBeNull();
    });

    it.each(['off', 'on'] as const)('고급 설정 %s: 번호를 누르면 그 설명 하나만 나온다', advancedFilter => {
        renderAddDialog({ advancedFilter });
        openHelp();
        expect(marks().map(m => m.textContent)).toEqual(['1', '2', '3', '4', '5']);
        expect(within(layer()!).queryByRole('status')).toBeNull();
        ['type', 'value', 'channel', 'badge', 'advanced'].forEach((id, i) => {
            fireEvent.click(marks()[i]);
            expect(within(layer()!).getAllByRole('status')).toHaveLength(1);
            expect(within(layer()!).getByRole('status').textContent).toContain(i18n.t(`filter_help.${id}`));
            expect(marks().filter(m => m.getAttribute('aria-pressed') === 'true')).toEqual([marks()[i]]);
        });
        fireEvent.click(marks()[4]);
        expect(within(layer()!).queryByRole('status')).toBeNull();
    });

    it('Esc는 설명만 닫고 창과 입력은 그대로 둔다. 초점은 i 버튼으로 돌아온다', () => {
        const { onClose } = renderAddDialog();
        const button = screen.getByRole('button', { name: i18n.t('filter_help.button') });
        button.focus();
        openHelp();
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
        expect(layer()).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(button);
        fireEvent.keyDown(document.body, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledOnce();
    });

    it('어두운 곳을 누르면 닫히고, 설명 카드를 누르면 닫히지 않는다', () => {
        renderAddDialog();
        openHelp();
        fireEvent.click(marks()[0]);
        fireEvent.click(within(layer()!).getByRole('status'));
        expect(layer()).not.toBeNull();
        fireEvent.click(layer()!);
        expect(layer()).toBeNull();
    });

    it('수정 창에는 버튼이 없다', () => {
        renderAddDialog({}, undefined, { row: { id: 'a', filterType: 'include', filterNote: '', filters: [{ id: 'b', category: 'keyword', type: 'include', value: '공지' }], platform: 'chzzk' } as any });
        expect(screen.queryByRole('button', { name: i18n.t('filter_help.button') })).toBeNull();
    });
});
