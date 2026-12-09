// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';

// 화면 문구는 확장 메시지(_locales)라 키 이름 그대로 돌려받아 확인한다
vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => k, getUILanguage: () => 'ko' } });
let pending: object[] = [];
vi.mock('@/telemetry/usage-stats', async orig => ({ ...await orig<object>(), pendingUsage: async () => pending }));
const { AnonymousStatsControl } = await import('./GeneralSetting');

describe('익명 사용 통계 보기', () => {
    afterEach(() => { cleanup(); pending = []; });

    it('보낼 기록 위에 전송 내용 형태와 개인 정보 미포함 안내를 붙인다', async () => {
        pending = [{ date: '2026-12-09', chzzk: 1 }];
        render(<AnonymousStatsControl on onChange={() => {}} />);
        fireEvent.click(screen.getByRole('button', { name: 'anonymousStatsView' }));
        expect(await screen.findByText('anonymousStatsNote')).toBeTruthy();
        expect(screen.getByText(/"date": "2026-12-09"/)).toBeTruthy();
    });

    it('보낼 기록이 없으면 안내 없이 빈 상태 문구만', async () => {
        render(<AnonymousStatsControl on onChange={() => {}} />);
        fireEvent.click(screen.getByRole('button', { name: 'anonymousStatsView' }));
        expect(await screen.findByText('anonymousStatsEmpty')).toBeTruthy();
        expect(screen.queryByText('anonymousStatsNote')).toBeNull();
    });
});
