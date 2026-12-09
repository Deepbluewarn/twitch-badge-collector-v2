import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/ui';
import type { CollectTab } from '@/filter/tabs';
import { TabDot, TabPickerList, tabName } from './CollectTabParts';
import s from './TabTargetChip.module.css';

/**
 * 새 필터가 들어갈 탭. 필터 추가 창 제목 옆에 두고, 누르면 탭 목록에서 바꾼다.
 * 탭이 하나면 고를 것이 없어 숨는다.
 */
export function TabTargetChip({ tabs, value, onChange }: { tabs: CollectTab[]; value: string; onChange: (id: string) => void }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [open]);
    if (tabs.length < 2) return null;
    const cur = tabs.find(x => x.id === value) ?? tabs[0];
    return (
        // 목록이 열려 있으면 Esc는 목록만 닫는다(창까지 닫히지 않게)
        <span ref={root} className={s.root} onKeyDown={e => { if (open && e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}>
            <button type="button" className={s.chip} aria-label={t('collect_tab.target')} aria-expanded={open} onClick={() => setOpen(o => !o)}>
                <TabDot tab={cur} />
                <span className={s.name}>{tabName(cur, t('collect_tab.default_name'))}</span>
                <Icon name="arrow_drop_down" size={18} />
            </button>
            {open && (
                <div className={s.pop}>
                    <TabPickerList tabs={tabs} value={cur.id} maxHeight={260} onClose={() => setOpen(false)}
                        text={{ defaultName: t('collect_tab.default_name'), search: t('collect_tab.search'), noMatch: t('collect_tab.no_match') }}
                        onPick={id => { onChange(id); setOpen(false); }} />
                </div>
            )}
        </span>
    );
}

/** 창 제목과 그 옆 칩 */
export function TabTargetTitle({ title, ...chip }: { title: string } & React.ComponentProps<typeof TabTargetChip>) {
    return <span className={s.title}>{title}<TabTargetChip {...chip} /></span>;
}
