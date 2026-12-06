import { useEffect, useState } from 'react';
import type { CompositeFilterElement } from '@/interfaces/filter';
import { activeTabOf, visibleTabs } from '@/filter/tabs';
import useCollectTabs from '@/hooks/useCollectTabs';
import { TabDot, TabPickerList, tabName } from './CollectTabParts';

/**
 * 팝업의 "수집 창 탭 ● 후원 ▾" 한 줄. 누르면 아래로 탭 목록이 열린다(#53 영역 4 시안 P1).
 * 고르면 저장소에 남겨 열린 수집 창이 바로 따라온다. 방송 페이지면 그 채널에서 고를 수 있는 탭만.
 * 고를 탭이 둘 미만이면 그리지 않는다.
 */
export function PopupTabRow({ platform, channelId }: { platform?: string; channelId?: string | null }) {
    const msg = (k: string) => browser.i18n.getMessage(k as any);
    const { tabs, active, setActive } = useCollectTabs();
    const [filters, setFilters] = useState<CompositeFilterElement[]>([]);
    const [open, setOpen] = useState(false);
    useEffect(() => {
        browser.storage.local.get('filter').then(r => setFilters(Array.isArray(r.filter) ? r.filter : [])).catch(() => {});
    }, []);
    const shown = platform ? visibleTabs(tabs, filters, platform, channelId) : tabs;
    if (shown.length < 2) return null;
    const cur = activeTabOf(shown, active);
    const text = { defaultName: msg('collectTabDefault'), search: msg('collectTabSearch'), noMatch: msg('collectTabNoMatch') };
    return (
        <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--ui-hair)', background: 'var(--ui-paper)' }}>
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
                style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: 0, border: 0, background: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
                <span style={{ fontWeight: 800, fontSize: 13 }}>{msg('collectTab')}</span>
                <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, fontWeight: 700, fontSize: 13 }}>
                    <TabDot tab={cur} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tabName(cur, text.defaultName)}</span>
                    <span aria-hidden="true">{open ? '▴' : '▾'}</span>
                </span>
            </button>
            {open && (
                <div style={{ marginTop: 8 }}>
                    <TabPickerList tabs={shown} value={cur.id} text={text} maxHeight={200}
                        onPick={id => { setActive(id); setOpen(false); }} onClose={() => setOpen(false)} />
                </div>
            )}
        </div>
    );
}
