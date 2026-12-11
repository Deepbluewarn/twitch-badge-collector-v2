/**
 * 새 필터 추가 화면 맨 위 'AI로 만들기'(#53 영역 5, 실험 기능). 문장을 Jev로 필터 초안으로 바꿔 아래 폼을 채운다.
 * AI는 입력을 덜어 줄 뿐이라 채운 칸은 보라로 표시되고, 사용자가 확인한 뒤 추가한다.
 * 호출과 한도는 src/filter/jev/client.ts, 질문 순서는 plan.ts.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Icon, Tag, TextInput, Tooltip } from '@/ui';
import { useConfirm } from '@/ui/useConfirm';
import type { FilterDraft } from '@/filter/ai-json';
import type { CollectTab } from '@/filter/tabs';
import { contextOf, planRequest, type Hint } from '@/filter/jev/plan';
import { MAX_REQUEST } from '@/filter/jev/questions';
import {
    FILTER_JEV_KEY, JEV_KEY_URL, JEV_ORIGINS, JevError, directAsk, getJevState, relayAsk, remainingNow, updateJevState, type JevFailure, type JevState,
} from '@/filter/jev/client';
import { useAiContext } from './FilterEntryActions';
import { markUsage } from '@/telemetry/usage-mark';
import s from './JevCard.module.css';

export function JevCard({ tabs, onResult, footer }: { tabs: CollectTab[]; onResult: (drafts: FilterDraft[], channel?: string) => void; footer?: React.ReactNode }) {
    const { t, i18n } = useTranslation();
    const aiContext = useAiContext(tabs);
    const [st, setSt] = useState<JevState | null>(null);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [messages, setMessages] = useState<(Exclude<JevFailure, 'limit'> | 'unclear' | `hint_${Hint}`)[]>([]);
    const [tip, setTip] = useState(false);
    /** hint_tab에 넣을 없는 탭 이름 */
    const [tabName, setTabName] = useState('');
    /** hint_term에 넣을 값 */
    const [term, setTerm] = useState('');
    const [keyOpen, setKeyOpen] = useState(false);
    const [now, setNow] = useState(Date.now());
    const [confirm, confirmDialog] = useConfirm();
    const inputRef = useRef<HTMLInputElement>(null);
    // 따옴표로 감싼 뒤 고른 범위. 값이 바뀌어 다시 그리면 커서가 끝으로 가므로 그린 뒤에 되돌린다
    const keepSelection = useRef<[number, number] | null>(null);
    useLayoutEffect(() => {
        if (keepSelection.current) inputRef.current?.setSelectionRange(...keepSelection.current);
        keepSelection.current = null;
    }, [text]);
    useEffect(() => {
        getJevState().then(setSt);
        const onChange = (changes: Record<string, unknown>, area: string) => {
            if (area === 'local' && FILTER_JEV_KEY in changes) getJevState().then(setSt);
        };
        browser.storage.onChanged.addListener(onChange);
        return () => browser.storage.onChanged.removeListener(onChange);
    }, []);

    const ownKey = !!st?.apiKey;
    const quota = ownKey ? {} : st?.quota ?? {};
    const cooldown = quota.cooldownUntil && quota.cooldownUntil > now ? Math.ceil((quota.cooldownUntil - now) / 1000) : 0;
    const limit = quota.limit && quota.limit.resetAt > now ? quota.limit : null;
    const remaining = remainingNow(quota, now);
    // 쿨타임 카운트다운, 한도가 풀리는 시각을 지나면 다시 그린다
    useEffect(() => {
        if (!cooldown && !limit) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [!!cooldown, !!limit]);
    if (!st) return null;

    const run = async () => {
        const request = text.trim();
        if (!request || busy || cooldown || limit) return;
        if (!st.noticeSeen) {
            const ok = await confirm({
                title: t('jev_filter.title'),
                message: t('jev_filter.notice'),
                confirmLabel: t('jev_filter.notice_ok'), cancelLabel: t('common.cancel'),
            });
            if (!ok) return;
            await updateJevState(x => ({ ...x, noticeSeen: true }));
        }
        setBusy(true);
        markUsage('jevMake');
        setMessages([]);
        setTip(false);
        try {
            const ai = await aiContext();
            const input = { request, platform: ai.platform, badges: ai.badges, kinds: ai.kinds, tabs, defaultTabName: ai.defaultTabName };
            const ctx = contextOf(input);
            const ask = st.apiKey ? directAsk(ctx, st.apiKey)
                : relayAsk(ctx, ai.platform, q => updateJevState(x => ({ ...x, quota: q })));
            const { drafts, hints, channel, guessed, missingTab, term } = await planRequest(input, ask);
            setTabName(missingTab ?? '');
            setTerm(term ?? '');
            // 만들지 않았어도 알린다. 이전 결과가 폼에 남으면 이번 문장으로 만든 것처럼 보인다
            onResult(drafts, channel);
            setMessages(hints.length ? hints.map(h => `hint_${h}` as const) : drafts.length ? [] : ['unclear']);
            // 조건을 못 찾은 것도 따옴표 없이 쓴 값 때문일 때가 많다("안녕 채팅 빼")
            setTip(!!guessed || (!hints.length && !drafts.length));
        } catch (e) {
            if (e instanceof JevError) {
                if (e.reason === 'limit') await updateJevState(x => ({ ...x, quota: { ...x.quota, ...e.quota } }));
                else setMessages([e.reason]);
            } else {
                console.warn('[tbcv2] jev failed', e);
                setMessages(['failed']);
            }
        } finally {
            setBusy(false);
            setNow(Date.now());
        }
    };

    // 글자를 고른 채 따옴표를 누르면 고른 부분을 감싼다. 키워드와 닉네임은 따옴표 안 값만 쓰므로
    const wrapQuote = (e: React.KeyboardEvent<HTMLInputElement>) => {
        const el = e.currentTarget;
        const [from, to] = [el.selectionStart ?? 0, el.selectionEnd ?? 0];
        if ((e.key !== '"' && e.key !== "'") || from === to || e.nativeEvent.isComposing) return false;
        e.preventDefault();
        setText(text.slice(0, from) + e.key + text.slice(from, to) + e.key + text.slice(to));
        keepSelection.current = [from + 1, to + 1];
        return true;
    };

    const resetAt = limit && new Date(limit.resetAt).toLocaleTimeString(i18n.language, { hour: 'numeric', minute: '2-digit' });
    return (
        <Card className={s.card}>
            <div className={s.head}>
                <span className={s.title}>{t('jev_filter.title')}</span>
                <Tag tone="yellow">{t('jev_filter.experimental')}</Tag>
                <button type="button" className={s.keyToggle} aria-expanded={keyOpen} onClick={() => setKeyOpen(o => !o)}>
                    <Icon name="key" size={16} />{t('jev_filter.key')}
                </button>
            </div>
            <div className={s.row}>
                <TextInput ref={inputRef} value={text} maxLength={MAX_REQUEST} placeholder={t('jev_filter.placeholder')} disabled={!!limit}
                    onChange={e => setText(e.target.value)}
                    onKeyDown={e => { if (wrapQuote(e)) return; if (e.key === 'Enter' && !e.nativeEvent.isComposing) run(); }} />
                <Button variant="primary" icon={busy || cooldown ? 'hourglass_top' : 'auto_awesome'} disabled={busy || !!cooldown || !!limit || !text.trim()} onClick={run}>
                    {busy ? t('jev_filter.making') : cooldown ? t('jev_filter.seconds', { n: cooldown }) : t('jev_filter.make')}
                </Button>
            </div>
            <div className={s.foot}>
                <span>{t('jev_filter.note')}</span>
                {/* 남은 횟수 옆 ⓘ: 실험 기능이라 한도가 있다는 안내. 처음 쓰기 전(남은 횟수 모름)에도 ⓘ는 둔다. 내 키는 한도가 없어 없다 */}
                {!ownKey && !limit && (
                    <Tooltip content={t('jev_filter.limit_reason')}>
                        <span tabIndex={0} className={s.quotaInfo} aria-label={remaining == null ? t('jev_filter.limit_reason') : undefined}>
                            {remaining != null && t('jev_filter.remaining', { n: remaining })}<Icon name="info" size={14} />
                        </span>
                    </Tooltip>
                )}
            </div>
            {/* 따옴표 없이 고른 값은 틀릴 수 있다. 경고가 아니라 넌지시 */}
            {tip && <p className={s.tip}>{t('jev_filter.tip')}</p>}
            {messages.map(m => (
                <div key={m} className={s.message}><Icon name="warning" size={18} /><span>{t(`jev_filter.${m}`, { name: tabName, value: term, interpolation: { escapeValue: false } })}</span></div>
            ))}
            {limit && (
                <div className={s.limit}>
                    <Icon name="error" size={18} />
                    <span className={s.limitText}>{t(`jev_filter.${limit.kind}_limit`, { time: resetAt })} {t('jev_filter.limit_key')}</span>
                    {!keyOpen && <Button size="sm" icon="key" onClick={() => setKeyOpen(true)}>{t('jev_filter.limit_key_button')}</Button>}
                </div>
            )}
            {keyOpen && <KeyInput saved={st.apiKey} />}
            {footer}
            {confirmDialog}
        </Card>
    );
}

/**
 * 내 키. 저장을 눌러야 들어간다. Jev API 권한(선택 권한)은 사용자 동작 안에서만 물을 수 있어서 버튼으로.
 * 비우고 저장하면 다시 중계 서버를 쓴다.
 */
function KeyInput({ saved }: { saved: string }) {
    const { t } = useTranslation();
    const [draft, setDraft] = useState(saved);
    useEffect(() => setDraft(saved), [saved]);
    const save = async () => {
        const apiKey = draft.trim();
        if (apiKey && !await browser.permissions.request({ origins: JEV_ORIGINS }).catch(() => false)) return;
        await updateJevState(x => ({ ...x, apiKey }));
    };
    return (
        <div className={s.key}>
            <TextInput size="sm" type="password" value={draft} placeholder="sk-..." autoComplete="off" aria-label={t('jev_filter.key')}
                onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
            <Button size="sm" disabled={draft.trim() === saved} onClick={save}>{t('common.save')}</Button>
            <Button size="sm" variant="text" icon="open_in_new" onClick={() => window.open(JEV_KEY_URL)}>{t('jev_filter.get_key')}</Button>
        </div>
    );
}
