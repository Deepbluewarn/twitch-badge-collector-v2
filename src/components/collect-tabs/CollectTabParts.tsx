import { useEffect, useMemo, useRef, useState } from 'react';
import type { CollectTab } from '@/filter/tabs';
import { Icon } from '@/ui';
import s from './CollectTabParts.module.css';

/** 이름을 비운 탭(처음부터 있던 탭)은 "기본" */
export const tabName = (tab: CollectTab, defaultName: string) => tab.name || defaultName;

/**
 * 탭 목록 문구. 설정 페이지는 react-i18next, 팝업과 수집 창은 browser.i18n이라 부르는 쪽이 넘긴다.
 */
export interface TabPickerText {
    defaultName: string;
    search: string;
    noMatch: string;
}

/** 탭 색 점. 색을 정하지 않은 탭은 빈 원 */
export function TabDot({ tab }: { tab: CollectTab }) {
    return <i className={`${s.dot} ${tab.color ? '' : s.none}`} style={tab.color ? { background: tab.color } : undefined} aria-hidden="true" />;
}

/** 이 개수부터 목록 맨 위에 검색칸 */
const SEARCH_FROM = 9;

/**
 * 탭 고르기 목록. 설정의 '모든 탭', 팝업, 수집 창이 같이 쓴다.
 * 탭이 많으면 맨 위 검색칸: Enter는 첫 결과, Escape는 닫기.
 */
export function TabPickerList({ tabs, value, onPick, onClose, counts, className, maxHeight = 360, text, add }: {
    tabs: CollectTab[];
    text: TabPickerText;
    value: string;
    onPick: (id: string) => void;
    onClose?: () => void;
    /** 탭마다 필터 개수 (설정 화면) */
    counts?: Record<string, number>;
    className?: string;
    maxHeight?: number;
    /** 목록 끝의 추가 줄 (팝업). 스크롤되는 목록 밖이라 탭이 많아도 보인다 */
    add?: { label: string; onClick: () => void };
}) {
    const [q, setQ] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const searchable = tabs.length >= SEARCH_FROM;
    useEffect(() => { if (searchable) input.current?.focus(); }, [searchable]);
    const shown = useMemo(() => {
        const needle = q.trim().toLowerCase();
        return needle ? tabs.filter(tab => tabName(tab, text.defaultName).toLowerCase().includes(needle)) : tabs;
    }, [tabs, q, text.defaultName]);
    return (
        <div className={`${s.picker} ${className ?? ''}`}>
            {searchable && (
                <input ref={input} className={s.search} value={q} onChange={e => setQ(e.target.value)} placeholder={text.search}
                    onKeyDown={e => {
                        if (e.key === 'Enter' && shown[0]) onPick(shown[0].id);
                        if (e.key === 'Escape') onClose?.();
                        e.stopPropagation();
                    }} />
            )}
            <div className={s.items} style={{ maxHeight }} role="listbox">
                {shown.map(tab => (
                    <button key={tab.id} type="button" role="option" aria-selected={tab.id === value}
                        className={`${s.item} ${tab.id === value ? s.current : ''}`} onClick={() => onPick(tab.id)}>
                        <TabDot tab={tab} />
                        <span className={s.name}>{tabName(tab, text.defaultName)}</span>
                        {counts && <span className={s.count}>{counts[tab.id] ?? 0}</span>}
                    </button>
                ))}
                {shown.length === 0 && <p className={s.empty}>{text.noMatch}</p>}
            </div>
            {add && (
                <button type="button" className={`${s.item} ${s.add}`} onClick={add.onClick}>
                    <span className={s.addIcon}><Icon name="add" size={18} /></span>
                    <span className={s.name}>{add.label}</span>
                </button>
            )}
        </div>
    );
}
