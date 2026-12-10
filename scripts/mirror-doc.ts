/**
 * docs/chzzk-mirror.md의 "지금 따라 그리는 장식" 표를 장식 목록(src/render/chzzk-mirror.ts)에서 다시 만든다.
 * 목록과 표가 다르면 npm test(scripts/mirror-doc.test.ts)가 실패한다. 목록을 고쳤으면 이걸 돌린다.
 *
 * 실행: npx tsx scripts/mirror-doc.ts
 */
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { CHZZK_MIRROR } from '../src/render/chzzk-mirror.ts';

export const DOC = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs/chzzk-mirror.md');
const START = '<!-- mirror-table:start (scripts/mirror-doc.ts가 만든다. 손으로 고치지 않는다) -->';
const END = '<!-- mirror-table:end -->';

const code = (xs: string[] | undefined) => (xs?.length ? xs.map((x) => `\`${x}\``).join(', ') : '');

export function mirrorTable(): string {
    return [
        '| 장식 | id | 패킷 필드 | 베낀 규칙 (기준 class: 같은 모듈 class) | 그림 | 샘플 |',
        '|---|---|---|---|---|---|',
        ...CHZZK_MIRROR.map((m) => `| ${m.name} | \`${m.id}\` | ${code(m.fields)} | ${m.hostRules ? `\`${m.hostRules.anchor}\`: ${m.hostRules.classes.join(', ')}` : ''} | ${code(m.images)} | \`${m.sample}\` |`),
    ].join('\n');
}

/** 문서에서 표 부분을 바꾼 결과 */
export function withTable(doc: string): string {
    const a = doc.indexOf(START);
    const b = doc.indexOf(END);
    if (a < 0 || b < a) throw new Error(`docs/chzzk-mirror.md에 표 표시가 없음: ${START}`);
    return `${doc.slice(0, a + START.length)}\n${mirrorTable()}\n${doc.slice(b)}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const doc = readFileSync(DOC, 'utf8');
    const next = withTable(doc);
    if (next === doc) console.log('표가 이미 목록과 같음');
    else {
        writeFileSync(DOC, next);
        console.log(`표를 다시 만듦: ${DOC}`);
    }
}
