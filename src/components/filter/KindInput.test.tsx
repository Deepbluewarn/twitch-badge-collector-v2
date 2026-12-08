// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import type { CompositeFilterElement } from '@/interfaces/filter';
import { initialState } from '@/reducer/setting';
import { GlobalSettingContext } from '@/context/GlobalSetting';

// 치지직 채널 검색 권한은 없는 것으로
vi.stubGlobal('browser', { ...fakeBrowser, permissions: { contains: async () => false, request: async () => false } });
const { default: FilterDialog } = await import('./FilterDialog');

async function pickOption(trigger: HTMLElement, name: RegExp | string) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}

const row = (value: string, category: 'kind' | 'keyword' = 'kind'): CompositeFilterElement => ({
    id: 'r', platform: 'chzzk', filterType: 'include', filterNote: '', filters: [{ id: 'a', category, type: 'include', value }],
});

function renderEdit(data: CompositeFilterElement, onSave = vi.fn()) {
    render(
        <GlobalSettingContext.Provider value={{ globalSetting: { ...initialState, platform: 'chzzk' }, dispatchGlobalSetting: vi.fn() }}>
            <FilterDialog open onClose={vi.fn()} type="filter" mode="edit" selectedFilterList={data} filterId="a" onSave={onSave} />
        </GlobalSettingContext.Provider>,
    );
    return onSave;
}

describe('편집 창의 채팅 종류', () => {
    afterEach(cleanup);
    const category = () => screen.getAllByRole('combobox')[0];
    const save = () => fireEvent.click(screen.getByRole('button', { name: i18n.t('common.save') }));

    it('채팅 종류에서 키워드로 바꾸면 종류 값을 남기지 않는다', async () => {
        const onSave = renderEdit(row('donation'));
        await pickOption(category(), i18n.t('common.keyword'));
        save();
        expect(onSave.mock.calls[0][1].filters[0]).toMatchObject({ category: 'keyword', value: '' });
    });

    it('키워드에서 채팅 종류로 바꾸면 첫 종류', async () => {
        const onSave = renderEdit(row('광고', 'keyword'));
        await pickOption(category(), i18n.t('filter.type.kind'));
        save();
        expect(onSave.mock.calls[0][1].filters[0]).toMatchObject({ category: 'kind', value: 'donation' });
    });
});

const { renderAddDialog } = await import('./add-dialog-harness');
const { kindValues, kindLabel, kindChipLabel } = await import('./KindInput');

describe('kindValues, 이름', () => {
    it('플랫폼마다 종류가 다르다', () => {
        expect(kindValues('chzzk')).toEqual(['donation', 'subscription', 'emote_only']);
        expect(kindValues('twitch')).toEqual(['bits', 'subscription', 'emote_only']);
    });
    it('모르는 값은 그대로 보인다', () => {
        expect(kindLabel(i18n.t, 'zzz')).toBe('zzz');
        expect(kindChipLabel(i18n.t, 'zzz')).toBe('zzz');
        expect(kindChipLabel(i18n.t, 'donation')).toBe(i18n.t('filter.kind_chip.donation'));
    });
});

describe('추가 창의 채팅 종류', () => {
    afterEach(cleanup);
    const byText = (text: string) => screen.getAllByRole('combobox').find(c => c.textContent === text)!;

    async function chooseKind(advancedFilter: 'on' | 'off', platform: 'chzzk' | 'twitch') {
        const view = renderAddDialog({ advancedFilter, platform });
        if (advancedFilter === 'on') fireEvent.click(screen.getByRole('button', { name: i18n.t('common.add_filter_element') }));
        await pickOption(byText(i18n.t('common.nickname')), i18n.t('filter.type.kind'));
        return view;
    }

    it.each(['off', 'on'] as const)('고급 모드 %s: 고르면 첫 종류, 바꾼 종류로 추가한다', async mode => {
        const { added } = await chooseKind(mode, 'twitch');
        await pickOption(byText(i18n.t('filter.kind.bits')), i18n.t('filter.kind.subscription'));
        fireEvent.click(screen.getByRole('button', { name: i18n.t('common.add_filter') }));
        expect(added.flatMap(f => f.filters.map(a => [a.category, a.value]))).toEqual([['kind', 'subscription']]);
    });

    it('치지직은 후원부터, 비트는 없다', async () => {
        await chooseKind('off', 'chzzk');
        fireEvent.keyDown(byText(i18n.t('filter.kind.donation')), { key: 'Enter' });
        const options = (await screen.findAllByRole('option')).map(o => o.textContent!.replace(/check$/, ''));
        expect(options).toEqual(kindValues('chzzk').map(k => kindLabel(i18n.t, k)));
    });

    it.each(['off', 'on'] as const)('고급 모드 %s: 채팅 종류에서 키워드로 바꾸면 종류 값을 남기지 않는다', async mode => {
        await chooseKind(mode, 'chzzk');
        await pickOption(byText(i18n.t('filter.type.kind')), i18n.t('common.keyword'));
        expect(screen.getAllByRole('combobox').some(c => c.textContent === i18n.t('filter.kind.donation'))).toBe(false);
        expect(screen.queryByDisplayValue('donation')).toBeNull();
    });
});
