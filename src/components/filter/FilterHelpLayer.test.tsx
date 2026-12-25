// @vitest-environment happy-dom
/** 필터 추가 창의 기능 설명: 스스로 뜨지 않고, 버튼을 누르면 이전, 다음으로 한 자리씩 안내한다 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';

vi.stubGlobal('browser', { ...fakeBrowser, permissions: { contains: async () => false, request: async () => false } });
const { renderAddDialog } = await import('./add-dialog-harness');

const layer = () => screen.queryByRole('group', { name: i18n.t('filter_help.button') });
const openHelp = () => fireEvent.click(screen.getByRole('button', { name: i18n.t('filter_help.button') }));
const button = (key: string) => within(layer()!).getByRole<HTMLButtonElement>('button', { name: i18n.t(key) });
const text = () => within(layer()!).getByRole('status').textContent;
const ORDER = ['type', 'value', 'channel', 'badge', 'advanced'];

describe('필터 추가 창의 기능 설명', () => {
    afterEach(() => { cleanup(); fakeBrowser.reset(); });

    it('누르기 전에는 나오지 않는다', () => {
        renderAddDialog();
        expect(layer()).toBeNull();
    });

    it.each(['off', 'on'] as const)('고급 설정 %s: 첫 설명부터 다음으로 끝까지 가고, 완료를 누르면 닫힌다', advancedFilter => {
        const { onClose } = renderAddDialog({ advancedFilter });
        openHelp();
        ORDER.forEach((id, i) => {
            expect(text()).toBe(i18n.t(`filter_help.${id}`));
            expect(layer()!.textContent).toContain(`${i + 1} / 5`);
            fireEvent.click(button(i < 4 ? 'filter_help.next' : 'filter_help.done'));
        });
        expect(layer()).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
    });

    it('이전으로 돌아가고, 첫 설명에서는 이전이 꺼진다', () => {
        renderAddDialog();
        openHelp();
        expect(document.activeElement).toBe(button('filter_help.next'));
        expect(button('filter_help.prev').disabled).toBe(true);
        fireEvent.click(button('filter_help.next'));
        fireEvent.click(button('filter_help.prev'));
        expect(text()).toBe(i18n.t('filter_help.type'));
        expect(document.activeElement).toBe(button('filter_help.next'));
    });

    it('좌우 화살표로도 넘어가고, 마지막에서 오른쪽을 눌러도 닫히지 않는다', () => {
        renderAddDialog();
        openHelp();
        const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
        key('ArrowLeft');
        expect(text()).toBe(i18n.t('filter_help.type'));
        for (let i = 0; i < 6; i++) key('ArrowRight');
        expect(text()).toBe(i18n.t('filter_help.advanced'));
        key('ArrowLeft');
        expect(text()).toBe(i18n.t('filter_help.badge'));
    });

    it('Esc는 설명만 닫고 창과 입력은 그대로 둔다. 초점은 기능 설명 버튼으로 돌아온다', () => {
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
