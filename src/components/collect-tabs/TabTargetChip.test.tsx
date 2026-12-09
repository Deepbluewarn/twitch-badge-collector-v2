// @vitest-environment happy-dom
/** 필터 추가 창 제목 옆 탭 칩: 새 필터가 들어갈 탭을 보이고 바꾼다 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import i18n from '@/translate/i18n';

vi.stubGlobal('browser', fakeBrowser);
const { TabTargetChip } = await import('./TabTargetChip');

const tabs = [{ id: 'default', name: '' }, { id: 'donation', name: '후원' }];
const chip = () => screen.getByRole('button', { name: i18n.t('collect_tab.target') });

describe('TabTargetChip', () => {
    afterEach(cleanup);

    it('탭이 하나면 보이지 않는다', () => {
        render(<TabTargetChip tabs={tabs.slice(0, 1)} value="default" onChange={() => {}} />);
        expect(screen.queryByRole('button', { name: i18n.t('collect_tab.target') })).toBeNull();
    });

    it('지금 탭 이름을 보이고, 누르면 목록에서 바꾼다', () => {
        const onChange = vi.fn();
        render(<TabTargetChip tabs={tabs} value="donation" onChange={onChange} />);
        expect(chip().textContent).toContain('후원');
        fireEvent.click(chip());
        expect(chip().getAttribute('aria-expanded')).toBe('true');
        fireEvent.click(screen.getByText(i18n.t('collect_tab.default_name')));
        expect(onChange).toHaveBeenCalledWith('default');
        expect(chip().getAttribute('aria-expanded')).toBe('false');
    });

    it('Esc는 목록만 닫고 바깥(창)으로 넘기지 않는다', () => {
        const outer = vi.fn();
        render(<div onKeyDown={outer}><TabTargetChip tabs={tabs} value="default" onChange={() => {}} /></div>);
        fireEvent.click(chip());
        fireEvent.keyDown(chip(), { key: 'Escape' });
        expect(chip().getAttribute('aria-expanded')).toBe('false');
        expect(outer).not.toHaveBeenCalled();
    });
});
