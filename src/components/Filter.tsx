import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FilterGroupList } from './filter/FilterGroupList';
import { useGlobalSettingContext } from '../context/GlobalSetting';
import { SettingInterface } from '@/interfaces/setting';
import FilterAddDialog from './filter/FilterAddDialog';
import useCollectTabs from '@/hooks/useCollectTabs';
import { FilterGroupContext, useFilterGroupContext } from '@/context/FilterGroup';
import { FilterEntryActions } from './filter/FilterEntryActions';
import type { FilterDraft } from '@/filter/ai-json';
import { Segmented } from '@/ui';
import { SectionTitle, SettingRow, SettingsCard } from './settings/SettingsUI';
import s from './Filter.module.css';
import { AddTabContext, VariantBar, readVariant } from './filter/AddTabPrototype';

/** 필터 설정 — 플랫폼은 설정 줄, 목록은 제목 오른쪽 동작 버튼 + 카드. 플랫폼 색은 포인트로만(선택 칸, 카드 위 띠, 제목 옆 칩). */
export default function Filter() {
    const { globalSetting, dispatchGlobalSetting } = useGlobalSettingContext();
    const { t } = useTranslation();
    const [addOpen, setAddOpen] = useState(false);
    const platform = globalSetting.platform;
    // 수집 창 탭: 목록은 고른 탭의 필터만 보이고, 새 필터는 고른 탭에 들어간다
    const { tabs, setTabs } = useCollectTabs();
    const [pickedTab, setTabId] = useState('');
    const tabId = tabs.some(x => x.id === pickedTab) ? pickedTab : tabs[0].id;
    const filterGroupHooks = useFilterGroupContext();
    // PROTOTYPE: 추가 창에서 고르는 탭. 창을 열 때 지금 탭으로
    const [variant, setVariant] = useState(readVariant);
    const [addTab, setAddTab] = useState(tabId);
    React.useEffect(() => { if (addOpen) setAddTab(tabId); }, [addOpen]);
    const addContext = useMemo(() => ({
        ...filterGroupHooks,
        addCompositeFilters: (filters: Parameters<typeof filterGroupHooks.addCompositeFilters>[0]) =>
            filterGroupHooks.addCompositeFilters(filters.map(f => ({ ...f, tabId: f.tabId ?? addTab }))),
    }), [filterGroupHooks, addTab]);
    // JSON 붙여넣기로 받은 필터. 새 필터 추가 화면을 이것으로 채워 연다
    const [pasted, setPasted] = useState<FilterDraft[] | null>(null);

    React.useEffect(() => {
        document.title = `${t('setting.filter_setting')}- TBC`;
    }, []);

    const option = (p: SettingInterface['platform']) => ({
        value: p,
        label: <span className={s.option}><i data-platform={p} />{t(`platform.${p}`)}</span>,
    });

    return (
        <div className={s.page} data-platform={platform}>
            <SettingsCard>
                <SettingRow label={t('setting.filter.platform')}>
                    <Segmented<SettingInterface['platform']> size="sm" value={platform} className={s.platformSeg} label={t('setting.filter.platform')}
                        onChange={p => dispatchGlobalSetting({ type: 'SET_PLATFORM', payload: p })}
                        options={[option('twitch'), option('chzzk')]} />
                </SettingRow>
            </SettingsCard>
            <SectionTitle actions={
                <FilterEntryActions tabs={tabs} onAdd={() => setAddOpen(true)} onPasted={d => { setPasted(d); setAddOpen(true); }} />
            }>
                {t('setting.filter.filter_list')}
                <span className={s.platformChip}><i data-platform={platform} />{t(`platform.${platform}`)}</span>
            </SectionTitle>
            <SettingsCard className={s.list}><FilterGroupList tabs={tabs} setTabs={setTabs} tabId={tabId} onTabId={setTabId} /></SettingsCard>
            <AddTabContext.Provider value={{ variant, tabs, tab: addTab, setTab: setAddTab }}>
            <FilterGroupContext.Provider value={addContext}>
                <FilterAddDialog open={addOpen} onClose={() => { setAddOpen(false); setPasted(null); }} initialDrafts={pasted} />
            </FilterGroupContext.Provider>
            </AddTabContext.Provider>
            <VariantBar variant={variant} onChange={v => { setVariant(v); history.replaceState(null, '', `?variant=${v}${location.hash}`); }} />
        </div>
    );
}
