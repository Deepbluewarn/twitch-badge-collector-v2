/**
 * 새 필터 추가 화면 맨 위 'AI로 만들기'(#53 영역 5, 실험 기능). 문장을 Jev로 필터 초안으로 바꿔 아래 폼을 채운다.
 * AI는 입력을 덜어 줄 뿐이라 채운 칸은 보라로 표시되고, 사용자가 확인한 뒤 추가한다.
 * 호출과 한도는 src/filter/jev/client.ts, 질문 순서는 plan.ts.
 * 지우기 요청이면 지울 필터를 체크 목록으로 보여 주고, 누르면 지운다(필터 기록에 요청 문장으로 남는다. notes #79).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Button, Card, Icon, Tag, TextInput, Tooltip } from '@/ui';
import { useConfirm } from '@/ui/useConfirm';
import type { FilterDraft } from '@/filter/ai-json';
import { tabIdOf, type CollectTab } from '@/filter/tabs';
import { CUT, type ChangeOp, type Hint } from '@/filter/jev/plan';
import type { CompositeFilterElement } from '@/interfaces/filter';
import { makeFilters } from '@/filter/jev/make';
import { MAX_REQUEST } from '@/filter/jev/questions';
import {
    FILTER_JEV_KEY, JEV_KEY_URL, JEV_ORIGINS, getJevState, remainingNow, updateJevState, type JevFailure, type JevState,
} from '@/filter/jev/client';
import { useAiContext } from './FilterEntryActions';
import { markUsage } from '@/telemetry/usage-mark';
import { useFilterGroupContext } from '@/context/FilterGroup';
import { TabEditDialog } from '../collect-tabs/TabEditDialog';
import { FilterSentence } from './FilterSentence';
import { useAlertContext } from '@/context/Alert';
import list from './FilterList.module.css';
import s from './JevCard.module.css';

/** 문장 안의 바깥 링크. 새 탭으로 */
function ExternalLink({ href, children }: { href: string; children?: React.ReactNode }) {
    return <a className={s.siteLink} href={href} target="_blank" rel="noreferrer">{children}</a>;
}

/** 안내 문장 안의 링크. Trans가 빈 <button />에는 글자를 넣지 않아 children을 받는 컴포넌트로 감싼다 */
function InlineLink({ onClick, children }: { onClick: () => void; children?: React.ReactNode }) {
    return <button type="button" className={s.inlineLink} onClick={onClick}>{children}</button>;
}

/** 기존 필터에 할 일마다 실행 버튼 아이콘 */
const CHANGE_ICON: Record<ChangeOp, string> = { remove: 'delete', sleep: 'block', include: 'check', exclude: 'remove', move: 'drive_file_move' };

export function JevCard({ tabs, onResult }: {
    tabs: CollectTab[];
    /** makeId: 중계 서버로 만든 결과일 때 이용 기록의 만들기 번호(filter/jev/events.ts) */
    onResult: (drafts: FilterDraft[], channel?: string, makeId?: string) => void;
}) {
    const { t, i18n } = useTranslation();
    const aiContext = useAiContext(tabs);
    const [st, setSt] = useState<JevState | null>(null);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [messages, setMessages] = useState<(Exclude<JevFailure, 'limit'> | 'unclear' | `hint_${Hint}`)[]>([]);
    const [tip, setTip] = useState(false);
    /** hint_tab에 넣을 없는 탭 이름 */
    const [tabName, setTabName] = useState('');
    // 없는 탭을 말했으면 안내의 링크로 그 이름을 채운 탭 추가 창을 띄운다. 만들기는 횟수를 써서 다시 누르게 둔다
    const { run: runFilter, filterGroup } = useFilterGroupContext();
    const { addAlert } = useAlertContext();
    /** 기존 필터를 지우거나 바꾸는 요청의 후보와 할 일 */
    const [removals, setRemovals] = useState<{ filter: CompositeFilterElement; checked: boolean }[]>([]);
    const [change, setChange] = useState<{ op: ChangeOp; moveTo?: string }>({ op: 'remove' });
    const apply = () => {
        const picked = removals.filter(r => r.checked).map(r => r.filter.id);
        const ids = new Set(picked);
        const { op, moveTo } = change;
        if (op === 'remove' || op === 'move') {
            const r = runFilter(op === 'remove' ? { type: 'delete', ids } : { type: 'move', ids, to: moveTo! });
            if (!r.ok) return;
        } else {
            for (const id of picked) runFilter({ type: 'patch', id, patch: { filterType: op } });
        }
        addAlert({ serverity: 'success', message: t(op === 'remove' ? 'jev_filter.removed' : 'jev_filter.changed', { count: picked.length }) });
        setRemovals([]);
    };
    const [tabDialog, setTabDialog] = useState(false);
    const addTab = ({ name, color }: { name: string; color?: string }) => {
        runFilter({ type: 'saveTab', tab: { id: crypto.randomUUID(), name, color } });
        setMessages(list => list.filter(m => m !== 'hint_tab'));
    };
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
        setRemovals([]);
        try {
            // 고르는 Jev, 한도 저장, 이용 기록 규칙은 src/filter/jev/make.ts
            const r = await makeFilters(request, st.apiKey, tabs, aiContext, {}, filterGroup);
            if (!r.ok) {
                // 한도는 저장된 한도로 화면이 막는다
                if (r.failure !== 'limit') setMessages([r.failure]);
                return;
            }
            const { drafts, hints, channel, guessed, missingTab, term, removals: found, change: op, moveTo } = r.plan;
            if (found?.length) {
                setChange({ op: op ?? 'remove', moveTo });
                const byId = new Map(filterGroup.map(f => [f.id, f]));
                setRemovals(found.flatMap(x => { const filter = byId.get(x.id); return filter ? [{ filter, checked: x.p >= CUT.target }] : []; }));
                onResult([], undefined, r.makeId);
                return;
            }
            setTabName(missingTab ?? '');
            setTerm(term ?? '');
            // 만들지 않았어도 알린다. 이전 결과가 폼에 남으면 이번 문장으로 만든 것처럼 보인다
            onResult(drafts, channel, r.makeId);
            setMessages(hints.length ? hints.map(h => `hint_${h}` as const) : drafts.length ? [] : ['unclear']);
            // 조건을 못 찾은 것도 따옴표 없이 쓴 값 때문일 때가 많다("안녕 채팅 빼")
            setTip(!!guessed || (!hints.length && !drafts.length));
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
                <span><Trans i18nKey="jev_filter.note" components={{ site: <ExternalLink href="https://typesafe.ai" /> }} /></span>
                {/* 남은 횟수 옆 ⓘ: 실험 기능이라 한도가 있다는 안내. 처음 쓰기 전(남은 횟수 모름)에도 ⓘ는 둔다. 내 키는 한도가 없어 없다 */}
                {!ownKey && !limit && (
                    <Tooltip content={t('jev_filter.limit_reason')}>
                        <span tabIndex={0} className={s.quotaInfo} aria-label={remaining == null ? t('jev_filter.limit_reason') : undefined}>
                            {remaining != null && t('jev_filter.remaining', { n: remaining })}<Icon name="info" size={14} />
                        </span>
                    </Tooltip>
                )}
            </div>
            {/* 따옴표 없이 고른 값은 틀릴 수 있다. 옅은 글자로는 지나쳐서(12-16) 본문 색에 아이콘을 붙인다.
                아무것도 못 만들었으면 따옴표가 고칠 방법이라 경고 문장에 이어 붙인다 */}
            {removals.length > 0 && (
                <div className={s.removals}>
                    <span className={s.removalsTitle}>{change.op === 'remove' ? t('jev_filter.remove_title')
                        : change.op === 'move' ? t('jev_filter.move_title', { tab: tabs.find(x => x.id === change.moveTo)?.name || t('collect_tab.default_name') })
                        : t('jev_filter.change_title')}</span>
                    {removals.map((r, i) => (
                        <label key={r.filter.id} className={s.removal}>
                            <input type="checkbox" className={list.check} checked={r.checked}
                                onChange={e => setRemovals(rows => rows.map((x, k) => k === i ? { ...x, checked: e.target.checked } : x))} />
                            <FilterSentence item={{ type: r.filter.filterType, rows: r.filter.filters }} platform={r.filter.platform}
                                channel={r.filter.filterChannelId ? { id: r.filter.filterChannelId, name: r.filter.filterChannelName ?? '', image: r.filter.filterChannelImage } : undefined} />
                            {tabs.length > 1 && <Tag>{tabs.find(x => x.id === tabIdOf(r.filter, tabs))?.name || t('collect_tab.default_name')}</Tag>}
                        </label>
                    ))}
                    <div>
                        <Button size="sm" icon={CHANGE_ICON[change.op]} disabled={!removals.some(r => r.checked)} onClick={apply}>
                            {t(change.op === 'remove' ? 'jev_filter.remove_button' : `jev_filter.change_button_${change.op}`, { count: removals.filter(r => r.checked).length })}
                        </Button>
                    </div>
                </div>
            )}
            {tip && !messages.includes('unclear') && <p className={s.tip}><Icon name="lightbulb" size={16} /><span>{t('jev_filter.tip')}</span></p>}
            {messages.map(m => (
                <div key={m} className={s.message}><Icon name="warning" size={18} /><span>{m === 'hint_tab'
                    ? <Trans i18nKey="jev_filter.hint_tab" values={{ name: tabName }} shouldUnescape
                        components={{ btn: <InlineLink onClick={() => setTabDialog(true)} /> }} />
                    : t(`jev_filter.${m}`, { name: tabName, value: term, interpolation: { escapeValue: false } })}
                    {m === 'unclear' && tip && <span className={s.fix}>{t('jev_filter.tip')}</span>}</span></div>
            ))}
            {limit && (
                <div className={s.limit}>
                    <Icon name="error" size={18} />
                    <span className={s.limitText}>{t(`jev_filter.${limit.kind}_limit`, { time: resetAt })} {t('jev_filter.limit_key')}</span>
                    {!keyOpen && <Button size="sm" icon="key" onClick={() => setKeyOpen(true)}>{t('jev_filter.limit_key_button')}</Button>}
                </div>
            )}
            {keyOpen && <KeyInput saved={st.apiKey} />}
            {confirmDialog}
            <TabEditDialog open={tabDialog} initialName={tabName} onClose={() => setTabDialog(false)} onSave={addTab} />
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
