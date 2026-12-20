// @vitest-environment happy-dom
/** AI로 만들기 카드(#53 영역 5): 첫 이용 확인, 안내 문구, 한도와 쿨타임 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { COLLECT_TABS_KEY } from '@/filter/tabs';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';
import type { Ask, Plan } from '@/filter/jev/plan';
import { JevError, type JevState } from '@/filter/jev/client';

vi.stubGlobal('browser', fakeBrowser);
const planRequest = vi.fn<(input?: unknown, ask?: Ask) => Promise<Plan>>();
vi.mock('@/filter/jev/plan', async orig => ({ ...await orig<typeof import('@/filter/jev/plan')>(), planRequest: (input: unknown, ask: Ask) => planRequest(input, ask) }));
// 이용 기록은 보낸 것만 본다(모양은 events.test.ts)
const sendJevEvent = vi.fn();
vi.mock('@/filter/jev/events', async orig => ({ ...await orig<typeof import('@/filter/jev/events')>(), sendJevEvent: (ev: unknown) => sendJevEvent(ev) }));
vi.mock('./FilterEntryActions', async orig => ({
    ...await orig<typeof import('./FilterEntryActions')>(),
    useAiContext: () => async () => ({ platform: 'chzzk', badges: [], kinds: [], tabs: [], defaultTabName: '' }),
}));
const { JevCard } = await import('./JevCard');
const { FilterGroupTestProvider } = await import('./filter-group-harness');

const state = (over: Partial<JevState> = {}) => fakeBrowser.storage.local.set({ filterJev: { apiKey: '', quota: {}, noticeSeen: true, ...over } });
const saved = async () => (await fakeBrowser.storage.local.get('filterJev')).filterJev as JevState;
const input = () => screen.findByPlaceholderText(i18n.t('jev_filter.placeholder')) as Promise<HTMLInputElement>;
/** 한도 안내 한 줄: 한도 문장 + 내 키 안내 */
const limitText = (kind: string, time: string) => `${i18n.t(`jev_filter.${kind}_limit`, { time })} ${i18n.t('jev_filter.limit_key')}`;
const makeButton = () => screen.getAllByRole('button').find(b => b.textContent?.includes(i18n.t('jev_filter.make')))!;

async function run(onResult = vi.fn(), sentence = '문장') {
    render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={onResult} /></FilterGroupTestProvider>);
    fireEvent.change(await input(), { target: { value: sentence } });
    fireEvent.click(makeButton());
    return onResult;
}

describe('JevCard', () => {
    beforeEach(() => { fakeBrowser.reset(); planRequest.mockReset(); planRequest.mockResolvedValue({ drafts: [], hints: [] }); });
    afterEach(cleanup);

    it('첫 이용이면 안내를 확인받는다. 취소하면 보내지 않는다', async () => {
        await state({ noticeSeen: false });
        await run();
        expect(await screen.findByText(i18n.t('jev_filter.notice'))).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: i18n.t('common.cancel') }));
        await waitFor(() => expect(screen.queryByText(i18n.t('jev_filter.notice'))).toBeNull());
        expect(planRequest).not.toHaveBeenCalled();
        expect((await saved()).noticeSeen).toBe(false);
    });

    it('안내를 확인하면 기억하고 보낸다', async () => {
        await state({ noticeSeen: false });
        await run();
        fireEvent.click(await screen.findByRole('button', { name: i18n.t('jev_filter.notice_ok') }));
        await waitFor(() => expect(planRequest).toHaveBeenCalledTimes(1));
        expect((await saved()).noticeSeen).toBe(true);
    });

    it('만든 필터와 적용 채널을 넘기고, 따옴표 없이 고른 값이 있으면 따옴표 안내', async () => {
        await state();
        const drafts = [{ type: 'include' as const, rows: [{ id: 'a', category: 'keyword' as const, type: 'include' as const, value: '공지' }] }];
        planRequest.mockResolvedValue({ drafts, hints: [], channel: '나나양', guessed: true });
        const onResult = await run();
        await waitFor(() => expect(onResult).toHaveBeenCalledWith(drafts, '나나양', expect.any(String)));
        expect(screen.getByText(i18n.t('jev_filter.tip'))).toBeTruthy();
    });

    it('따옴표로 쓴 값만이면 안내가 없다', async () => {
        await state();
        planRequest.mockResolvedValue({ drafts: [{ type: 'include', rows: [] }], hints: [] });
        const onResult = await run();
        await waitFor(() => expect(onResult).toHaveBeenCalled());
        expect(screen.queryByText(i18n.t('jev_filter.tip'))).toBeNull();
        expect(screen.queryByText(i18n.t('jev_filter.unclear'))).toBeNull();
    });

    it('아무것도 못 만들면 빈 결과를 넘기고 불분명 안내와 따옴표 안내', async () => {
        await state();
        const onResult = await run();
        expect(await screen.findByText(i18n.t('jev_filter.unclear'))).toBeTruthy();
        // 따옴표 안내는 경고 문장에 이어 하나만
        const tips = screen.getAllByText(i18n.t('jev_filter.tip'));
        expect(tips).toHaveLength(1);
        expect(tips[0].closest('div')?.textContent).toContain(i18n.t('jev_filter.unclear'));
        expect(onResult).toHaveBeenCalledWith([], undefined, expect.any(String));
    });

    it('만들지 않은 이유는 경고로, 없는 탭은 이름을 넣어', async () => {
        await state();
        planRequest.mockResolvedValue({ drafts: [], hints: ['tab', 'badge'], missingTab: '후원' });
        await run();
        const plain = i18n.t('jev_filter.hint_tab', { name: '후원' }).replace(/<\/?btn>/g, '');
        expect(await screen.findByText((_, el) => el?.tagName === 'SPAN' && el.textContent === plain)).toBeTruthy();
        expect(screen.getByText(i18n.t('jev_filter.hint_badge'))).toBeTruthy();
        expect(screen.queryByText(i18n.t('jev_filter.tip'))).toBeNull();
    });

    it('이용 기록: 중계 서버로 만들면 결과를 보내고 결과와 같은 만들기 번호를 넘긴다, 내 키로 만들면 보내지 않는다', async () => {
        sendJevEvent.mockClear();
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ answers: {} }), { status: 200 })));
        const plan: Plan = { drafts: [{ type: 'include', rows: [{ id: 'a', category: 'keyword', type: 'include', value: 'ㅋㅋ' }] }], hints: [] };
        planRequest.mockImplementation(async (_input, ask) => { await ask!({ action: { t: 'action' } }, '문장'); return plan; });
        await state();
        const onResult = await run();
        await waitFor(() => expect(onResult).toHaveBeenCalled());
        expect(sendJevEvent).toHaveBeenCalledOnce();
        const ev = sendJevEvent.mock.calls[0][0];
        expect(ev).toMatchObject({ kind: 'make', outcome: 'filled', drafts: 1, calls: 1, conds: { keyword: 1 } });
        expect(onResult.mock.calls[0][2]).toBe(ev.id);
        cleanup();

        sendJevEvent.mockClear();
        await state({ apiKey: 'my-key' });
        const own = await run();
        await waitFor(() => expect(own).toHaveBeenCalled());
        expect(sendJevEvent).not.toHaveBeenCalled();
        expect(own.mock.calls[0][2]).toBeUndefined();
        vi.unstubAllGlobals();
        vi.stubGlobal('browser', fakeBrowser);
        planRequest.mockReset();
    });

    it('설명 문장의 TypeSafe는 공식 사이트로 새 탭에서 열린다', async () => {
        await state();
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        const link = await screen.findByRole('link', { name: 'TypeSafe' });
        expect(link.getAttribute('href')).toBe('https://typesafe.ai');
        expect(link.getAttribute('target')).toBe('_blank');
    });

    it('없는 탭 안내의 링크를 누르면 그 이름을 채운 탭 추가 창이 뜨고, 추가하면 탭이 생기고 안내가 사라진다', async () => {
        await state();
        planRequest.mockResolvedValue({ drafts: [], hints: ['tab'], missingTab: '나나' });
        await run();
        const link = await screen.findByRole('button', { name: i18n.t('jev_filter.hint_tab', { name: '나나' }).match(/<btn>(.*)<\/btn>/)![1] });
        fireEvent.click(link);
        const dlg = await screen.findByRole('dialog', { name: i18n.t('collect_tab.add') });
        expect(within(dlg).getByDisplayValue('나나')).toBeTruthy();
        fireEvent.click(within(dlg).getByRole('button', { name: i18n.t('collect_tab.add') }));
        await waitFor(async () => {
            const saved = (await fakeBrowser.storage.local.get(COLLECT_TABS_KEY))[COLLECT_TABS_KEY] as { name: string }[];
            expect(saved.map(x => x.name)).toContain('나나');
        });
        expect(screen.queryByRole('button', { name: i18n.t('jev_filter.hint_tab', { name: '나나' }).match(/<btn>(.*)<\/btn>/)![1] })).toBeNull();
    });

    it('닉네임인지 채널인지 갈린 값은 안내에 그대로 넣는다', async () => {
        await state();
        planRequest.mockResolvedValue({ drafts: [], hints: ['term'], term: 'A&B' });
        await run();
        const text = i18n.t('jev_filter.hint_term', { value: 'A&B', interpolation: { escapeValue: false } });
        expect(text).toContain("'A&B'");
        expect(await screen.findByText(text)).toBeTruthy();
        expect(screen.queryByText(i18n.t('jev_filter.tip'))).toBeNull();
    });

    it('내 키가 거절되면 알린다', async () => {
        await state({ apiKey: 'k' });
        planRequest.mockRejectedValue(new JevError('bad_key'));
        await run();
        expect(await screen.findByText(i18n.t('jev_filter.bad_key'))).toBeTruthy();
    });

    it('한도에 걸리면 기억하고 입력을 막는다', async () => {
        await state();
        const resetAt = Date.now() + 3_600_000;
        planRequest.mockRejectedValue(new JevError('limit', { limit: { kind: 'user', resetAt } }));
        await run();
        await waitFor(async () => expect((await saved()).quota.limit).toEqual({ kind: 'user', resetAt }));
        await waitFor(async () => expect((await input()).disabled).toBe(true));
        const time = new Date(resetAt).toLocaleTimeString(i18n.language, { hour: 'numeric', minute: '2-digit' });
        expect(screen.getByText(limitText('user', time))).toBeTruthy();
    });

    it('전체 한도, 네트워크(IP) 한도, 개인 한도를 다르게 안내한다', async () => {
        const resetAt = Date.now() + 3_600_000;
        const time = new Date(resetAt).toLocaleTimeString(i18n.language, { hour: 'numeric', minute: '2-digit' });
        const texts = new Set<string>();
        for (const kind of ['global', 'ip', 'user'] as const) {
            await state({ quota: { limit: { kind, resetAt } } });
            render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
            texts.add((await screen.findByText(limitText(kind, time))).textContent!);
            cleanup();
        }
        expect(texts.size).toBe(3);
    });

    it('한도 안내의 API 키 등록 버튼은 키 입력을 연다', async () => {
        await state({ quota: { limit: { kind: 'global', resetAt: Date.now() + 3_600_000 } } });
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        const keyButton = () => screen.queryByRole('button', { name: new RegExp(`${i18n.t('jev_filter.limit_key_button')}$`) });
        const keyToggle = () => screen.getAllByRole('button').find(b => b.hasAttribute('aria-expanded'))!;
        await waitFor(() => expect(keyButton()).not.toBeNull());
        expect(keyToggle().getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(keyButton()!);
        expect(keyToggle().getAttribute('aria-expanded')).toBe('true');
        expect(screen.getByLabelText(i18n.t('jev_filter.key'))).toBeTruthy();
        expect(keyButton()).toBeNull();
    });

    it('남은 횟수는 그날 안에서만 보인다(어제 남은 횟수, 한도에 걸려 저장된 0을 다음 날 보이지 않는다)', async () => {
        await state({ quota: { remaining: 0, resetAt: Date.now() - 1000 } });
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        await input();
        expect(screen.queryByText(i18n.t('jev_filter.remaining', { n: 0 }))).toBeNull();
        cleanup();
        await state({ quota: { remaining: 3, resetAt: Date.now() + 60_000 } });
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        expect(await screen.findByText(i18n.t('jev_filter.remaining', { n: 3 }))).toBeTruthy();
    });

    it('쿨타임 동안 버튼에 남은 초, 남은 횟수는 중계 서버를 쓸 때만', async () => {
        await state({ quota: { cooldownUntil: Date.now() + 5_000, remaining: 7, resetAt: Date.now() + 60_000 } });
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        fireEvent.change(await input(), { target: { value: '문장' } });
        const button = screen.getAllByRole('button').find(b => /\d/.test(b.textContent ?? '') && b.textContent !== i18n.t('jev_filter.key'))!;
        expect(button.textContent).toMatch(/[45]/);
        expect((button as HTMLButtonElement).disabled).toBe(true);
        expect(screen.getByText(i18n.t('jev_filter.remaining', { n: 7 }))).toBeTruthy();
        cleanup();
        await state({ apiKey: 'k', quota: { remaining: 7, resetAt: Date.now() + 60_000 } });
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        await input();
        expect(screen.queryByText(i18n.t('jev_filter.remaining', { n: 7 }))).toBeNull();
    });

    it('남은 횟수 옆 ⓘ에 올리면 실험 기능 한도 안내가 뜬다', async () => {
        await state({ quota: { remaining: 7, resetAt: Date.now() + 60_000 } });
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        const info = (await screen.findByText(i18n.t('jev_filter.remaining', { n: 7 }))).closest('[tabindex]')!;
        fireEvent.mouseEnter(info.parentElement!);
        expect(screen.getByRole('tooltip').textContent).toBe(i18n.t('jev_filter.limit_reason'));
    });

    it('처음 쓰기 전에도 ⓘ는 있고, 내 키를 쓰거나 한도에 걸리면 없다', async () => {
        const info = () => screen.queryByLabelText(i18n.t('jev_filter.limit_reason'));
        await state();
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        await input();
        expect(info()).not.toBeNull();
        cleanup();
        await state({ apiKey: 'k' });
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        await input();
        expect(info()).toBeNull();
        cleanup();
        await state({ quota: { limit: { kind: 'user', resetAt: Date.now() + 60_000 } } });
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        await input();
        expect(info()).toBeNull();
    });

    it('글자를 고른 채 따옴표를 누르면 감싼다', async () => {
        await state();
        render(<FilterGroupTestProvider><JevCard tabs={[]} onResult={vi.fn()} /></FilterGroupTestProvider>);
        const el = await input();
        fireEvent.change(el, { target: { value: '홍길동 채팅 빼' } });
        el.setSelectionRange(0, 3);
        fireEvent.keyDown(el, { key: '"' });
        expect(el.value).toBe('"홍길동" 채팅 빼');
    });

    describe('지우기', () => {
        const f = (id: string, value: string, over: Record<string, unknown> = {}): any =>
            ({ id, filterType: 'exclude', filterNote: '', platform: 'chzzk', filters: [{ id: `a-${id}`, category: 'keyword', type: 'include', value }], ...over });

        it('있는 필터를 넘기고, 후보를 체크 목록으로 보여 준 뒤 체크한 것만 지운다', async () => {
            await state();
            await fakeBrowser.storage.local.set({ filter: [f('kk', 'ㅋㅋ'), f('hh', 'ㅎㅎ'), f('tw', 'lol', { platform: 'twitch' })] });
            planRequest.mockResolvedValue({ drafts: [], hints: [], removals: [{ id: 'kk', p: 0.95 }, { id: 'hh', p: 0.3 }] });
            const onResult = await run(vi.fn(), 'ㅋㅋ 필터 지워줘');
            await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
            // 이 플랫폼 필터만 넘긴다
            expect((planRequest.mock.calls[0][0] as any).existing.map((x: any) => x.id)).toEqual(['kk', 'hh']);
            expect(onResult).toHaveBeenCalledWith([], undefined, expect.any(String));
            const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
            expect(boxes.map(b => b.checked)).toEqual([true, false]);
            expect(screen.queryByText(i18n.t('jev_filter.unclear'))).toBeNull();
            fireEvent.click(screen.getByRole('button', { name: i18n.t('jev_filter.remove_button', { count: 1 }) }));
            await waitFor(async () => expect(((await fakeBrowser.storage.local.get('filter')).filter as any[]).map(x => x.id)).toEqual(['hh', 'tw']));
            await waitFor(() => expect(screen.queryAllByRole('checkbox')).toHaveLength(0));
        });

        it('아무것도 체크하지 않으면 지우지 못한다', async () => {
            await state();
            await fakeBrowser.storage.local.set({ filter: [f('kk', 'ㅋㅋ')] });
            planRequest.mockResolvedValue({ drafts: [], hints: [], removals: [{ id: 'kk', p: 0.3 }] });
            await run();
            const button = await screen.findByRole('button', { name: i18n.t('jev_filter.remove_button', { count: 0 }) });
            expect((button as HTMLButtonElement).disabled).toBe(true);
        });

        it('지울 필터를 못 찾으면 안내', async () => {
            await state();
            planRequest.mockResolvedValue({ drafts: [], hints: ['target'] });
            await run();
            expect(await screen.findByText(i18n.t('jev_filter.hint_target'))).toBeTruthy();
        });
    });

    describe('고치기', () => {
        const f = (id: string, value: string, over: Record<string, unknown> = {}): any =>
            ({ id, filterType: 'exclude', filterNote: '', platform: 'chzzk', filters: [{ id: `a-${id}`, category: 'keyword', type: 'include', value }], ...over });

        it('끄기는 체크한 필터를 비활성화한다', async () => {
            await state();
            await fakeBrowser.storage.local.set({ filter: [f('kk', 'ㅋㅋ'), f('hh', 'ㅎㅎ')] });
            planRequest.mockResolvedValue({ drafts: [], hints: [], removals: [{ id: 'kk', p: 1 }], change: 'sleep' });
            await run(vi.fn(), 'ㅋㅋ 필터 꺼줘');
            expect(await screen.findByText(i18n.t('jev_filter.change_title'))).toBeTruthy();
            fireEvent.click(screen.getByRole('button', { name: i18n.t('jev_filter.change_button_sleep', { count: 1 }) }));
            await waitFor(async () => expect(((await fakeBrowser.storage.local.get('filter')).filter as any[]).map(x => [x.id, x.filterType]))
                .toEqual([['kk', 'sleep'], ['hh', 'exclude']]));
        });

        it('탭 옮기기는 옮길 탭 이름을 보여 주고 그 탭으로 옮긴다', async () => {
            await state();
            const tabs = [{ id: 'default', name: '' }, { id: 'don', name: '후원' }];
            await fakeBrowser.storage.local.set({ filter: [f('kk', 'ㅋㅋ')], collectTabs: tabs });
            planRequest.mockResolvedValue({ drafts: [], hints: [], removals: [{ id: 'kk', p: 1 }], change: 'move', moveTo: 'don' });
            render(<FilterGroupTestProvider><JevCard tabs={tabs} onResult={vi.fn()} /></FilterGroupTestProvider>);
            const el = await input();
            fireEvent.change(el, { target: { value: 'ㅋㅋ 필터 후원 탭으로 옮겨' } });
            fireEvent.keyDown(el, { key: 'Enter' });
            expect(await screen.findByText(i18n.t('jev_filter.move_title', { tab: '후원' }))).toBeTruthy();
            fireEvent.click(screen.getByRole('button', { name: i18n.t('jev_filter.change_button_move', { count: 1 }) }));
            await waitFor(async () => expect(((await fakeBrowser.storage.local.get('filter')).filter as any[])[0].tabId).toBe('don'));
        });
    });
});
