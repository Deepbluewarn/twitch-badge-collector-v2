import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * 문서가 낡지 않게: 문서와 코드가 가리키는 파일이 실제로 있어야 한다. 파일을 옮기거나 지우고 문서를
 * 안 고치면 여기서 실패한다. (리포 루트에서 실행)
 */

function walk(dir: string, exts: RegExp, skip: RegExp): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        if (skip.test(p)) return [];
        return statSync(p).isDirectory() ? walk(p, exts, skip) : exts.test(p) ? [p] : [];
    });
}

// docs/reports와 docs/releases는 그날, 그 버전의 기록이라 옛 경로가 남아도 된다
const SKIP = /node_modules|docs\/reports|docs\/releases|__screenshots__/;
const CODE = ['src', 'ops', 'scripts', 'tests', '.githooks'].flatMap((d) => walk(d, /\.(ts|tsx|sh|mjs)$|pre-push$/, SKIP));
const DOCS = ['CLAUDE.md', ...walk('docs', /\.md$/, SKIP)];

/** 다른 리포의 경로라 이 리포에 없는 것 */
const OTHER_REPO = new Set(['src/data/channels.json']);

describe('문서 참조', () => {
    it('코드와 문서가 가리키는 docs/*.md는 있다', () => {
        const missing: string[] = [];
        for (const f of [...CODE, ...DOCS]) {
            for (const m of readFileSync(f, 'utf8').matchAll(/docs\/[\w./-]+?\.md/g)) {
                if (!/^docs\/(reports|releases)\//.test(m[0]) && !existsSync(m[0])) missing.push(`${f}: ${m[0]}`);
            }
        }
        expect(missing).toEqual([]);
    });

    it('문서가 `백틱`으로 가리키는 리포 파일 경로는 있다 (변경 이력은 빼고)', () => {
        const missing: string[] = [];
        for (const f of DOCS) {
            // 변경 이력은 지운 파일도 적는다
            const text = readFileSync(f, 'utf8').split(/^## 변경 이력/m)[0];
            for (const m of text.matchAll(/`((?:src|ops|scripts|tests|docs|data|public|\.githooks)\/[^`\s<>*{}]*)`/g)) {
                const p = m[1].replace(/[/:]$/, '');
                // 보고서는 로컬에만 둔다(.gitignore). 새로 받은 리포에는 없다
                if (p.startsWith('docs/reports/')) continue;
                if (!OTHER_REPO.has(p) && !existsSync(p)) missing.push(`${f}: ${p}`);
            }
        }
        expect(missing).toEqual([]);
    });
});
