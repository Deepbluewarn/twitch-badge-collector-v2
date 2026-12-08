// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import type { CompositeFilterElement } from '@/interfaces/filter';
import type { PlatformAdapter } from '@/platform';

vi.stubGlobal('browser', fakeBrowser);
const { FilterList } = await import('./FilterList');

const adapter = { getBadgeImageUrl: (v: string) => `https://img/${v}` } as unknown as PlatformAdapter;

function rows(n: number): CompositeFilterElement[] {
    return Array.from({ length: n }, (_, i) => ({
        id: `f${i}`, platform: 'chzzk', filterType: 'include', filterNote: '',
        filters: [{ id: `a${i}`, category: 'keyword', type: 'include', value: `키워드${i}` }],
    }));
}

function actions() {
    return {
        editAtom: vi.fn(), addAtom: vi.fn(), removeAtom: vi.fn(), editChannel: vi.fn(), removeChannel: vi.fn(),
        editNote: vi.fn(), removeNote: vi.fn(), rotateType: vi.fn(), setColor: vi.fn(), removeColor: vi.fn(), deleteMany: vi.fn(),
    };
}

const rowCheckboxes = () => screen.getAllByRole('checkbox', { name: /^선택$|^Select$/ });

describe('FilterList', () => {
    beforeEach(() => fakeBrowser.reset());
    afterEach(cleanup);

    it('기본은 한 페이지에 10개, 넘으면 페이지 이동이 생긴다', async () => {
        render(<FilterList rows={rows(25)} adapter={adapter} actions={actions()} />);
        expect(rowCheckboxes()).toHaveLength(10);
        expect(screen.getByText('1–10 / 25')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: '3' }));
        expect(rowCheckboxes()).toHaveLength(5);
    });

    it('10개 이하면 페이지당·페이지 이동을 숨긴다', () => {
        render(<FilterList rows={rows(7)} adapter={adapter} actions={actions()} />);
        expect(screen.queryByText(i18n.t('filter_list.per_page'))).toBeNull();
    });

    it('페이지당 개수를 바꾸면 기억한다', async () => {
        render(<FilterList rows={rows(25)} adapter={adapter} actions={actions()} />);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: '20' })); });
        expect(rowCheckboxes()).toHaveLength(20);
        expect((await fakeBrowser.storage.local.get('filterListPageSize')).filterListPageSize).toBe(20);
    });

    it('전체 선택은 이 페이지를 고르고, 페이지가 더 있으면 모두 선택을 제안한다', () => {
        const a = actions();
        render(<FilterList rows={rows(25)} adapter={adapter} actions={a} />);
        fireEvent.click(screen.getByRole('checkbox', { name: /전체 선택|Select all/ }));
        // 문구는 실행 환경 언어를 따르므로 i18n에서 같은 문장을 만들어 비교한다.
        expect(screen.getByText(i18n.t('filter_list.selected', { count: 10 }))).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: i18n.t('filter_list.select_every', { count: 25 }) }));
        expect(screen.getByText(i18n.t('filter_list.selected', { count: 25 }))).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: i18n.t('common.delete_selected') }));
        expect(a.deleteMany).toHaveBeenCalledWith(new Set(rows(25).map(r => r.id)));
    });

    it('상태 태그를 누르면 회전, 칩을 누르면 편집', () => {
        const a = actions();
        const data = rows(1);
        render(<FilterList rows={data} adapter={adapter} actions={a} />);
        fireEvent.click(screen.getByRole('button', { name: /^수집$|^Collect$/ }));
        expect(a.rotateType).toHaveBeenCalledWith(data[0]);
        fireEvent.click(screen.getByText('“키워드0”'));
        expect(a.editAtom).toHaveBeenCalledWith(data[0], 'a0');
    });

    it('수집 필터만 색 칸이 있고, 팔레트에서 고르면 저장한다', () => {
        const a = actions();
        const data = [...rows(1), { ...rows(2)[1], filterType: 'exclude' as const }];
        render(<FilterList rows={data} adapter={adapter} actions={a} />);
        const swatches = screen.getAllByRole('button', { name: /수집 표시 색|Marker color/ });
        expect(swatches).toHaveLength(1);
        fireEvent.click(swatches[0]);
        const palette = screen.getByRole('dialog');
        fireEvent.click(within(palette).getByRole('button', { name: '#4C8DFF' }));
        expect(a.setColor).toHaveBeenCalledWith(data[0], '#4C8DFF');
    });

    it('채팅 종류 조건은 아이콘과 종류 이름 칩으로 보인다', () => {
        const data: CompositeFilterElement[] = [{ ...rows(1)[0], filters: [{ id: 'k', category: 'kind', type: 'include', value: 'donation' }] }];
        render(<FilterList rows={data} adapter={adapter} actions={actions()} />);
        const chip = screen.getByText(i18n.t('filter.kind_chip.donation'));
        expect(chip.closest('button')?.textContent).toContain('paid');
    });

    describe('탭 이동', () => {
        const targets = [{ id: 't2', name: '후원' }, { id: 't3', name: '구독' }];
        const moveBox = () => screen.queryByRole('combobox', { name: i18n.t('filter_list.move_tab') });

        it('고른 필터가 있고 옮길 탭이 있을 때만 보인다', () => {
            const a = { ...actions(), moveMany: vi.fn() };
            const { rerender } = render(<FilterList rows={rows(2)} adapter={adapter} actions={a} moveTargets={targets} />);
            expect(moveBox()).toBeNull();
            fireEvent.click(rowCheckboxes()[0]);
            expect(moveBox()).not.toBeNull();
            rerender(<FilterList rows={rows(2)} adapter={adapter} actions={a} moveTargets={[]} />);
            expect(moveBox()).toBeNull();
        });

        it('탭을 고르면 고른 필터 id와 탭 id로 옮긴다', async () => {
            const a = { ...actions(), moveMany: vi.fn() };
            render(<FilterList rows={rows(3)} adapter={adapter} actions={a} moveTargets={targets} />);
            fireEvent.click(rowCheckboxes()[0]);
            fireEvent.click(rowCheckboxes()[2]);
            fireEvent.keyDown(moveBox()!, { key: 'Enter' });
            fireEvent.keyDown(await screen.findByRole('option', { name: '구독' }), { key: 'Enter' });
            expect(a.moveMany).toHaveBeenCalledWith(new Set(['f0', 'f2']), 't3');
        });
    });

    it('잘린 채널 이름과 메모는 올리면 전체가 툴팁으로 뜬다', () => {
        const data = rows(1).map(r => ({ ...r, filterNote: '단골 시청자 메모가 조금 긴 경우', filterChannelId: 'ch', filterChannelName: '아주 긴 채널 이름' }));
        render(<FilterList rows={data} adapter={adapter} actions={actions()} />);
        for (const text of ['단골 시청자 메모가 조금 긴 경우', '아주 긴 채널 이름']) {
            const value = screen.getByText(text);
            Object.defineProperty(value, 'scrollWidth', { configurable: true, value: 300 });
            Object.defineProperty(value, 'clientWidth', { configurable: true, value: 100 });
            const anchor = value.closest('button')!.parentElement!;
            fireEvent.mouseEnter(anchor);
            expect(screen.getByRole('tooltip').textContent).toBe(text);
            fireEvent.mouseLeave(anchor);
        }
    });
});
