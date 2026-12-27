import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { onStorageChange, uiMessage, whileConnected } from './extension-api';

afterEach(() => vi.unstubAllGlobals());
const lost = () => { throw new Error('Extension context invalidated.'); };
const disconnected = { runtime: {}, i18n: { getMessage: lost }, storage: { local: { onChanged: { addListener: lost, removeListener: lost } } } };

describe('확장과 끊긴 뒤', () => {
    it('문구는 예외 없이 앞서 읽은 것을 준다', () => {
        vi.stubGlobal('browser', { runtime: { id: 'x' }, i18n: { getMessage: (k: string, s?: string[]) => `${k}:${s ?? ''}` } });
        expect(uiMessage('close')).toBe('close:');
        expect(uiMessage('selectedCount', ['2'])).toBe('selectedCount:2');
        vi.stubGlobal('browser', disconnected);
        expect(uiMessage('close')).toBe('close:');
        expect(uiMessage('selectedCount', ['2'])).toBe('selectedCount:2');
        expect(uiMessage('처음 읽는 문구')).toBe('');
    });
    it('저장소 감시를 걸거나 풀어도 예외가 나지 않는다', () => {
        vi.stubGlobal('browser', disconnected);
        expect(() => onStorageChange(() => {})()).not.toThrow();
    });
    it('연결된 동안의 예외는 숨기지 않는다', () => {
        vi.stubGlobal('browser', { runtime: { id: 'x' } });
        expect(() => whileConnected(() => { throw new Error('버그'); })).toThrow('버그');
        vi.stubGlobal('browser', disconnected);
        expect(whileConnected(lost)).toBeUndefined();
    });
});

/** 콘텐츠 스크립트가 import를 따라 닿는 파일 모두 */
function pageFiles(): string[] {
    const src = join(__dirname, '..');
    const seen = new Set<string>();
    const visit = (file: string) => {
        if (seen.has(file)) return;
        seen.add(file);
        for (const m of readFileSync(file, 'utf8').matchAll(/(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
            const base = m[1].startsWith('@/') ? join(src, m[1].slice(2)) : m[1].startsWith('.') ? resolve(dirname(file), m[1]) : null;
            const hit = base && ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map(e => base + e).find(f => /\.tsx?$/.test(f) && existsSync(f));
            if (hit) visit(hit);
        }
    };
    for (const p of ['chzzk', 'twitch']) visit(join(src, `entrypoints/${p}.content/index.ts`));
    return [...seen].map(f => relative(src, f));
}

it('페이지에서 도는 코드는 문구와 저장소 감시를 extension-api로만 쓴다', () => {
    const files = pageFiles();
    expect(files).toContain('components/Extension/Local.tsx');
    expect(files).toContain('content-scripts/base/floatingContainer.tsx');
    const src = join(__dirname, '..');
    expect(files.filter(f => f !== 'utils/extension-api.ts' && /browser\.i18n\.|onChanged\.(add|remove)Listener/.test(readFileSync(join(src, f), 'utf8')))).toEqual([]);
});
