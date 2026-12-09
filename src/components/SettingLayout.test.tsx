// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';

// 문의 경로는 브라우저 언어로 갈린다(문의 페이지가 한국어뿐)
let uiLanguage = 'ko';
vi.stubGlobal('browser', {
    ...fakeBrowser,
    i18n: { getMessage: () => '', getUILanguage: () => uiLanguage },
    runtime: { ...fakeBrowser.runtime, getURL: (p: string) => p, getManifest: () => ({ version: '9.8.7' }) },
});
vi.mock('@/platform/host-selectors', () => ({ manifestReady: Promise.resolve(), getPlatformConfig: () => ({ constants: {} }) }));
vi.mock('@/content-scripts/chzzk/socket-mode', () => ({ ensureRolloutBucket: async () => 0, isSocketRenderEnabled: () => false }));
const { default: SettingLayout } = await import('./SettingLayout');

function renderLayout() {
    return render(
        <MemoryRouter initialEntries={['/filter']}>
            <Routes><Route element={<SettingLayout />}><Route path="/filter" element={<div />} /></Route></Routes>
        </MemoryRouter>,
    );
}
const nav = () => screen.getByRole('navigation');

describe('SettingLayout 문의 경로와 버전', () => {
    afterEach(() => { cleanup(); uiLanguage = 'ko'; });

    it('한국어는 메뉴의 문의 줄 하나로 문의 페이지를 연다', () => {
        renderLayout();
        const link = screen.getByRole('link', { name: new RegExp(i18n.t('nav.contact')) });
        const url = new URL(link.getAttribute('href')!);
        expect(url.pathname).toBe('/contact/');
        expect(url.searchParams.get('utm_content')).toBe('settings_contact');
        expect(url.searchParams.get('v')).toBe('9.8.7');
        expect(nav().contains(link)).toBe(true);
        expect(screen.queryByRole('link', { name: /Discord/ })).toBeNull();
    });

    it('다른 언어는 문의 페이지 대신 Discord, GitHub 줄', () => {
        uiLanguage = 'en-US';
        renderLayout();
        expect(nav().contains(screen.getByRole('link', { name: /Discord/ }))).toBe(true);
        expect(nav().contains(screen.getByRole('link', { name: /GitHub/ }))).toBe(true);
        expect(screen.queryByRole('link', { name: new RegExp(i18n.t('nav.contact')) })).toBeNull();
    });

    it('본문 아래 아이콘 푸터 없이, 버전은 메뉴 맨 아래 작은 글자로(위쪽 제목 옆에는 두지 않는다)', () => {
        renderLayout();
        expect(screen.queryByRole('link', { name: 'Email' })).toBeNull();
        expect(nav().lastElementChild!.textContent).toBe('v9.8.7');
        expect(screen.getByRole('banner').textContent).not.toContain('9.8.7');
    });
});
