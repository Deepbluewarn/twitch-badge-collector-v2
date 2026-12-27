// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import type { CompositeFilterElement } from '@/interfaces/filter';

// 치지직 채널 검색 권한은 없는 것으로
vi.stubGlobal('browser', { ...fakeBrowser, permissions: { contains: async () => false, request: async () => false } });

async function pickOption(trigger: HTMLElement, name: RegExp | string) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}

const { renderAddDialog } = await import('./add-dialog-harness');
const { kindLabel, kindChipLabel } = await import('@/filter/kind-label');
const { getAdapter } = await import('@/platform');
const kindValues = (p: 'chzzk' | 'twitch') => [...getAdapter(p).chatKinds];
const byText = (text: string) => screen.getAllByRole('combobox').find(c => c.textContent === text)!;

const row = (value: string, category: 'kind' | 'keyword' = 'kind'): CompositeFilterElement => ({
    id: 'r', platform: 'chzzk', filterType: 'include', filterNote: '', filters: [{ id: 'a', category, type: 'include', value }],
});

describe('수정 창의 채팅 종류', () => {
    afterEach(cleanup);
    const save = () => fireEvent.click(screen.getByRole('button', { name: i18n.t('common.save') }));

    it('채팅 종류에서 키워드로 바꾸면 종류 값을 남기지 않는다', async () => {
        const { saved } = renderAddDialog({}, undefined, { row: row('donation') });
        await pickOption(byText(i18n.t('filter.type.kind')), i18n.t('common.keyword'));
        expect(screen.queryByDisplayValue('donation')).toBeNull();
        fireEvent.change(screen.getAllByRole('textbox').find(x => (x as HTMLInputElement).value === '')!, { target: { value: '공지' } });
        save();
        await waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0].filters[0]).toMatchObject({ category: 'keyword', value: '공지' });
    });

    it('키워드에서 채팅 종류로 바꾸면 첫 종류', async () => {
        const { saved } = renderAddDialog({}, undefined, { row: row('광고', 'keyword') });
        await pickOption(byText(i18n.t('common.keyword')), i18n.t('filter.type.kind'));
        save();
        await waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0].filters[0]).toMatchObject({ category: 'kind', value: 'donation' });
    });
});

describe('"N 이상" 칸', () => {
    afterEach(cleanup);
    const min = (kind: string) => screen.queryByRole('textbox', { name: i18n.t(`filter.min_unit.${kind}`) }) as HTMLInputElement | null;
    const save = () => fireEvent.click(screen.getByRole('button', { name: i18n.t('common.save') }));

    it('구독자 개월을 적으면 저장되고, 숫자가 아닌 글자는 버린다', async () => {
        const { saved } = renderAddDialog({}, undefined, { row: row('subscriber') });
        fireEvent.change(min('subscriber')!, { target: { value: '012개월' } });
        expect(min('subscriber')!.value).toBe('12');
        save();
        await waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0].filters[0]).toMatchObject({ category: 'kind', value: 'subscriber', min: '12' });
    });
    it.each([['donation', '0'], ['subscriber', '1']])('%s: 적지 않으면 기본값 %s이 보이고, 저장하지 않는다', async (kind, def) => {
        const { saved } = renderAddDialog({}, undefined, { row: row(kind) });
        const input = min(kind)!;
        expect(input.value).toBe(def);
        // 적는 동안에는 비어 있어 기본값 뒤에 이어 적히지 않는다
        fireEvent.focus(input);
        expect([input.value, input.placeholder]).toEqual(['', def]);
        fireEvent.change(input, { target: { value: '12' } });
        fireEvent.change(input, { target: { value: '' } });
        expect(input.value).toBe('');
        fireEvent.blur(input);
        expect(input.value).toBe(def);
        save();
        await waitFor(() => expect(saved).toHaveLength(1));
        expect('min' in saved[0].filters[0]).toBe(false);
    });
    it('종류를 바꾸면 수를 지운다. 수가 없는 종류에는 칸이 없다', async () => {
        const init = row('donation'); init.filters[0].min = '10000';
        const { saved } = renderAddDialog({}, undefined, { row: init });
        expect(min('donation')!.value).toBe('10000');
        await pickOption(byText(i18n.t('filter.kind.donation')), i18n.t('filter.kind.emote_only'));
        expect(min('donation')).toBeNull();
        save();
        await waitFor(() => expect(saved).toHaveLength(1));
        expect(saved[0].filters[0].value).toBe('emote_only');
        expect('min' in saved[0].filters[0]).toBe(false);
    });
});

describe('플랫폼별 채팅 종류(PlatformAdapter.chatKinds), 이름', () => {
    it('플랫폼마다 종류가 다르다', () => {
        expect(kindValues('chzzk')).toEqual(['donation', 'subscriber', 'subscription', 'emote_only']);
        expect(kindValues('twitch')).toEqual(['bits', 'subscriber', 'subscription', 'emote_only']);
    });
    it('모르는 값은 그대로 보인다', () => {
        expect(kindLabel(i18n.t, 'zzz')).toBe('zzz');
        expect(kindChipLabel(i18n.t, 'zzz')).toBe('zzz');
        expect(kindChipLabel(i18n.t, 'donation')).toBe(i18n.t('filter.kind_chip.donation'));
    });
});

describe('추가 창의 채팅 종류', () => {
    afterEach(cleanup);

    async function chooseKind(advancedFilter: 'on' | 'off', platform: 'chzzk' | 'twitch') {
        const view = renderAddDialog({ advancedFilter, platform });
        if (advancedFilter === 'on') fireEvent.click(screen.getByRole('button', { name: i18n.t('common.add_filter_element') }));
        await pickOption(byText(i18n.t('common.nickname')), i18n.t('filter.type.kind'));
        return view;
    }

    it.each(['off', 'on'] as const)('고급 모드 %s: 고르면 첫 종류, 바꾼 종류로 추가한다. 직접 입력도 추가 전에 문장으로 확인', async mode => {
        const { added } = await chooseKind(mode, 'twitch');
        await pickOption(byText(i18n.t('filter.kind.bits')), i18n.t('filter.kind.subscription'));
        fireEvent.click(screen.getByRole('button', { name: i18n.t('common.add_filter') }));
        const dlg = await screen.findByRole('dialog', { name: i18n.t('filter_sentence.confirm_one') });
        expect(within(dlg).getByText(i18n.t('filter.kind.subscription'))).toBeTruthy();
        expect(added).toHaveLength(0);
        fireEvent.click(within(dlg).getByRole('button', { name: i18n.t('filter_sentence.add') }));
        await waitFor(() => expect(added.flatMap(f => f.filters.map(a => [a.category, a.value]))).toEqual([['kind', 'subscription']]));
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
