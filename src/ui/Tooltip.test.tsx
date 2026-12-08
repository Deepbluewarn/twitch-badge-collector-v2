// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { Tooltip } from './index';

/** happy-dom은 레이아웃이 없어 잘림 여부를 직접 정한다 */
function clip(el: HTMLElement, cut: boolean) {
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: cut ? 200 : 100 });
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 100 });
}

describe('Tooltip', () => {
    afterEach(cleanup);

    it('올리면 말풍선이 뜨고 내리면 사라진다. 브라우저 title은 쓰지 않는다', () => {
        render(<Tooltip content="전체 글"><button type="button">짧게</button></Tooltip>);
        const btn = screen.getByRole('button');
        expect(btn.closest('[title]')).toBeNull();
        fireEvent.mouseEnter(btn.parentElement!);
        expect(screen.getByRole('tooltip').textContent).toBe('전체 글');
        expect(btn.parentElement!.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
        fireEvent.mouseLeave(btn.parentElement!);
        expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('초점이 가도 뜬다', () => {
        render(<Tooltip content="전체 글"><button type="button">짧게</button></Tooltip>);
        fireEvent.focus(screen.getByRole('button'));
        expect(screen.getByRole('tooltip')).toBeTruthy();
        fireEvent.blur(screen.getByRole('button'));
        expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('truncated면 글자가 잘렸을 때만 뜬다', () => {
        render(<Tooltip content="아주 긴 메모" truncated><button type="button">아주 긴…</button></Tooltip>);
        const btn = screen.getByRole('button');
        clip(btn, false);
        fireEvent.mouseEnter(btn.parentElement!);
        expect(screen.queryByRole('tooltip')).toBeNull();
        clip(btn, true);
        fireEvent.mouseEnter(btn.parentElement!);
        expect(screen.getByRole('tooltip').textContent).toBe('아주 긴 메모');
    });
});
