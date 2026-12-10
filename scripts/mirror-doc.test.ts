import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { DOC, withTable } from './mirror-doc';

describe('docs/chzzk-mirror.md 장식 표', () => {
    it('장식 목록(src/render/chzzk-mirror.ts)과 같다. 다르면 npx tsx scripts/mirror-doc.ts', () => {
        const doc = readFileSync(DOC, 'utf8');
        expect(withTable(doc)).toBe(doc);
    });
});
