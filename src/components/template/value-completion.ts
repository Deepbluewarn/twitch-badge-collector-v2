import { autocompletion, completionStatus, snippet, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { htmlCompletionSource } from '@codemirror/lang-html';
import { EditorView } from '@uiw/react-codemirror';
import type { ChzzkChatKind } from '@/render/chzzk-chat-view';
import i18n from '@/translate/i18n';

/**
 * HTML 편집기의 값 목록. `{{`를 입력하거나 '값 삽입'을 누르면 커서 자리에 뜬다.
 * 값은 그대로 넣고, 조건은 틀({{#x}}…{{/x}})을 넣어 Tab으로 다음 칸으로 간다.
 * 선택한 코드가 있으면 값은 그 자리를 바꾸고, 조건은 그 코드를 감싼다.
 */
interface Item { n: string; /** 채팅에 표시되는 예시 */ ex?: string; /** 넣을 코드. 없으면 {{n}} */ code?: string }
const BASIC: Item[] = [
    { n: 'nickname', ex: '고양이집사' },
    { n: 'messageHtml', ex: '오늘 방송 재밌다', code: '{{{messageHtml}}}' },
    { n: 'time', ex: '14:05' },
    { n: 'badges', ex: '<img>', code: '{{#badges}}<img class="tbc-chat-badge" src="{{url}}" alt="">{{/badges}}' },
    { n: 'verifiedIconUrl', ex: '<img>', code: '{{#verifiedIconUrl}}<img class="tbc-chat-verified" src="{{verifiedIconUrl}}" alt="">{{/verifiedIconUrl}}' },
    { n: 'message', ex: '{:emoji:}' },
];
const OF_KIND: Record<ChzzkChatKind, Item[]> = {
    chat: [],
    donation: [
        { n: 'donation.amountText', ex: '10,000치즈' }, { n: 'donation.amountNumber', ex: '10,000' }, { n: 'donation.amount', ex: '10000' },
        { n: 'donation.level', ex: '1' }, { n: 'donation.missionText', ex: '노래 한 곡' }, { n: 'donation.partyName', ex: '우리 파티' }, { n: 'donation.streakDays', ex: '3' },
    ],
    subscription: [{ n: 'subscription.month', ex: '12' }, { n: 'subscription.tierName', ex: '팬 구독' }],
    gift: [{ n: 'gift.quantity', ex: '5' }, { n: 'gift.tierName', ex: '팬 구독권' }, { n: 'gift.receiverNickname', ex: '지나가던사람' }],
};
const NICK: Item[] = [
    { n: 'nickStyle', ex: 'style=""', code: 'style="{{nickStyle}}"' },
    { n: 'nickEffect', ex: 'class=""', code: 'class="tbc-chat-nick--{{nickEffect}}"' },
    { n: 'nickColorLight', ex: '#1f8a5b' },
    { n: 'nickColorDark', ex: '#7fd6a8' },
];
const CONDITIONS = ['hasMessage', 'anonymous', 'cleanbot', 'blinded'];
const CONDITIONS_OF_KIND: Record<ChzzkChatKind, string[]> = {
    chat: [], donation: ['donation.mission', 'donation.participation', 'donation.video', 'donation.party'], subscription: [], gift: ['gift.toChannel'],
};
/** 그 종류에서 고를 수 있는 값 이름 전부. TEMPLATE_FIELDS와 맞는지 시험이 본다 */
export const valueNames = (kind: ChzzkChatKind) =>
    [...[...OF_KIND[kind], ...BASIC, ...NICK].map(i => i.n), ...CONDITIONS_OF_KIND[kind], ...CONDITIONS];

export type Branch = 'if' | 'else' | 'ifelse';
/** 조건 틀(CodeMirror snippet 문법). 줄이 비어 있으면 여러 줄로, 줄 중간이면 한 줄로 */
export function conditionFrame(n: string, branch: Branch, body: string, block: boolean): string {
    const part = (mark: string, i: number) => block
        ? `{{${mark}${n}}}\n    ${body.replaceAll('\n', '\n    ')}\${${i}}\n{{/${n}}}`
        : `{{${mark}${n}}}${body}\${${i}}{{/${n}}}`;
    return (branch === 'ifelse' ? [part('#', 1), part('^', 2)] : [part(branch === 'if' ? '#' : '^', 1)]).join(block ? '\n' : '');
}

const QUERY = '[\\w.가-힣ㄱ-ㅎㅏ-ㅣぁ-んァ-ヶ一-龥а-яёіїєґ]*';
const TAG = new RegExp(`\\{\\{[{#^]?${QUERY}$`, 'i');
const TYPED = new RegExp(`^${QUERY}$`, 'i');
const isCode = (s: string) => /^[\w. ]+$/.test(s);

/** 편집기 하나의 값 목록. open은 '값 삽입' 버튼이 부른다 */
export function valueCompletion(kind: ChzzkChatKind) {
    /** {{ 없이 연 목록. pos부터 입력한 글자로 찾고, branch가 있으면 조건을 고를 차례다 */
    let asked: { pos: number; branch?: Branch } | null = null;
    const open = (view: EditorView, branch?: Branch) => {
        // CodeMirror는 선택이 있으면 그 시작을 목록 자리로 본다
        asked = { pos: view.state.selection.main.from, branch };
        startCompletion(view);
    };
    const T = (k: string) => i18n.t(`template.${k}`);
    const nameOf = (n: string) => T(`field_short.${n.replace('.', '_')}`);

    const source = (ctx: CompletionContext): CompletionResult | null => {
        const tag = asked ? null : ctx.matchBefore(TAG);
        const typed = asked && ctx.pos >= asked.pos ? ctx.state.sliceDoc(asked.pos, ctx.pos) : null;
        if (!tag && (typed === null || !TYPED.test(typed))) return null;
        const from = tag?.from ?? asked!.pos;
        const q = (typed ?? tag!.text.replace(/^\{\{[{#^]?/, '')).toLowerCase();
        const branch = asked?.branch ?? (tag?.text[2] === '#' ? 'if' : tag?.text[2] === '^' ? 'else' : undefined);
        // 화면 이름은 어디든, 코드 이름은 낱말의 앞부분만 (if가 verIFied에 걸리지 않게)
        const hit = (...names: string[]) => !q || names.some(n => !isCode(n) ? n.toLowerCase().includes(q)
            : n.replace(/\.|(?=[A-Z])/g, ' ').toLowerCase().split(/\s+/).some((_, i, words) => words.slice(i).join('').startsWith(q.replaceAll('.', ''))));

        /** 바꿀 범위: 선택한 코드, 없으면 입력한 {{부터 자동으로 닫힌 괄호까지 */
        const range = (view: EditorView, start: number, to: number) => {
            const sel = view.state.selection.main;
            if (!sel.empty) return { from: sel.from, to: sel.to, picked: view.state.sliceDoc(sel.from, sel.to) };
            let end = to;
            if (tag) while (end - to < 3 && view.state.sliceDoc(end, end + 1) === '}') end++;
            return { from: start, to: end, picked: '' };
        };
        const put = (code: string) => (view: EditorView, _c: Completion, start: number, to: number) => {
            const r = range(view, start, to);
            view.dispatch({ changes: { from: r.from, to: r.to, insert: code }, selection: { anchor: r.from + code.length }, userEvent: 'input.complete' });
        };
        const putCondition = (n: string, how: Branch) => (view: EditorView, c: Completion, start: number, to: number) => {
            const r = range(view, start, to);
            const { doc } = view.state;
            const block = !doc.sliceString(doc.lineAt(r.from).from, r.from).trim() && !doc.sliceString(r.to, doc.lineAt(r.to).to).trim();
            snippet(conditionFrame(n, how, r.picked, block))(view, c, r.from, r.to);
        };
        /** 틀을 고르면 입력한 {{를 지우고 조건 목록을 이어서 연다. 선택한 코드는 둔다 */
        const askCondition = (how: Branch) => (view: EditorView, _c: Completion, start: number, to: number) => {
            const r = range(view, start, to);
            view.dispatch({ ...(r.picked ? {} : { changes: { from: r.from, to: r.to } }), userEvent: 'input.complete' });
            setTimeout(() => open(view, how));
        };

        const values = (list: Item[], group: string, rank: number): Completion[] => list.filter(i => hit(nameOf(i.n), i.n))
            .map((i, k) => ({ label: nameOf(i.n), detail: i.ex, section: { name: T(`field_groups.${group}`), rank }, boost: -k, apply: put(i.code ?? `{{${i.n}}}`) }));
        const conditions = (how: Branch, section: string): Completion[] => [...CONDITIONS_OF_KIND[kind], ...CONDITIONS].filter(n => hit(nameOf(n), n))
            .map((n, k) => ({ label: nameOf(n), section: { name: section, rank: 2 }, boost: -10 - k, apply: putCondition(n, how) }));
        const cond = T('field_groups.condition');
        if (branch) return { from, filter: false, options: conditions(branch, { if: cond, else: T('if_not'), ifelse: T('if_else') }[branch]) };
        const frames: Completion[] = [
            { label: T('if'), detail: 'if', section: { name: cond, rank: 2 }, boost: 0, apply: askCondition('if') },
            { label: T('if_else'), detail: 'if else', section: { name: cond, rank: 2 }, boost: -1, apply: askCondition('ifelse') },
        ].filter(f => hit(f.label, f.detail));
        return {
            from, filter: false,
            options: [...values(OF_KIND[kind], kind, 0), ...values(BASIC, 'basic', 1), ...frames, ...(q ? conditions('if', cond) : []), ...values(NICK, 'nick', 3)],
        };
    };

    return {
        open, source,
        extension: [
            // 고르거나 닫으면 끝. 닫은 뒤 이어서 입력할 때 다시 뜨지 않게
            EditorView.updateListener.of(u => { if (completionStatus(u.startState) === 'active' && completionStatus(u.state) === null) asked = null; }),
            autocompletion({ icons: false, override: [source, ctx => asked || ctx.matchBefore(/\{\{[^}]*$/) ? null : htmlCompletionSource(ctx)] }),
        ],
    };
}
