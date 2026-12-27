/**
 * AI로 채운 필터를 새 필터 추가 화면에서 다룬다(#53 영역 5).
 *  - 필터가 여럿이면 번호 칩으로 오가며 하나씩 폼에 띄우고, 추가는 한 번에 한다.
 *  - AI가 채운 칸은 보라 테두리. 사용자가 고친 칸은 표시가 빠진다. 남은 개수를 한 줄로 적는다.
 */
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { AtomicFilterElement, FilterType } from '@/interfaces/filter';
import type { FilterDraft } from '@/filter/ai-json';
import type { CollectTab } from '@/filter/tabs';
import { Card } from '@/ui';
import { TabDot, tabName } from '../collect-tabs/CollectTabParts';
import { kindChipLabel } from '@/filter/kind-label';
import { badgeShortName } from '@/filter/badge-name';
import s from './AiDrafts.module.css';

const without = <T,>(set: Set<T>, v: T) => {
    if (!set.has(v)) return set;
    const next = new Set(set);
    next.delete(v);
    return next;
};

/** 대화상자가 드는 초안 상태. 폼(FilterInputFormList)은 초안이 있을 때 수집/제외와 메모를 여기서 읽고 쓴다 */
export function useFilterDrafts(rows: AtomicFilterElement[], setRows: (rows: AtomicFilterElement[]) => void, rowsRef: React.MutableRefObject<AtomicFilterElement[]>) {
    const [drafts, setDrafts] = useState<FilterDraft[]>([]);
    const [active, setActive] = useState(0);
    const [type, setTypeState] = useState<FilterType>('include');
    const [note, setNoteState] = useState('');
    // AI가 채운 채 그대로인 것. 조건 줄은 id, 수집/제외와 메모는 필터 번호
    const [aiIds, setAiIds] = useState<Set<string>>(new Set());
    const [aiTypes, setAiTypes] = useState<Set<number>>(new Set());
    const [aiNotes, setAiNotes] = useState<Set<number>>(new Set());

    const show = (d: FilterDraft) => { setRows(d.rows.map(a => ({ ...a }))); setTypeState(d.type); setNoteState(d.note ?? ''); };
    const load = useCallback((list: FilterDraft[]) => {
        setDrafts(list);
        setActive(0);
        setAiIds(new Set(list.flatMap(d => d.rows.map(a => a.id))));
        setAiTypes(new Set(list.map((_, i) => i)));
        setAiNotes(new Set(list.flatMap((d, i) => d.note ? [i] : [])));
        show(list[0]);
    }, []);
    /** 지금 폼에 띄운 필터를 고친 그대로 담은 목록 */
    const current = () => drafts.map((d, i) => i === active ? { ...d, type, note, rows: [...rowsRef.current] } : d);
    const pick = (i: number) => {
        const saved = current();
        setDrafts(saved);
        setActive(i);
        show(saved[i]);
    };
    const clear = useCallback(() => {
        setDrafts([]);
        setAiIds(new Set());
        setAiTypes(new Set());
        setAiNotes(new Set());
    }, []);
    const touch = useCallback((id: string) => setAiIds(set => without(set, id)), []);
    const setType = (v: FilterType) => { setTypeState(v); setAiTypes(set => without(set, active)); };
    const setNote = (v: string) => { setNoteState(v); setAiNotes(set => without(set, active)); };
    const aiType = aiTypes.has(active);
    const aiNote = aiNotes.has(active);
    const untouched = rows.filter(a => aiIds.has(a.id)).length + (aiType ? 1 : 0) + (aiNote ? 1 : 0);

    return {
        on: drafts.length > 0,
        rows,
        drafts, active, load, pick, clear,
        type, setType, note, setNote,
        aiIds, touch, aiType, aiNote, untouched,
        tabId: drafts[active]?.tabId,
        /** 지금 폼 말고 나머지. 추가할 때 함께 넣는다 */
        others: () => current().filter((_, i) => i !== active),
    };
}

export type FilterDrafts = ReturnType<typeof useFilterDrafts>;

/** 칩 글자. 예: 제외: 스트리머 + 불일치 후원 채팅 */
function summary(t: TFunction, d: FilterDraft) {
    const rows = d.rows.map(a => {
        const label = a.category === 'badge' ? badgeShortName(a)
            : a.category === 'name' ? `@${a.value}`
            : a.category === 'kind' ? kindChipLabel(t, a.value, a.min) : `“${a.value}”`;
        return a.type === 'exclude' ? `${t('filter.category.exclude')} ${label}` : label;
    }).join(' + ');
    return d.type === 'exclude' ? `${t('filter.action.exclude')}: ${rows}` : rows;
}

/** 폼 위 카드. 남은 AI 표시 개수와 필터 칩. 필터가 하나이고 탭도 정하지 않았으면 칩 없이 한 줄만 */
export function AiDraftBar({ drafts, tabs }: { drafts: FilterDrafts; tabs: CollectTab[] }) {
    const { t } = useTranslation();
    if (!drafts.on) return null;
    const list = drafts.drafts;
    const chips = list.length > 1 || list.some(d => d.tabId);
    return (
        <Card className={s.bar}>
            {/* 필터가 여럿이면 칩마다 확인해야 해서 개수를 알린다. 하나일 때만 AI로 채운 칸 수 */}
            {list.length > 1 ? (
                <span className={s.count}>{t('ai_filter.ready', { count: list.length })}</span>
            ) : drafts.untouched > 0 && (
                <span className={s.count}>
                    <span data-ai="" className={s.swatch}><i /></span>
                    {t('ai_filter.filled', { count: drafts.untouched })}
                </span>
            )}
            {chips && (
                <div className={s.chips}>
                    {list.map((d, i) => {
                        const tab = d.tabId ? tabs.find(x => x.id === d.tabId) : undefined;
                        return (
                            <button key={i} type="button" className={s.chip} aria-pressed={i === drafts.active} onClick={() => i !== drafts.active && drafts.pick(i)}>
                                <span className={s.num}>{i + 1}</span>
                                <span className={s.text}>{summary(t, i === drafts.active ? { ...d, type: drafts.type, rows: drafts.rows } : d)}</span>
                                {tab && <span className={s.tab}><TabDot tab={tab} />{tabName(tab, t('collect_tab.default_name'))}</span>}
                            </button>
                        );
                    })}
                </div>
            )}
        </Card>
    );
}
