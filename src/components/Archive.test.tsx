// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';

vi.stubGlobal('browser', {
    ...fakeBrowser,
    i18n: { getMessage: () => '', getUILanguage: () => 'ko' },
});
vi.mock('@/telemetry/usage-mark', () => ({ markUsage: () => {} }));
vi.mock('@/api/chzzk-channel', () => ({ canReachChzzkApi: async () => false, fetchChzzkChannel: async () => null }));
vi.mock('@/utils/badgeCache', () => ({ fetchBadgesCached: async () => [] }));
vi.mock('@/platform', () => ({ getAdapter: () => ({}) }));
vi.mock('@/utils/captureChat', () => ({ captureChats: async () => {} }));

const CHANNEL = 'twitch:streamer:live';
vi.mock('@/archive/chat-archive', async importOriginal => {
    const real = await importOriginal<typeof import('@/archive/chat-archive')>();
    const fake = {
        ...real.archiveStore,
        loadSetting: async () => real.archiveStore.defaults,
        saveSetting: async () => {},
        listChannels: async () => [{ channel: CHANNEL, platform: 'twitch', channelId: 'streamer', mode: 'live', lastAt: 0, count: 1 }],
        query: async () => ({ items: [], total: 0 }),
        each: async () => {},
    };
    return { ...real, archiveStore: fake, myChatStore: fake };
});
const { default: Archive } = await import('./Archive');

let path = '';
let goBack = () => {};
function Probe() {
    path = useLocation().pathname;
    const navigate = useNavigate();
    goBack = () => navigate(-1);
    return null;
}

function renderAt(entries: string[]) {
    return render(
        <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
            <Probe />
            <Routes>
                <Route path="/filter" element={<div />} />
                <Route path="/archive/:channel?" element={<Archive />} />
            </Routes>
        </MemoryRouter>,
    );
}
const channelRow = () => screen.findByText('streamer');
const backButton = () => screen.findByRole('button', { name: i18n.t('common.close') });

describe('보관함 채널과 브라우저 기록', () => {
    afterEach(cleanup);

    it('채널을 누르면 주소에 채널이 붙고, 브라우저 뒤로가기로 목록에 돌아간다', async () => {
        renderAt(['/filter', '/archive']);
        fireEvent.click(await channelRow());
        expect(path).toBe(`/archive/${encodeURIComponent(CHANNEL)}`);
        await backButton();
        goBack();
        await waitFor(() => expect(path).toBe('/archive'));
        await channelRow();
    });

    it('화면의 뒤로 버튼도 기록을 되돌린다(뒤로가기가 다시 채널로 오지 않게)', async () => {
        renderAt(['/filter', '/archive']);
        fireEvent.click(await channelRow());
        fireEvent.click(await backButton());
        await waitFor(() => expect(path).toBe('/archive'));
        goBack();
        await waitFor(() => expect(path).toBe('/filter'));
    });

    it('채널 주소로 바로 열면 그 채널이 보이고, 뒤로 버튼은 목록으로 바꾼다', async () => {
        renderAt(['/filter', `/archive/${encodeURIComponent(CHANNEL)}`]);
        fireEvent.click(await backButton());
        await waitFor(() => expect(path).toBe('/archive'));
        goBack();
        await waitFor(() => expect(path).toBe('/filter'));
    });

    it('없는 채널 주소면 목록으로', async () => {
        renderAt(['/filter', '/archive/twitch%3Agone%3Alive']);
        await waitFor(() => expect(path).toBe('/archive'));
        await channelRow();
    });
});
