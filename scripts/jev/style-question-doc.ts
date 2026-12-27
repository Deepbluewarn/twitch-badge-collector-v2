/**
 * 'AI로 스타일 변경'의 질문 문장을 한 문서로 뽑는다. 질문을 검토할 때 쓴다. 문장은 questions.ts에서 만들므로 손으로 옮기지 않는다.
 *   npx tsx scripts/jev/style-question-doc.ts > docs/reports/2026-12-26-style-ask/questions.md
 */
import { MAX_DETAILS, NO, STYLE_PROPS, detailQuestions, firstQuestions, type StyleQuestion } from '../../src/render/jev/questions';

const show = (k: string, q: StyleQuestion) => {
    const kind = { noul: '예/아니오', choice: '고르기', score: '단계' }[q.type];
    const options = !q.criteria ? [] : Array.isArray(q.criteria) ? q.criteria.map((t, i) => `${i}: ${t}`)
        : Object.entries(q.criteria).map(([o, t]) => `${o === NO ? '(없음)' : `\`${o}\``}: ${t}`);
    return `- **${k}** (${kind}) ${String(q.instructions).replace(/^.*?만 본다\. /, '')}${options.map(o => `\n    - ${o}`).join('')}`;
};
const first = firstQuestions('닉네임 크게', ['닉네임 크게']);
const lines = (qs: Record<string, StyleQuestion>, cut: RegExp) => Object.entries(qs).map(([k, q]) => show(k.replace(cut, ''), q)).join('\n');
console.log(`# AI로 스타일 변경 질문 문장

절마다 모든 질문 앞에 다음 문장이 붙는다.

> ${String(first.c0reset.instructions).match(/^.*?만 본다\./)![0]}

## 1차: 무엇을 말했나 (절마다)

${lines(first, /^c0/)}
`);
// 숫자, 색 코드, 맞추기 보기까지 모두 보이게 셋을 다 말한 문장으로 만든다
const all = '본문이랑 같은 크기 18px #112233';
console.log('## 2차: 1차에서 말한 항목만\n');
for (const p of STYLE_PROPS) console.log(`### ${p}\n\n${lines(detailQuestions(all, [all], [[0, p]]), /^c0.*?_/)}\n`);
console.log(`\`exact\`는 숫자를, \`hex\`는 색 코드를, \`match\`와 \`ref\`는 "같은", "맞춰" 같은 말을 했을 때만 묻는다. 2차에서 묻는 항목은 최대 ${MAX_DETAILS}개다.`);
