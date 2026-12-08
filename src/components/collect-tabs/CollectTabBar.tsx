import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icon, IconButton } from '@/ui';
import type { CollectTab } from '@/filter/tabs';
import { TabDot, TabPickerList, tabName } from './CollectTabParts';
import s from './CollectTabBar.module.css';

/**
 * 설정 필터 목록 위의 수집 창 탭 줄(#53 영역 1 A5).
 * 왼쪽부터 `☰ 탭 N개` | ‹ | 탭들 | › | `+ 탭 추가`. 탭 N개와 ‹ ›는 넘칠 때만 보인다.
 * 탭 이름 옆은 필터 개수(빈 탭을 알아보게). 고른 탭 이름 옆 ▾가 그 탭의 메뉴(이름과 색 바꾸기, 탭 지우기)를 연다.
 */
export function CollectTabBar({ tabs, value, onChange, counts, onAdd, onEdit, onDelete }: {
    tabs: CollectTab[];
    value: string;
    onChange: (id: string) => void;
    counts: Record<string, number>;
    onAdd: () => void;
    onEdit: (tab: CollectTab) => void;
    onDelete: (tab: CollectTab) => void;
}) {
    const { t } = useTranslation();
    const bar = useRef<HTMLDivElement>(null);
    const strip = useRef<HTMLDivElement>(null);
    const [menuLeft, setMenuLeft] = useState<number | null>(null);
    const [all, setAll] = useState(false);
    const cur = tabs.find(tab => tab.id === value) ?? tabs[0];

    // 바깥(탭 포함)을 누르면 열린 목록과 메뉴를 닫는다. 여닫는 버튼은 제 onClick이 맡는다
    useEffect(() => {
        if (!all && menuLeft === null) return;
        const onDown = (e: MouseEvent) => {
            if ((e.target as Element).closest(`.${s.pop}, .${s.allToggle}, .${s.menuToggle}`)) return;
            setAll(false);
            setMenuLeft(null);
        };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAll(false); setMenuLeft(null); } };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
    }, [all, menuLeft]);

    // 넘치면 스크롤 막대 대신 ‹ ›. 휠도 가로로.
    const [edge, setEdge] = useState({ left: false, right: false, overflow: false });
    const measure = () => {
        const el = strip.current;
        if (!el) return;
        setEdge({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1, overflow: el.scrollWidth > el.clientWidth + 1 });
    };
    useEffect(() => {
        const el = strip.current;
        if (!el) return;
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        const onWheel = (e: WheelEvent) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) { el.scrollLeft += e.deltaY; e.preventDefault(); }
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => { ro.disconnect(); el.removeEventListener('wheel', onWheel); };
    }, []);
    useEffect(measure, [tabs]);
    // 고른 탭은 흐린 가장자리를 피해 보이는 자리로 바로 옮긴다(부드러운 스크롤은 먼 거리에서 늦게 닿는다)
    // scrollIntoView는 바깥 상자까지 스크롤해 호스트 페이지를 밀 수 있어 띠만 옮긴다.
    useEffect(() => {
        const el = strip.current;
        const tab = el?.querySelector<HTMLElement>('[aria-selected="true"]');
        if (!el || !tab) return;
        const s = el.getBoundingClientRect(), t = tab.getBoundingClientRect();
        if (t.left < s.left) el.scrollLeft += t.left - s.left;
        else if (t.right > s.right) el.scrollLeft += t.right - s.right;
    }, [value]);
    const page = (d: number) => strip.current?.scrollBy({ left: d * strip.current.clientWidth * 0.7, behavior: 'smooth' });
    // 넘치는 동안 두 버튼은 늘 같은 자리. 끝에 닿은 쪽은 없애지 않고 비활성화 — 없애면 띠가 늘어나
    // 연달아 누르던 클릭이 첫 탭이나 마지막 탭에 맞는다.
    const arrow = (d: number, enabled: boolean) => edge.overflow && (
        <IconButton icon={d < 0 ? 'chevron_left' : 'chevron_right'} label={d < 0 ? t('collect_tab.prev') : t('collect_tab.next')} size="sm"
            disabled={!enabled} onClick={() => page(d)} />
    );

    const openMenu = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (menuLeft !== null) { setMenuLeft(null); return; }
        const tab = (e.currentTarget as HTMLElement).closest('[role=tab]')!.getBoundingClientRect();
        setMenuLeft(tab.left - bar.current!.getBoundingClientRect().left);
        setAll(false);
    };

    return (
        <div ref={bar} className={s.bar}>
            {edge.overflow && (
                <Button size="sm" variant="text" icon="list" className={s.allToggle} aria-expanded={all}
                    onClick={() => { setAll(a => !a); setMenuLeft(null); }}>
                    {t('collect_tab.all', { count: tabs.length })}
                </Button>
            )}
            {arrow(-1, edge.left)}
            <div ref={strip} onScroll={measure} className={`${s.strip} ${edge.left ? s.fadeLeft : ''} ${edge.right ? s.fadeRight : ''}`} role="tablist">
                {tabs.map(tab => {
                    const selected = tab.id === cur.id;
                    const n = counts[tab.id] ?? 0;
                    return (
                        <button key={tab.id} type="button" role="tab" aria-selected={selected} className={s.tab}
                            onClick={() => { if (!selected) { onChange(tab.id); setMenuLeft(null); } }}>
                            <TabDot tab={tab} />
                            <span>{tabName(tab, t('collect_tab.default_name'))}</span>
                            <span className={`${s.count} ${n === 0 ? s.zero : ''}`}>{n}</span>
                            {selected && (
                                <span role="button" tabIndex={0} className={s.menuToggle} aria-label={t('collect_tab.menu')} aria-expanded={menuLeft !== null}
                                    onClick={openMenu} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMenu(e as unknown as React.MouseEvent); } }}>
                                    <Icon name="arrow_drop_down" size={20} />
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
            {arrow(1, edge.right)}
            <Button size="sm" variant="text" icon="add" onClick={onAdd}>{t('collect_tab.add')}</Button>
            {all && (
                <div className={`${s.pop} ${s.allPop}`}>
                    <TabPickerList tabs={tabs} value={cur.id} counts={counts} onClose={() => setAll(false)}
                        text={{ defaultName: t('collect_tab.default_name'), search: t('collect_tab.search'), noMatch: t('collect_tab.no_match') }}
                        onPick={id => { onChange(id); setAll(false); }} />
                </div>
            )}
            {menuLeft !== null && (
                <div className={`${s.pop} ${s.menu}`} style={{ left: menuLeft }} role="menu">
                    <Button size="sm" variant="text" icon="edit" role="menuitem" onClick={() => { setMenuLeft(null); onEdit(cur); }}>{t('collect_tab.edit')}</Button>
                    <Button size="sm" variant="text" icon="delete" role="menuitem" onClick={() => { setMenuLeft(null); onDelete(cur); }}>{t('collect_tab.delete')}</Button>
                </div>
            )}
        </div>
    );
}
