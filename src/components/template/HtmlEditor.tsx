import { useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import CodeMirror, { EditorView, type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { html } from '@codemirror/lang-html';
import { linter, type Diagnostic } from '@codemirror/lint';
import { Button, IconButton, Segmented } from '@/ui';
import { DEFAULT_CHZZK_TEMPLATES, type ChzzkTemplates } from '@/render/chzzk-templates';
import type { ChzzkChatKind } from '@/render/chzzk-chat-view';
import { TEMPLATE_KINDS, validateTemplate, type TemplateValidation } from '@/render/template-store';
import i18n from '@/translate/i18n';
import { valueCompletion } from './value-completion';
import s from '../TemplateSetting.module.css';

/** 오류 위치(index)를 사람이 읽는 줄·칸으로. */
function lineCol(src: string, index: number) {
    const before = src.slice(0, index).split('\n');
    return { line: before.length, col: before[before.length - 1].length + 1 };
}

/** 문법 오류 설명. 편집기 linter는 React 밖이라 i18n 인스턴스를 직접 쓴다. */
function errorText(v: Extract<TemplateValidation, { ok: false }>) {
    return i18n.t(`template.errors.${v.code}`, { ...v.params, interpolation: { escapeValue: false } });
}

/**
 * 템플릿 문법 오류를 편집기 안에 밑줄로. 오류 위치의 태그(`{{…}}`) 하나를 덮는다.
 * HTML 자체의 오류는 보지 않는다 — 렌더러가 브라우저 파서로 관대하게 처리한다.
 */
const templateLinter = linter(view => {
    const src = view.state.doc.toString();
    const r = validateTemplate(src);
    if (r.ok) return [];
    const from = Math.min(r.index, src.length);
    const close = src.indexOf('}}', from);
    const to = close >= 0 ? Math.min(close + (src[close + 2] === '}' ? 3 : 2), src.length) : Math.min(from + 1, src.length);
    const d: Diagnostic = { from, to: Math.max(to, from), severity: 'error', message: errorText(r) };
    return [d];
}, { delay: 150 });

const SETUP = { autocompletion: false, foldGutter: false, highlightActiveLine: false };

/** HTML 편집. 저장 전 내용(drafts)은 설정 화면이 들고 있어 닫았다 열어도 남는다 */
export function HtmlEditor({ kind, onKind, drafts, setDrafts, validations, status, dark, canSave, onSave, onClose }: {
    kind: ChzzkChatKind;
    onKind: (k: ChzzkChatKind) => void;
    drafts: ChzzkTemplates;
    setDrafts: (change: (d: ChzzkTemplates) => ChzzkTemplates) => void;
    validations: Record<ChzzkChatKind, TemplateValidation>;
    /** 저장 상태 문구 */
    status: string;
    dark: boolean;
    canSave: boolean;
    onSave: () => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const ref = useRef<ReactCodeMirrorRef>(null);
    const v = validations[kind];
    // 렌더링마다 새로 만들면 CodeMirror가 설정을 다시 넣으면서 조건 틀의 Tab 칸을 잊는다. SETUP도 같은 이유로 밖에 둔다
    const change = useCallback((x: string) => setDrafts(d => ({ ...d, [kind]: x })), [setDrafts, kind]);
    const values = useMemo(() => valueCompletion(kind), [kind]);
    const extensions = useMemo(() => [html(), templateLinter, EditorView.lineWrapping, values.extension], [values]);
    return (
        <div className={s.html}>
            <div className={s.htmlHead}>
                <Segmented size="sm" value={kind} onChange={onKind} label={t('template.edit_html')}
                    options={TEMPLATE_KINDS.map(k => ({ value: k, label: `${t(`template.kinds.${k}`)}${validations[k].ok ? '' : ' ⚠'}` }))} />
                <div className={s.htmlActions}>
                    {/* 누를 때 편집기의 커서와 선택을 잃지 않게 */}
                    <Button size="sm" icon="add" onMouseDown={e => e.preventDefault()}
                        onClick={() => { const view = ref.current?.view; if (view) { view.focus(); values.open(view); } }}>{t('template.insert_value')}</Button>
                    <Button size="sm" variant="primary" onClick={onSave} disabled={!canSave}>{t('template.save')}</Button>
                    <IconButton size="sm" icon="close" label={t('template.close')} onClick={onClose} />
                </div>
            </div>
            <div className={`${s.code} ${v.ok ? '' : s.codeError}`}>
                {/* 종류마다 편집 기록(실행 취소)을 따로 두려고 key로 다시 만든다 */}
                <CodeMirror key={kind} ref={ref} value={drafts[kind]} onChange={change} extensions={extensions}
                    theme={dark ? 'dark' : 'light'} height="100%" basicSetup={SETUP} />
            </div>
            <div className={s.htmlFoot}>
                {v.ok ? <span role="status">{status}</span>
                    : <span role="alert">{t('template.error', { ...lineCol(drafts[kind], v.index), message: errorText(v), interpolation: { escapeValue: false } })}</span>}
                <Button variant="text" size="sm" onClick={() => change(DEFAULT_CHZZK_TEMPLATES[kind])} disabled={drafts[kind] === DEFAULT_CHZZK_TEMPLATES[kind]}>
                    {t('template.style.reset_part')}
                </Button>
            </div>
        </div>
    );
}
