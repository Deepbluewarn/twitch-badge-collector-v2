import { useState, type CSSProperties } from 'react';
import { activeTabOf, visibleTabs } from '@/filter/tabs';
import useActiveTab from '@/hooks/useActiveTab';
import useFilterState from '@/hooks/useFilterState';
import { useGlobalSettingContext } from '@/context/GlobalSetting';
import { Icon, Switch } from '@/ui';
import { TabDot, TabPickerList, tabName } from './CollectTabParts';

const CARD: CSSProperties = { padding: '10px 12px', borderRadius: 10, border: '1px solid var(--ui-hair)', background: 'var(--ui-paper)' };
const ROW: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 24, padding: 0, border: 0, background: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer' };
const VALUE: CSSProperties = { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, fontWeight: 700, fontSize: 13 };

/**
 * 팝업의 "수집 창 탭 ● 후원 ▾" 한 줄. 누르면 아래로 탭 목록이 열린다(#53 영역 4 시안 P1).
 * 고르면 저장소에 남겨 열린 수집 창이 바로 따라온다. 방송 페이지면 그 채널에서 고를 수 있는 탭만.
 * 아랫줄 스위치는 일반 설정의 "수집 창에서 탭 전환"과 같은 값이다.
 * 목록 끝의 "+ 탭 추가"는 설정의 탭 추가 창으로 보낸다. 고를 탭이 둘 미만이면(탭이 하나뿐이거나, 나머지가 다른 채널용)
 * 목록 대신 같은 줄을 "+ 탭 추가"로 그린다.
 */
export function PopupTabRow({ platform, channelId, onAddTab }: { platform?: string; channelId?: string | null; onAddTab: () => void }) {
    const msg = (k: string) => browser.i18n.getMessage(k as any);
    const { tabs, filters, loaded } = useFilterState();
    const { active, setActive } = useActiveTab();
    const { globalSetting } = useGlobalSettingContext();
    const [open, setOpen] = useState(false);
    // 읽기 전에는 탭이 하나로 보인다. 탭이 여럿인 사람에게 "탭 추가"가 잠깐 보이지 않게
    if (!loaded) return null;
    const shown = platform ? visibleTabs(tabs, filters, platform, channelId) : tabs;
    if (shown.length < 2) return (
        <div style={CARD}>
            <button type="button" onClick={onAddTab} style={ROW}>
                <span style={{ flex: 'none', fontWeight: 800, fontSize: 13 }}>{msg('collectTab')}</span>
                <span style={VALUE}><Icon name="add" size={18} />{msg('collectTabAdd')}</span>
            </button>
        </div>
    );
    const cur = activeTabOf(shown, active, tabs, filters);
    const text = { defaultName: msg('collectTabDefault'), search: msg('collectTabSearch'), noMatch: msg('collectTabNoMatch') };
    return (
        <div style={CARD}>
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} style={ROW}>
                <span style={{ flex: 'none', fontWeight: 800, fontSize: 13 }}>{msg('collectTab')}</span>
                <span style={VALUE}>
                    <TabDot tab={cur} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tabName(cur, text.defaultName)}</span>
                    <span aria-hidden="true">{open ? '▴' : '▾'}</span>
                </span>
            </button>
            {open && (
                <div style={{ marginTop: 8 }}>
                    <TabPickerList tabs={shown} value={cur.id} text={text} maxHeight={200} add={{ label: msg('collectTabAdd'), onClick: onAddTab }}
                        onPick={id => { setActive(id); setOpen(false); }} onClose={() => setOpen(false)} />
                </div>
            )}
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--ui-hair)', cursor: 'pointer' }}>
                <span style={{ fontWeight: 800, fontSize: 13 }}>{msg('collectTabPicker')}</span>
                {/* 이 키만 저장한다. dispatch는 설정 전체를 써서, 읽기 전에 누르면 다른 설정이 기본값으로 덮인다 */}
                <Switch checked={globalSetting.collectTabPicker === 'on'}
                    onChange={on => browser.storage.local.set({ collectTabPicker: on ? 'on' : 'off' })} />
            </label>
        </div>
    );
}
