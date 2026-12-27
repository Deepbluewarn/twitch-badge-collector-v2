import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PlatformAdapter } from '@/platform';
import { explainFilterGroup } from '@/filter/evaluate';
import type { BadgeInterface, ChatInfo } from '@/interfaces/chat';
import { MIN_KINDS, type ChatKind, type CompositeFilterElement } from '@/interfaces/filter';
import { kindLabel } from '@/filter/kind-label';
import { toMin } from '@/filter/kind-min';
import { Icon, IconButton, Select, TextInput } from '@/ui';
import BadgeList from './BadgeList';
import { KIND_ICON } from './KindInput';
import { DEFAULT_MARKER_COLOR, FilterChips } from './FilterList';
import s from './FilterTester.module.css';

/**
 * 필터 시험 — 채팅 한 줄(배지·닉네임·내용)을 만들면 지금 필터로 수집되는지 바로 보여 준다.
 * 필터 목록 옆 칸에 열리고, 열려 있는 동안 목록의 각 줄도 결과에 맞춰 칠한다(useFilterTest → FilterList).
 * 판정과 줄마다, 조건마다 결과는 explainFilterGroup(수집 창과 같은 판정)을 읽기만 한다. 실행 버튼 없이 입력할 때마다 바뀐다.
 */

export type Verdict = 'collected' | 'excluded' | 'not_collected';

/** 필터 한 줄의 시험 결과. atoms: 조건별 맞음 여부(꺼진 조건은 빠진다). */
export interface RowTest {
    state: 'include' | 'exclude' | 'partial' | 'miss' | 'inactive';
    atoms: Map<string, boolean>;
}

export interface TestInput {
    nickname: string;
    message: string;
    badges: BadgeInterface[];
    kinds: ChatKind[];
    /** 종류에 딸린 수(후원 금액 등). 비우면 1로 본다 */
    amounts: Partial<Record<ChatKind, string>>;
    /** 채널을 지정한 필터를 시험할 채널. undefined = 그 밖의 채널 */
    channelId?: string;
}

export const EMPTY_TEST: TestInput = { nickname: '', message: '', badges: [], kinds: [], amounts: {} };

/** tabColor: 고른 탭의 색. 수집 창처럼 탭 색이 있으면 필터 색보다 앞선다 */
export function useFilterTest(input: TestInput, rules: CompositeFilterElement[], adapter: PlatformAdapter, tabColor?: string) {
    return useMemo(() => {
        const chat: ChatInfo = {
            badges: input.badges.map(b => adapter.getBadgeIdentity(b.badgeImage.badge_img_url_1x)),
            textContents: [input.message],
            loginName: input.nickname,
            nickName: input.nickname,
            kinds: input.kinds,
            kindAmounts: Object.fromEntries(input.kinds.filter(k => MIN_KINDS.includes(k)).map(k => [k, Number(input.amounts[k] ?? 1)])),
        };
        const { channelId } = input;
        const final = explainFilterGroup(chat, rules, channelId);
        const rows = new Map<string, RowTest>();
        const included: CompositeFilterElement[] = [];
        const excluded: CompositeFilterElement[] = [];
        for (const r of rules) {
            const trace = final.composites.get(r.id)!;
            const atoms = trace.conditions;
            const active = !trace.skip;
            const hit = active && trace.matched;
            // '아님' 조건은 그 값이 없는 거의 모든 채팅에서 참이라, 그것만 맞은 걸 "일부 맞음"으로 띄우면
            // 빈 채팅에서도 강조된다. '맞음' 조건이 하나라도 맞았을 때만 일부 맞음으로 본다.
            const some = r.filters.some(a => a.type === 'include' && atoms.get(a.id));
            const state: RowTest['state'] = !active ? 'inactive' : hit ? (r.filterType === 'exclude' ? 'exclude' : 'include') : some ? 'partial' : 'miss';
            rows.set(r.id, { state, atoms });
            if (state === 'include') included.push(r);
            if (state === 'exclude') excluded.push(r);
        }
        const verdict: Verdict = final.pass ? 'collected' : excluded.length ? 'excluded' : 'not_collected';
        return { verdict, color: (final.pass && tabColor) || final.markerColor || DEFAULT_MARKER_COLOR, included, excluded, rows };
    }, [input, rules, adapter, tabColor]);
}

export type FilterTestResult = ReturnType<typeof useFilterTest>;

const ALL = '__all__';
const VERDICT_ICON: Record<Verdict, string> = { collected: 'check_circle', excluded: 'block', not_collected: 'remove_circle_outline' };

/** 필터 목록 옆 칸. 입력은 위(채팅 한 줄), 결과는 아래. */
export function FilterTesterPanel({ input, onInput, result, rules, adapter, onClose }: {
    input: TestInput;
    onInput: (next: TestInput) => void;
    result: FilterTestResult;
    rules: CompositeFilterElement[];
    adapter: PlatformAdapter;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const [picking, setPicking] = useState(false);
    const messageRef = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
        const el = messageRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [input.message]);
    const set = (patch: Partial<TestInput>) => onInput({ ...input, ...patch });
    const toggleBadge = (b: BadgeInterface) => set({ badges: input.badges.some(x => x.id === b.id) ? input.badges.filter(x => x.id !== b.id) : [...input.badges, b] });

    const toggleKind = (k: ChatKind) => set({ kinds: input.kinds.includes(k) ? input.kinds.filter(x => x !== k) : [...input.kinds, k] });

    // 채널을 지정한 필터가 있을 때만 채널을 고르게 한다.
    const channels = useMemo(() => {
        const m = new Map<string, string>();
        rules.forEach(r => { if (r.filterChannelId) m.set(r.filterChannelId, r.filterChannelName || r.filterChannelId); });
        return [...m].map(([value, label]) => ({ value, label }));
    }, [rules]);

    return (
        <section className={s.panel} aria-label={t('filter_test.title')}>
            <div className={s.head}>
                <h2 className={s.title}><Icon name="science" />{t('filter_test.title')}</h2>
                <IconButton icon="close" size="sm" label={t('common.close')} onClick={onClose} />
            </div>

            {/* 입력 칸도 채팅 한 줄 모양: [배지] 닉네임: 채팅 — 빈칸을 채우듯 */}
            <div className={s.chat}>
                <div className={s.line} onClick={e => { if (e.target === e.currentTarget) messageRef.current?.focus(); }}>
                    {input.badges.map(b => (
                        <button key={b.id} type="button" className={s.badge} onClick={() => toggleBadge(b)} aria-label={`${b.badgeName} ${t('filter_test.remove_badge')}`}>
                            <img src={b.badgeImage.badge_img_url_2x || b.badgeImage.badge_img_url_1x} alt="" />
                        </button>
                    ))}
                    <button type="button" className={`${s.addBadge} ${picking ? s.on : ''}`} onClick={() => setPicking(p => !p)}
                        aria-expanded={picking} aria-label={t('filter_test.badge')}>
                        <Icon name={picking ? 'expand_less' : 'add'} />
                        {input.badges.length === 0 && <span>{t('filter_test.badge')}</span>}
                    </button>
                    <span className={s.nickWrap}>
                        <input className={`${s.blank} ${s.nick}`} value={input.nickname} onChange={e => set({ nickname: e.target.value })}
                            placeholder={t('filter_test.nickname')} aria-label={t('filter_test.nickname')}
                            size={Math.max(input.nickname.length, t('filter_test.nickname').length) + 1} />
                        <span className={s.colon} aria-hidden="true">:</span>
                    </span>
                    {/* 긴 채팅은 실제 채팅처럼 줄이 바뀌게 — 한 줄 입력 대신 높이가 늘어나는 textarea. 줄바꿈은 막는다 */}
                    <textarea ref={messageRef} className={`${s.blank} ${s.message}`} rows={1} value={input.message}
                        onChange={e => set({ message: e.target.value.replace(/\n/g, ' ') })}
                        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                        placeholder={t('filter_test.message')} aria-label={t('filter_test.message')} />
                </div>
                {picking && (
                    <div className={s.picker}>
                        <BadgeList onBadgeSelect={toggleBadge} />
                    </div>
                )}
                <div className={s.kinds} role="group" aria-label={t('filter.type.kind')}>
                    {adapter.chatKinds.map(k => (
                        <button key={k} type="button" className={`${s.kind} ${input.kinds.includes(k) ? s.on : ''}`} aria-pressed={input.kinds.includes(k)} onClick={() => toggleKind(k)}>
                            <Icon name={KIND_ICON[k]} size={16} />{kindLabel(t, k)}
                        </button>
                    ))}
                </div>
                {adapter.chatKinds.filter(k => MIN_KINDS.includes(k) && input.kinds.includes(k)).map(k => (
                    <label key={k} className={s.amount}>
                        <span className={s.label}>{t(`filter_test.amount.${k}`)}</span>
                        <TextInput inputMode="numeric" value={input.amounts[k] ?? ''} onChange={e => set({ amounts: { ...input.amounts, [k]: toMin(e.target.value) } })} />
                    </label>
                ))}
                {channels.length > 0 && (
                    <Select value={input.channelId ?? ALL} onChange={v => set({ channelId: v === ALL ? undefined : v })} aria-label={t('filter_test.channel')}
                        options={[{ value: ALL, label: t('filter_test.other_channel') }, ...channels]} />
                )}
            </div>

            <div className={`${s.result} ${s[result.verdict]}`} role="status" aria-live="polite">
                <div className={s.verdict}>
                    <Icon name={VERDICT_ICON[result.verdict]} className={s.verdictIcon} />
                    <span>{t(`filter_test.${result.verdict}`)}</span>
                    {result.verdict === 'collected' && <span className={s.marker} style={{ background: result.color }} aria-hidden="true" />}
                </div>
                {/* 목록에서도 줄을 칠하지만 다른 페이지에 있을 수 있어 여기에도 둔다 */}
                {result.excluded.length > 0 && <Hits label={t('filter_test.excluded_by')} rows={result.excluded} adapter={adapter} />}
                {result.included.length > 0 && <Hits label={t('filter_test.matched')} rows={result.included} adapter={adapter} />}
            </div>
        </section>
    );
}

function Hits({ label, rows, adapter }: { label: string; rows: CompositeFilterElement[]; adapter: PlatformAdapter }) {
    return (
        <div className={s.hits}>
            <span className={s.label}>{label}</span>
            {rows.map(r => <FilterChips key={r.id} row={r} adapter={adapter} />)}
        </div>
    );
}
