import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { FilterGroupList } from './filter/FilterGroupList';
import { useGlobalSettingContext } from '../context/GlobalSetting';
import { SettingInterface } from '@/interfaces/setting';
import FilterAddDialog from './filter/FilterAddDialog';
import { FilterGroupContext, useFilterGroupContext } from '@/context/FilterGroup';
import { FilterEntryActions } from './filter/FilterEntryActions';
import type { FilterDraft } from '@/filter/ai-json';
import type { FilterCommand } from '@/filter/commands';
import { Segmented } from '@/ui';
import { SectionTitle, SettingRow, SettingsCard } from './settings/SettingsUI';
import s from './Filter.module.css';

/** 필터 설정 — 플랫폼은 설정 줄, 목록은 제목 오른쪽 동작 버튼 + 카드. 플랫폼 색은 포인트로만(선택 칸, 카드 위 띠, 제목 옆 칩). */
export default function Filter() {
    const { globalSetting, dispatchGlobalSetting } = useGlobalSettingContext();
    const { t } = useTranslation();
    const [addOpen, setAddOpen] = useState(false);
    const platform = globalSetting.platform;
    // 수집 창 탭: 목록은 고른 탭의 필터만 보이고, 새 필터는 고른 탭에 들어간다(추가 창 제목 옆 칩에서 바꿀 수 있다)
    const filterGroupHooks = useFilterGroupContext();
    const { tabs } = filterGroupHooks;
    const [pickedTab, setTabId] = useState('');
    const tabId = tabs.some(x => x.id === pickedTab) ? pickedTab : tabs[0].id;
    const [addTab, setAddTab] = useState(tabId);
    const openAdd = () => { setAddTab(tabId); setAddOpen(true); };
    const addContext = useMemo(() => ({
        ...filterGroupHooks,
        run: (cmd: FilterCommand) => filterGroupHooks.run(cmd.type === 'add' ? { ...cmd, tab: cmd.tab ?? addTab } : cmd),
    }), [filterGroupHooks, addTab]);
    // JSON 붙여넣기로 받은 필터. 새 필터 추가 화면을 이것으로 채워 연다
    const [pasted, setPasted] = useState<FilterDraft[] | null>(null);

    // 팝업의 "탭 추가"로 열면(#/filter?addTab=1) 탭 추가 창부터 연다. 새로고침 때 또 열리지 않게 주소에서 뺀다
    const [params, setParams] = useSearchParams();
    const [startAddTab] = useState(() => params.has('addTab'));
    React.useEffect(() => {
        if (params.has('addTab')) setParams({}, { replace: true });
    }, [params, setParams]);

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
                <FilterEntryActions tabs={tabs} onAdd={openAdd} onPasted={d => { setPasted(d); openAdd(); }} />
            }>
                {t('setting.filter.filter_list')}
                <span className={s.platformChip}><i data-platform={platform} />{t(`platform.${platform}`)}</span>
            </SectionTitle>
            <SettingsCard className={s.list}><FilterGroupList tabId={tabId} onTabId={setTabId} startAddTab={startAddTab} /></SettingsCard>
            <FilterGroupContext.Provider value={addContext}>
                <FilterAddDialog open={addOpen} onClose={() => { setAddOpen(false); setPasted(null); }} initialDrafts={pasted} target={{ value: addTab, onChange: setAddTab }} />
            </FilterGroupContext.Provider>
        </div>
    );
}
