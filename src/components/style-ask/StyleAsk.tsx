import { useEffect, useId, useRef, useState } from 'react';
import { FILTER_JEV_KEY, getJevState, type JevState } from '@/filter/jev/client';
import { STYLE_ASK_MESSAGE, STYLE_EXAMPLES, STYLE_HISTORY_KEY, STYLE_UNDO_MESSAGE, localAction, type StyleAskResult, type StyleExample, type StyleUndoResult } from '@/render/jev/message';
import { markUsage } from '@/telemetry/usage-mark';
import './StyleAsk.css';

/** 전송 안내를 확인했는지. 필터의 안내와 보내는 내용이 달라 따로 둔다 */
const NOTICE_KEY = 'styleJevNotice';
const MAX_LENGTH = 200;

const FAIL: Record<Exclude<Extract<StyleAskResult, { ok: false }>['why'], 'limit'>, string> = {
    html: 'styleAskHtml', same: 'styleAskSame', unclear: 'styleAskUnclear', cannot: 'styleAskCannot', long: 'styleAskLong', bad_key: 'styleAskBadKey', failed: 'styleAskFailed',
};

/**
 * 'AI로 스타일 변경' 입력(notes #74, 실험 기능). 설정, 팝업, 수집 창이 같은 것을 쓴다.
 * 요청과 저장은 백그라운드가 한다(src/render/jev/run.ts). 결과는 저장된 스타일을 따라 수집 창에 바로 나타난다.
 * 수집 창에도 들어가므로 문구는 _locales, 색은 놓인 곳의 글자색을 따른다.
 */
export function StyleAsk({ autoFocus, onClose, keepTemplate }: {
    autoFocus?: boolean; onClose?: () => void;
    /** 설정 화면에 저장하지 않은 HTML이 있다. 배치처럼 HTML을 바꾸는 요청은 받지 않는다 */
    keepTemplate?: boolean;
}) {
    const msg = (k: string, sub?: string) => browser.i18n.getMessage(k as any, sub as any);
    const titleId = useId();
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [asking, setAsking] = useState(false);
    const [note, setNote] = useState('');
    const [canUndo, setCanUndo] = useState(false);
    const [st, setSt] = useState<JevState | null>(null);
    const [now, setNow] = useState(Date.now());

    useEffect(() => {
        const readHistory = () => browser.storage.local.get(STYLE_HISTORY_KEY).then(v => setCanUndo(Array.isArray(v[STYLE_HISTORY_KEY]) && v[STYLE_HISTORY_KEY].length > 0));
        getJevState().then(setSt);
        readHistory();
        const on = (changes: Record<string, unknown>) => {
            if (FILTER_JEV_KEY in changes) { setNow(Date.now()); getJevState().then(setSt); }
            if (STYLE_HISTORY_KEY in changes) readHistory();
        };
        browser.storage.local.onChanged.addListener(on);
        return () => browser.storage.local.onChanged.removeListener(on);
    }, []);

    const quota = st && !st.apiKey ? st.styleQuota : {};
    const cooldown = quota.cooldownUntil && quota.cooldownUntil > now ? Math.ceil((quota.cooldownUntil - now) / 1000) : 0;
    const limit = quota.limit && quota.limit.resetAt > now ? quota.limit : null;
    const waiting = !!cooldown || !!limit;
    useEffect(() => {
        if (!waiting) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [waiting]);

    const inputRef = useRef<HTMLInputElement>(null);
    const send = async (example?: StyleExample) => {
        setAsking(false);
        setBusy(true);
        setNote('');
        markUsage('styleAsk');
        const r = await browser.runtime.sendMessage({ type: STYLE_ASK_MESSAGE, ...(example ? { example } : { text: text.trim() }), ...(keepTemplate ? { keepTemplate } : {}) })
            .catch(() => null) as StyleAskResult | null ?? { ok: false, why: 'failed' } as const;
        setBusy(false);
        setNow(Date.now());
        if (r.ok) {
            if (!example) setText('');
            // 하나씩 이어서 말하기 쉽게
            inputRef.current?.focus();
            setNote(msg(r.undone ? 'styleAskUndone' : 'styleAskDone'));
        } else if (r.why !== 'limit') setNote(msg(FAIL[r.why]));
    };
    const submit = async () => {
        if (!text.trim() || busy) return;
        // 보내지 않는 말(되돌리기, 전부 초기화)은 안내도 쿨타임도 없다
        if (localAction(text)) return send();
        if (waiting) return;
        if ((await browser.storage.local.get(NOTICE_KEY))[NOTICE_KEY] === true) return send();
        setAsking(true);
    };
    const agree = async () => {
        await browser.storage.local.set({ [NOTICE_KEY]: true });
        await send();
    };
    const undo = async () => {
        const r = await browser.runtime.sendMessage({ type: STYLE_UNDO_MESSAGE }).catch(() => null) as StyleUndoResult | null;
        setNote(msg(r?.ok ? 'styleAskUndone' : 'styleAskUndoStale'));
    };

    const time = limit && new Date(limit.resetAt).toLocaleTimeString(browser.i18n.getUILanguage(), { hour: 'numeric', minute: '2-digit' });
    const status = limit ? msg('styleAskLimit', time!) : note;
    return (
        <section className="tbcv2-ask" aria-labelledby={titleId}
            onKeyDown={e => {
                // 치지직 단축키(전체 화면, 음소거 등)가 입력한 글자에 반응하지 않게
                e.stopPropagation();
                if (e.key === 'Escape' && onClose && !e.nativeEvent.isComposing) onClose();
            }}>
            <div className="tbcv2-ask-head">
                <strong id={titleId}>{msg('styleAskTitle')}</strong>
                <span className="tbcv2-ask-tag">{msg('styleAskExperimental')}</span>
                {onClose && <button type="button" className="tbcv2-ask-close" aria-label={msg('close')} onClick={onClose}>×</button>}
            </div>
            <div className="tbcv2-ask-row">
                <input ref={inputRef} value={text} maxLength={MAX_LENGTH} autoFocus={autoFocus} disabled={!!limit} aria-label={msg('styleAskTitle')}
                    placeholder={msg('styleAskPlaceholder')}
                    onChange={e => { setText(e.target.value); setAsking(false); }}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit(); }} />
                <button type="button" className="tbcv2-ask-run" disabled={busy || (waiting && !localAction(text)) || !text.trim()} onClick={submit}>
                    {msg(busy ? 'styleAskRunning' : 'styleAskRun')}{cooldown ? ` (${cooldown})` : ''}
                </button>
            </div>
            <div className="tbcv2-ask-examples">
                {STYLE_EXAMPLES.map(x => (
                    <button key={x} type="button" disabled={busy} onClick={() => { setAsking(false); void send(x); }}>{msg(`styleAskEx_${x}`)}</button>
                ))}
            </div>
            {asking && (
                <div className="tbcv2-ask-note">
                    <span>{msg('styleAskNotice')}</span>
                    <button type="button" className="tbcv2-ask-link" onClick={agree}>{msg('styleAskNoticeOk')}</button>
                </div>
            )}
            <div className="tbcv2-ask-note" hidden={!status && !canUndo}>
                <span role="status">{status}</span>
                {canUndo && <button type="button" className="tbcv2-ask-link" onClick={undo}>{msg('styleAskUndo')}</button>}
            </div>
        </section>
    );
}
