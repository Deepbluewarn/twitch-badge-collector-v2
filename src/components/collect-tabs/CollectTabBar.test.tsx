// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import '@/translate/i18n';

vi.stubGlobal('browser', fakeBrowser);
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
const { CollectTabBar } = await import('./CollectTabBar');

const tabs = [{ id: 'default', name: '' }, { id: 'donation', name: '후원' }, { id: 'empty', name: '빈 탭' }];
const noop = () => {};

describe('CollectTabBar', () => {
    afterEach(cleanup);

    it('탭마다 필터 개수를 보이고, 필터가 없는 탭은 0으로 따로 표시한다', () => {
        render(<CollectTabBar tabs={tabs} value="default" onChange={noop} counts={{ default: 8, donation: 1 }} onAdd={noop} onEdit={noop} onDelete={noop} />);
        const [a, b, c] = screen.getAllByRole('tab');
        expect(a.textContent).toContain('8');
        expect(b.textContent).toContain('후원1');
        expect(c.textContent).toContain('빈 탭0');
        const zero = [...c.querySelectorAll('span')].find(x => x.textContent === '0')!;
        const one = [...b.querySelectorAll('span')].find(x => x.textContent === '1')!;
        expect(zero.className).not.toBe(one.className);
    });
});
