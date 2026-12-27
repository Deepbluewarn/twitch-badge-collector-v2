// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { CompletionContext, currentCompletions, nextSnippetField, startCompletion } from '@codemirror/autocomplete';
import { EditorState, EditorView } from '@uiw/react-codemirror';
import { TEMPLATE_KINDS, validateTemplate } from '@/render/template-store';
import { TEMPLATE_FIELDS } from '@/render/template-samples';
import type { ChzzkChatKind } from '@/render/chzzk-chat-view';
import i18n from '@/translate/i18n';
import { conditionFrame, valueCompletion, valueNames } from './value-completion';

await i18n.changeLanguage('ko');
let view: EditorView | undefined;
afterEach(() => view?.destroy());
const edit = (doc: string, kind: ChzzkChatKind = 'chat', from = doc.length, to = from) => {
    const values = valueCompletion(kind);
    view = new EditorView({ parent: document.body, state: EditorState.create({ doc, selection: { anchor: from, head: to }, extensions: values.extension }) });
    return { values, view };
};
const list = (doc: string, kind: ChzzkChatKind = 'chat') => {
    const state = EditorState.create({ doc });
    return valueCompletion(kind).source(new CompletionContext(state, doc.length, false))?.options.map(o => o.label) ?? null;
};
const wait = (label: string) => expect.poll(() => currentCompletions(view!.state).map(o => o.label)).toContain(label);
const choose = async (label: string) => {
    await wait(label);
    const o = currentCompletions(view!.state).find(x => x.label === label)!;
    const head = view!.state.selection.main.head;
    const at = view!.state.sliceDoc(0, head).match(/\{\{[^{}]*$/)?.index ?? head;
    (o.apply as (v: EditorView, c: typeof o, f: number, t: number) => void)(view!, o, at, head);
};

describe('HTML 편집기의 값 목록', () => {
    it('사용할 수 있는 값이 모두 있고, 이름이 번역돼 있다', () => {
        for (const kind of TEMPLATE_KINDS) {
            const names = valueNames(kind);
            expect([...names].sort()).toEqual(TEMPLATE_FIELDS.filter(f => !f.kinds || f.kinds.includes(kind)).map(f => f.name).sort());
            for (const n of names) expect(i18n.exists(`template.field_short.${n.replace('.', '_')}`), n).toBe(true);
        }
    });
    it('{{ 뒤에서만 뜨고, 편집하는 종류의 값이 먼저 온다', () => {
        expect(list('<b>')).toBeNull();
        expect(list('{{nickname}} ')).toBeNull();
        expect(list('{{', 'donation')![0]).toBe('후원 금액');
        expect(list('{{')![0]).toBe('닉네임');
    });
    it('화면 이름과 코드 이름으로 찾는다', () => {
        expect(list('{{닉네')).toEqual(['닉네임', '닉네임 색상', '닉네임 효과']);
        expect(list('{{amount', 'donation')).toEqual(['후원 금액', '후원 금액 (단위 없음)', '금액 숫자']);
        // verIFied는 걸리지 않는다
        expect(list('{{if')).toEqual(['조건', '조건 분기']);
        expect(list('{{운영')).toEqual(['운영자가 가렸을 때']);
        expect(list('{{#')).toEqual(list('{{^'));
    });
    it('고르면 입력한 {{와 자동으로 닫힌 괄호까지 바꾼다', async () => {
        const { view } = edit('<b>{{}}</b>', 'chat', 5);
        startCompletion(view);
        await choose('본문');
        expect(view.state.doc.toString()).toBe('<b>{{{messageHtml}}}</b>');
    });
    it('조건 분기: 조건을 이어서 고르면 두 칸이 들어가고 다음 칸으로 옮긴다', async () => {
        const { view } = edit('{{');
        startCompletion(view);
        await choose('조건 분기');
        await choose('운영자가 가렸을 때');
        expect(view.state.doc.toString()).toBe('{{#blinded}}\n    \n{{/blinded}}\n{{^blinded}}\n    \n{{/blinded}}');
        const first = view.state.selection.main.head;
        nextSnippetField(view);
        expect(view.state.doc.lineAt(first).number).toBe(2);
        expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(5);
    });
    it('선택한 코드는 두 칸에 모두 들어간다', async () => {
        const body = '<span>{{{messageHtml}}}</span>';
        const { values, view } = edit(body, 'chat', 0, body.length);
        values.open(view);
        await choose('조건 분기');
        await choose('익명일 때');
        expect(view.state.doc.toString()).toBe(`{{#anonymous}}\n    ${body}\n{{/anonymous}}\n{{^anonymous}}\n    ${body}\n{{/anonymous}}`);
        expect(validateTemplate(view.state.doc.toString()).ok).toBe(true);
    });
    it('줄 중간에서는 한 줄로 넣는다', () => {
        expect(conditionFrame('x', 'ifelse', 'a', false)).toBe('{{#x}}a${1}{{/x}}{{^x}}a${2}{{/x}}');
        expect(conditionFrame('x', 'else', '', false)).toBe('{{^x}}${1}{{/x}}');
    });
});
