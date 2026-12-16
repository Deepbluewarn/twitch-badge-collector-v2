// @vitest-environment happy-dom
/** AI로 채우기(#53 영역 5): JSON 붙여넣기와 Jev 결과가 추가 창 폼에 들어가는 길 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import type { FilterDraft } from '@/filter/ai-json';
import type { Plan } from '@/filter/jev/plan';

vi.stubGlobal('browser', { ...fakeBrowser, permissions: { contains: async () => true, request: async () => true } });
// Jev 질문 순서는 plan.test.ts가 본다. 여기서는 그 결과가 화면에 어떻게 들어가는지만
const planRequest = vi.fn<() => Promise<Plan>>();
vi.mock('@/filter/jev/plan', async orig => ({ ...await orig<typeof import('@/filter/jev/plan')>(), planRequest: () => planRequest() }));
vi.mock('./FilterEntryActions', async orig => ({
    ...await orig<typeof import('./FilterEntryActions')>(),
    useAiContext: () => async () => ({ platform: 'chzzk', badges: [], kinds: [], tabs: [], defaultTabName: '' }),
}));
// 이용 기록은 보낸 것만 본다(모양과 순서는 events.test.ts)
const sendJevEvent = vi.fn();
vi.mock('@/filter/jev/events', async orig => ({ ...await orig<typeof import('@/filter/jev/events')>(), sendJevEvent: (ev: unknown) => sendJevEvent(ev) }));
const search = vi.fn(async (q: string) => [{ id: `id-${q}`, name: `${q}`, imageUrl: '', verified: undefined }]);
vi.mock('@/api/chzzk-channel', async orig => ({
    ...await orig<typeof import('@/api/chzzk-channel')>(),
    canReachChzzkApi: async () => true,
    searchChzzkChannels: (q: string) => search(q),
}));
const { renderAddDialog } = await import('./add-dialog-harness');

const kw = (id: string, value: string, type: 'include' | 'exclude' = 'include') => ({ id, category: 'keyword' as const, type, value });
const name = (id: string, value: string) => ({ id, category: 'name' as const, type: 'include' as const, value });
const draft = (rows: FilterDraft['rows'], over: Partial<FilterDraft> = {}): FilterDraft => ({ type: 'include', rows, ...over });

const addButton = () => screen.getAllByRole('button').find(b => /^(Add Filter|Add \d+ filters?)$/i.test(b.textContent ?? '') || b.textContent === i18n.t('common.add_filter'))!;

/** AI로 채운 필터는 추가 전에 확인 창이 뜬다 */
async function confirmAdd() {
    const dlg = await screen.findByRole('dialog', { name: /^(Add this filter|Add \d+ filters)$|필터/ });
    fireEvent.click(within(dlg).getByRole('button', { name: i18n.t('filter_sentence.add') }));
}

async function makeWithJev(sentence = '문장') {
    fireEvent.change(await screen.findByPlaceholderText(i18n.t('jev_filter.placeholder')), { target: { value: sentence } });
    fireEvent.click(screen.getByRole('button', { name: i18n.t('jev_filter.make') }));
}

describe('AI로 채우기', () => {
    beforeEach(async () => {
        fakeBrowser.reset();
        planRequest.mockReset();
        search.mockClear();
        sendJevEvent.mockClear();
        await fakeBrowser.storage.local.set({ filterJev: { apiKey: '', quota: {}, noticeSeen: true } });
    });
    afterEach(cleanup);

    it('JSON 붙여넣기: 고급 모드로 바꾸고 필터마다 칩, 추가하면 모두 넣는다', async () => {
        const { added } = renderAddDialog({}, [
            draft([kw('a', '공지')], { note: '메모' }),
            draft([kw('b', '광고')], { type: 'exclude' }),
        ]);
        expect(await screen.findByText(i18n.t('ai_filter.ready', { count: 2 }))).toBeTruthy();
        expect(screen.getByRole('switch', { name: i18n.t('setting.filter_mode.advanced') }).getAttribute('aria-checked')).toBe('true');
        expect(screen.getByDisplayValue('공지')).toBeTruthy();
        expect(screen.getByDisplayValue('메모')).toBeTruthy();
        // 두 번째 칩을 누르면 그 필터가 폼에
        fireEvent.click(screen.getAllByRole('button', { pressed: false }).find(b => b.textContent?.includes('광고'))!);
        expect(screen.getByDisplayValue('광고')).toBeTruthy();
        fireEvent.click(addButton());
        await confirmAdd();
        await waitFor(() => expect(added).toHaveLength(2));
        // 폼에 띄운 필터가 먼저 들어간다
        expect(added.map(f => [f.filterType, f.filters[0].value, f.filterNote])).toEqual([['exclude', '광고', ''], ['include', '공지', '메모']]);
    });

    it('Jev가 만든 필터를 폼에 채우고, 다음 문장에서 만들지 못하면 앞 결과를 비운다', async () => {
        renderAddDialog();
        planRequest.mockResolvedValueOnce({ drafts: [draft([kw('a', 'ㅋㅋ', 'exclude')], { type: 'exclude' })], hints: [] });
        await makeWithJev();
        expect(await screen.findByDisplayValue('ㅋㅋ')).toBeTruthy();
        planRequest.mockResolvedValueOnce({ drafts: [], hints: ['action'] });
        await makeWithJev('애매한 문장');
        expect(await screen.findByText(i18n.t('jev_filter.hint_action'))).toBeTruthy();
        expect(screen.queryByDisplayValue('ㅋㅋ')).toBeNull();
    });

    it('치지직 닉네임과 적용 채널은 계정을 고른 뒤 채운다', async () => {
        const { added } = renderAddDialog();
        planRequest.mockResolvedValueOnce({ drafts: [draft([name('a', '홍길동')])], hints: [], channel: '나나양' });
        await makeWithJev();
        const nick = await screen.findByRole('dialog', { name: i18n.t('nickname_pick.title', { name: '홍길동' }) + ' 1/2' });
        fireEvent.click(await within(nick).findByRole('button', { name: '홍길동' }));
        const ch = await screen.findByRole('dialog', { name: i18n.t('nickname_pick.channel_title', { name: '나나양' }) + ' 2/2' });
        fireEvent.click(await within(ch).findByRole('button', { name: '나나양' }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: /2\/2/ })).toBeNull());
        fireEvent.click(addButton());
        await confirmAdd();
        await waitFor(() => expect(added).toHaveLength(1));
        expect(added[0].filters[0]).toMatchObject({ category: 'name', value: '홍길동', userId: 'id-홍길동' });
        expect(added[0]).toMatchObject({ filterChannelId: 'id-나나양', filterChannelName: '나나양' });
    });

    it('추가 전 확인 창에 필터마다 하는 일을 문장으로, 취소를 누르면 넣지 않는다', async () => {
        const { added } = renderAddDialog({}, [draft([kw('a', '공지')]), draft([kw('b', '광고')], { type: 'exclude' })]);
        await screen.findByDisplayValue('공지');
        fireEvent.click(addButton());
        const dlg = await screen.findByRole('dialog', { name: i18n.t('filter_sentence.confirm_many', { count: 2 }) });
        expect(dlg.textContent).toContain(i18n.t('filter_sentence.collect', { who: '', where: '' }).replace(/<\/?b>/g, '').replace('.', '').trim());
        expect(within(dlg).getByText('공지')).toBeTruthy();
        expect(within(dlg).getByText('광고')).toBeTruthy();
        fireEvent.click(within(dlg).getByRole('button', { name: i18n.t('common.cancel') }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: i18n.t('filter_sentence.confirm_many', { count: 2 }) })).toBeNull());
        expect(added).toHaveLength(0);
        // 폼은 그대로라 고쳐서 다시 추가할 수 있다
        expect(screen.getByDisplayValue('공지')).toBeTruthy();
    });

    it('이용 기록: Jev로 채운 필터를 그대로 추가하면 추가, 취소한 뒤 고쳐서 추가하면 취소와 고쳐서 추가', async () => {
        renderAddDialog({ platform: 'twitch' });
        planRequest.mockResolvedValueOnce({ drafts: [draft([kw('a', 'ㅋㅋ')])], hints: [] });
        await makeWithJev();
        await screen.findByDisplayValue('ㅋㅋ');
        fireEvent.click(addButton());
        await confirmAdd();
        await waitFor(() => expect(sendJevEvent).toHaveBeenCalled());
        expect(sendJevEvent.mock.calls.map(c => c[0])).toEqual([expect.objectContaining({ kind: 'decision', decision: 'added', edited: false, drafts: 1, platform: 'twitch' })]);
        cleanup();

        sendJevEvent.mockClear();
        renderAddDialog({ platform: 'twitch' });
        planRequest.mockResolvedValueOnce({ drafts: [draft([kw('b', 'ㅋㅋ')])], hints: [] });
        await makeWithJev();
        const value = await screen.findByDisplayValue('ㅋㅋ');
        fireEvent.click(addButton());
        const dlg = await screen.findByRole('dialog', { name: i18n.t('filter_sentence.confirm_one') });
        fireEvent.click(within(dlg).getByRole('button', { name: i18n.t('common.cancel') }));
        fireEvent.change(value, { target: { value: 'ㅎㅎ' } });
        fireEvent.click(addButton());
        await confirmAdd();
        await waitFor(() => expect(sendJevEvent).toHaveBeenCalledTimes(2));
        expect(sendJevEvent.mock.calls.map(c => [c[0].decision, c[0].edited])).toEqual([['cancelled', false], ['added', true]]);
    });

    it('JSON 붙여넣기로 채운 필터는 결정 기록을 보내지 않는다', async () => {
        renderAddDialog({}, [draft([kw('a', '공지')])]);
        await screen.findByDisplayValue('공지');
        fireEvent.click(addButton());
        await confirmAdd();
        await waitFor(() => expect(screen.queryByRole('dialog', { name: i18n.t('filter_sentence.confirm_one') })).toBeNull());
        expect(sendJevEvent).not.toHaveBeenCalled();
    });

    it('트위치는 계정 확인 없이 바로 채운다', async () => {
        renderAddDialog({ platform: 'twitch' });
        planRequest.mockResolvedValueOnce({ drafts: [draft([name('a', 'nightbot')])], hints: [] });
        await makeWithJev();
        expect(await screen.findByDisplayValue('nightbot')).toBeTruthy();
        expect(search).not.toHaveBeenCalled();
    });
});
