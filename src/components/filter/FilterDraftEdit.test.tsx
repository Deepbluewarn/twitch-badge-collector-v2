// @vitest-environment happy-dom
/** 필터 추가 창의 초안 편집: 줄을 새 객체로만 바꾸고(src/filter/draft.ts), 거절된 추가가 고른 값을 바꾸지 않는다 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import type { CompositeFilterElement } from '@/interfaces/filter';

vi.stubGlobal('browser', { ...fakeBrowser, permissions: { contains: async () => false, request: async () => false } });
const { renderAddDialog } = await import('./add-dialog-harness');

const typeGroup = () => screen.getByRole('group', { name: i18n.t('common.condition') });
const byText = (text: string) => screen.getAllByRole('combobox').find(c => c.textContent === text)!;
async function pickOption(trigger: HTMLElement, name: string) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}
const edited = (): CompositeFilterElement => ({
    id: 'f1', platform: 'chzzk', filterType: 'include', filterNote: '',
    filters: [
        { id: 'a1', category: 'keyword', type: 'include', value: '질문' },
        { id: 'a2', category: 'keyword', type: 'include', value: '답변' },
    ],
});

describe('초안 편집', () => {
    afterEach(cleanup);

    it('기본 모드: 같은 필터라 추가가 거절되어도 고른 제외가 수집으로 바뀌지 않는다', async () => {
        const existing: CompositeFilterElement = { id: 'old', platform: 'chzzk', filterType: 'exclude', filterNote: '',
            filters: [{ id: 'o1', category: 'keyword', type: 'include', value: '광고' }] };
        const { added, addAlert } = renderAddDialog({ advancedFilter: 'off' }, undefined, undefined, undefined, [existing]);
        await pickOption(byText(i18n.t('common.nickname')), i18n.t('common.keyword'));
        fireEvent.change(screen.getByPlaceholderText(i18n.t('filter.keyword_placeholder')), { target: { value: '광고' } });
        fireEvent.click(within(typeGroup()).getAllByRole('button')[1]);
        fireEvent.click(screen.getByRole('button', { name: i18n.t('common.add_filter') }));
        const dlg = await screen.findByRole('dialog', { name: i18n.t('filter_sentence.confirm_one') });
        fireEvent.click(within(dlg).getByRole('button', { name: i18n.t('filter_sentence.add') }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: i18n.t('filter_sentence.confirm_one') })).toBeNull());
        expect(added).toHaveLength(0);
        expect(addAlert).not.toHaveBeenCalledWith(expect.objectContaining({ serverity: 'success' }));
        expect(within(typeGroup()).getAllByRole('button')[1].getAttribute('aria-pressed')).toBe('true');
        expect((screen.getByPlaceholderText(i18n.t('filter.keyword_placeholder')) as HTMLInputElement).value).toBe('광고');
        // 글자만 고쳐 다시 추가하면 고른 제외 그대로 들어간다
        fireEvent.change(screen.getByPlaceholderText(i18n.t('filter.keyword_placeholder')), { target: { value: '홍보' } });
        fireEvent.click(screen.getByRole('button', { name: i18n.t('common.add_filter') }));
        fireEvent.click(within(await screen.findByRole('dialog', { name: i18n.t('filter_sentence.confirm_one') })).getByRole('button', { name: i18n.t('filter_sentence.add') }));
        await waitFor(() => expect(added).toHaveLength(1));
        expect(added[0].filterType).toBe('exclude');
        expect(added[0].filters.map(a => [a.type, a.value])).toEqual([['include', '홍보']]);
    });

    it('수정 창: 고친 글자는 다른 줄을 지워도 남고, 저장 전까지 원래 필터는 그대로', async () => {
        const row = edited();
        const { saved } = renderAddDialog({}, undefined, { row });
        fireEvent.change(await screen.findByDisplayValue('질문'), { target: { value: '질문있음' } });
        expect(row.filters[0].value).toBe('질문');
        fireEvent.click(screen.getAllByRole('button', { name: i18n.t('common.remove') })[1]);
        fireEvent.click(screen.getByRole('button', { name: i18n.t('common.save') }));
        await waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0].filters.map(a => a.value)).toEqual(['질문있음']);
        expect(row.filters.map(a => a.value)).toEqual(['질문', '답변']);
    });
});
