// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';

vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => k } });
vi.mock('react-i18next', async orig => ({ ...await orig<object>(), useTranslation: () => ({ t: (k: string) => k }) }));
const { TabPickerGuideDialog } = await import('./TabPickerGuideDialog');
const { GlobalSettingContext } = await import('@/context/GlobalSetting');

const show = (reduce: boolean) => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduced-motion'), addEventListener() {}, removeEventListener() {} }));
    render(
        <GlobalSettingContext.Provider value={{ globalSetting: { darkTheme: 'light', position: 'up' }, dispatchGlobalSetting: vi.fn() } as any}>
            <TabPickerGuideDialog open onClose={vi.fn()} />
        </GlobalSettingContext.Provider>);
};
const button = () => document.querySelector('[inert] button[aria-expanded]')!;
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('TabPickerGuideDialog (탭 전환 예시)', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { cleanup(); vi.useRealTimers(); });

    it('목록을 열고 후원 탭을 고르면 채팅이 바뀐다', () => {
        show(false);
        expect(button().textContent).toContain('collectTabDefault');
        expect(document.querySelector('[inert]')!.textContent).toContain('스트리머');
        tick(1200); tick(800);
        expect(button().getAttribute('aria-expanded')).toBe('true');
        tick(500); tick(800);
        expect(button().getAttribute('aria-expanded')).toBe('false');
        expect(button().textContent).toContain('collectTabDonation');
        expect(document.querySelector('[inert]')!.textContent).toContain('치즈부자');
    });

    it('움직임 줄이기면 목록이 열린 장면에서 멈춘다', () => {
        show(true);
        tick(10_000);
        expect(button().getAttribute('aria-expanded')).toBe('true');
        expect(button().textContent).toContain('collectTabDefault');
    });
});
