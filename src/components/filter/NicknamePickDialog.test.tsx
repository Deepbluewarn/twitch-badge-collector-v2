// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';

vi.stubGlobal('browser', fakeBrowser);
let access = true;
const request = vi.fn(async () => true);
const search = vi.fn(async (q: string) => q === '없음' ? [] : [{ id: `id-${q}`, name: `왓구${q}`, imageUrl: 'img', verified: undefined }]);
vi.mock('@/api/chzzk-channel', async orig => ({
    ...await orig<typeof import('@/api/chzzk-channel')>(),
    canReachChzzkApi: async () => access,
    requestChzzkApiAccess: () => request(),
    searchChzzkChannels: (q: string) => search(q),
}));
const { NicknamePickDialog } = await import('./NicknamePickDialog');

const name = (value: string) => ({ kind: 'name' as const, value });
const channel = (value: string) => ({ kind: 'channel' as const, value });

describe('NicknamePickDialog', () => {
    beforeEach(() => { access = true; search.mockClear(); request.mockClear(); });
    afterEach(cleanup);

    it('AI가 고른 값으로 바로 검색하고, 계정을 고르면 계정으로 넘긴다', async () => {
        const onDone = vi.fn();
        render(<NicknamePickDialog items={[name('홍길동')]} onDone={onDone} />);
        fireEvent.click(await screen.findByRole('button', { name: '왓구홍길동' }));
        expect(search).toHaveBeenCalledWith('홍길동');
        expect(onDone).toHaveBeenCalledWith({ 'name:홍길동': { id: 'id-홍길동', name: '왓구홍길동', imageUrl: 'img', verified: undefined } });
    });

    it('검색어를 고쳐 글자로 두면 고친 글자를 넘긴다', async () => {
        const onDone = vi.fn();
        render(<NicknamePickDialog items={[name('홍길동')]} onDone={onDone} />);
        await screen.findByRole('button', { name: '왓구홍길동' });
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '왓구홍길동 ' } });
        fireEvent.click(screen.getByRole('button', { name: i18n.t('nickname_pick.keep_text') }));
        expect(onDone).toHaveBeenCalledWith({ 'name:홍길동': '왓구홍길동' });
    });

    it('여럿이면 차례로 묻고, 채널은 건너뛰기만 있다', async () => {
        const onDone = vi.fn();
        render(<NicknamePickDialog items={[name('a'), channel('나나양')]} onDone={onDone} />);
        expect(screen.getByRole('dialog', { name: `${i18n.t('nickname_pick.title', { name: 'a' })} 1/2` })).toBeTruthy();
        fireEvent.click(await screen.findByRole('button', { name: '왓구a' }));
        expect(await screen.findByRole('dialog', { name: `${i18n.t('nickname_pick.channel_title', { name: '나나양' })} 2/2` })).toBeTruthy();
        expect(screen.queryByRole('button', { name: i18n.t('nickname_pick.keep_text') })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: i18n.t('nickname_pick.channel_skip') }));
        expect(onDone.mock.calls[0][0]).toMatchObject({ 'name:a': { id: 'id-a' }, 'channel:나나양': null });
    });

    it('창을 닫으면 남은 값은 건너뛴다', async () => {
        const onDone = vi.fn();
        render(<NicknamePickDialog items={[name('a'), name('b')]} onDone={onDone} />);
        fireEvent.click(await screen.findByRole('button', { name: '왓구a' }));
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
        await waitFor(() => expect(onDone).toHaveBeenCalled());
        expect(onDone.mock.calls[0][0]).toMatchObject({ 'name:a': { id: 'id-a' }, 'name:b': null });
    });

    it('검색 결과가 없으면 안내', async () => {
        render(<NicknamePickDialog items={[name('없음')]} onDone={vi.fn()} />);
        expect(await screen.findByText(i18n.t('nickname_pick.no_result', { name: '없음' }))).toBeTruthy();
    });

    it('치지직 검색 권한이 없으면 검색 버튼, 허용하면 검색한다', async () => {
        access = false;
        render(<NicknamePickDialog items={[name('홍길동')]} onDone={vi.fn()} />);
        const allow = await screen.findByRole('button', { name: i18n.t('user_search.allow') });
        expect(search).not.toHaveBeenCalled();
        fireEvent.click(allow);
        expect(await screen.findByRole('button', { name: '왓구홍길동' })).toBeTruthy();
        expect(request).toHaveBeenCalled();
    });
});
