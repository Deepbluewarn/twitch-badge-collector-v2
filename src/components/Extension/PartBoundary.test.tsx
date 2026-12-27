// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PartBoundary } from './PartBoundary';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('버튼에서 예외가 나면 그 버튼만 사라지고 채팅은 남는다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => { throw new Error('버튼 고장'); };
    const onFail = vi.fn();
    render(<div><p>채팅</p><PartBoundary name="a" onFail={onFail}><Broken /></PartBoundary><PartBoundary name="b"><button>다른 버튼</button></PartBoundary></div>);
    expect(screen.getByText('채팅')).toBeTruthy();
    expect(screen.getByRole('button', { name: '다른 버튼' })).toBeTruthy();
    expect(onFail).toHaveBeenCalledOnce();
});
it('수집 창과 팝오버의 문구 있는 버튼은 모두 감싸 둔다', () => {
    const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');
    const local = read('Local.tsx'), float = read('../../content-scripts/base/floatingContainer.tsx');
    // 감싼 컴포넌트 안에서 읽어야 막힌다. Local이 직접 읽으면 채팅까지 내려간다
    expect(local).not.toContain('uiMessage');
    for (const [src, name] of [[local, 'CollectTabPicker'], [local, 'JumpToBottomButton'], [local, 'CaptureBar'], [float, 'LatestChat'], [float, 'CloseButton']])
        expect(src, name).toMatch(new RegExp(`<PartBoundary[^\\n]*>\\s*<${name}`));
});
