// @vitest-environment happy-dom
/** 필터 수정 창(#53 수정 화면): 목록에서 조건, 채널, 메모를 누르면 필터 추가 창이 그 필터로 채워 열린다 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import type { CompositeFilterElement } from '@/interfaces/filter';

vi.stubGlobal('browser', { ...fakeBrowser, permissions: { contains: async () => false, request: async () => false } });
const { renderAddDialog } = await import('./add-dialog-harness');

const row = (over: Partial<CompositeFilterElement> = {}): CompositeFilterElement => ({
    id: 'f1', platform: 'chzzk', filterType: 'include', filterNote: '질문 모아보기', markerColor: '#4C8DFF', tabId: 'don',
    filterChannelId: 'c1', filterChannelName: '나나양',
    filters: [
        { id: 'a1', category: 'keyword', type: 'include', value: '질문' },
        { id: 'a2', category: 'kind', type: 'exclude', value: 'donation' },
    ],
    ...over,
});
const save = () => fireEvent.click(screen.getByRole('button', { name: i18n.t('common.save') }));
const typeGroup = () => screen.getByRole('group', { name: i18n.t('common.condition') });

describe('필터 수정 창', () => {
    afterEach(cleanup);

    it('필터 내용으로 채워 열고, AI로 만들기, 고급 모드 스위치, 초기화는 없다', async () => {
        renderAddDialog({ advancedFilter: 'off' }, undefined, { row: row() });
        expect(screen.getByRole('dialog', { name: i18n.t('filter_dialog.edit_title') })).toBeTruthy();
        expect(await screen.findByDisplayValue('질문')).toBeTruthy();
        expect(screen.getByDisplayValue('질문 모아보기')).toBeTruthy();
        expect(screen.getByText('나나양')).toBeTruthy();
        expect(screen.queryByPlaceholderText(i18n.t('jev_filter.placeholder'))).toBeNull();
        expect(screen.queryByRole('switch')).toBeNull();
        expect(screen.queryByRole('button', { name: i18n.t('common.reset') })).toBeNull();
    });

    it('누른 조건의 내용 칸에 초점', async () => {
        renderAddDialog({}, undefined, { row: row(), focus: 'a1' });
        await waitFor(() => expect((document.activeElement as HTMLInputElement)?.value).toBe('질문'));
    });

    it('고쳐 저장하면 같은 id로, 탭, 색, 채널은 그대로 두고 창을 닫는다', async () => {
        const { saved, onClose } = renderAddDialog({}, undefined, { row: row() });
        fireEvent.change(await screen.findByDisplayValue('질문'), { target: { value: '질문있음' } });
        save();
        await waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0]).toMatchObject({ id: 'f1', tabId: 'don', markerColor: '#4C8DFF', filterChannelId: 'c1', filterNote: '질문 모아보기' });
        expect(saved[0].filters.map(a => [a.id, a.value, a.type])).toEqual([['a1', '질문있음', 'include'], ['a2', 'donation', 'exclude']]);
        expect(onClose).toHaveBeenCalled();
    });

    it('조건을 더하고 빼면 같은 필터의 조건이 바뀐다', async () => {
        const { saved } = renderAddDialog({}, undefined, { row: row() });
        await screen.findByDisplayValue('질문');
        fireEvent.click(screen.getAllByRole('button', { name: i18n.t('common.remove') })[1]);
        fireEvent.click(screen.getByRole('button', { name: i18n.t('common.add_filter_element') }));
        // 새 줄은 닉네임 조건으로 시작한다(닉네임 입력은 자동 완성 칸이라 combobox)
        const nick = await waitFor(() => screen.getAllByRole('combobox').find(x => x.tagName === 'INPUT')!);
        fireEvent.change(nick, { target: { value: '홍길동' } });
        save();
        await waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0].filters.map(a => [a.category, a.value])).toEqual([['keyword', '질문'], ['name', '홍길동']]);
    });

    it('수정 창만 수집, 제외, 꺼짐 세 칸. 꺼진 필터는 꺼짐으로 열리고 켤 수 있다', async () => {
        const { saved } = renderAddDialog({}, undefined, { row: row({ filterType: 'sleep' }) });
        await screen.findByDisplayValue('질문');
        const buttons = within(typeGroup()).getAllByRole('button');
        expect(buttons.map(b => b.textContent?.replace(/^(check|block|pause)/, ''))).toEqual(
            [i18n.t('filter.action.include'), i18n.t('filter.action.exclude'), i18n.t('filter.category.sleep')]);
        expect(buttons[2].getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(buttons[0]);
        save();
        await waitFor(() => expect(saved[0]?.filterType).toBe('include'));
    });

    it('추가 창은 두 칸 그대로', () => {
        renderAddDialog({ advancedFilter: 'on' });
        expect(within(typeGroup()).getAllByRole('button')).toHaveLength(2);
    });

    it('고쳐서 다른 필터와 같아지면 저장하지 않고 창을 둔다', async () => {
        const other = row({ id: 'f2', filters: [{ id: 'b1', category: 'keyword', type: 'include', value: '공지' }] });
        const { saved, onClose } = renderAddDialog({}, undefined, {
            row: row({ filters: [{ id: 'a1', category: 'keyword', type: 'include', value: '질문' }] }), existing: [other],
        });
        fireEvent.change(await screen.findByDisplayValue('질문'), { target: { value: '공지' } });
        save();
        expect(saved).toHaveLength(0);
        expect(onClose).not.toHaveBeenCalled();
    });
});
