import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFilterGroupContext } from "@/context/FilterGroup";
import { CompositeFilterElement } from "../../interfaces/filter";
import { useGlobalSettingContext } from "@/context/GlobalSetting";
import FilterDialog, { DialogMode, DialogType } from "./FilterDialog";
import { getAdapter } from '@/platform';
import { rotateFilterType } from "../chip/FilterTypeChip";
import { FilterList, FilterListActions } from "./FilterList";
import { EMPTY_TEST, FilterTesterPanel, TestInput, useFilterTest } from "./FilterTester";
import s from "./FilterGroupList.module.css";
import { Button } from "@/ui";
import { isBroadFilter } from "@/filter/broad";
import { matchesFilterSearch } from "@/filter/search";
import { kindChipLabel } from "./KindInput";
import { filterSignature, findDuplicateFilterIds } from "@/filter/duplicate";
import { FilterSearch } from "./FilterSearch";
import { ChannelRail, filterByView, useRailChannels, VIEW_ALL, VIEW_COMMON } from "./ChannelRail";
import { canReachChzzkApi, fetchChzzkChannel } from "@/api/chzzk-channel";
import { useTranslation } from "react-i18next";
import { useAlertContext } from "@/context/Alert";
import { CollectTab, tabIdOf } from "@/filter/tabs";
import { CollectTabBar } from "../collect-tabs/CollectTabBar";
import { TabEditDialog } from "../collect-tabs/TabEditDialog";
import { tabName } from "../collect-tabs/CollectTabParts";
import { useConfirm } from "@/ui/useConfirm";

/**
 * 지금 플랫폼의 필터 목록 + 필터 편집 대화상자. 목록 모양은 FilterList, 저장은 필터 그룹 context.
 * 수집 창 탭이 둘 이상이면 위에 탭 줄을 두고 고른 탭의 필터만 보인다(찾기, 중복, 필터 시험도 그 탭 안에서).
 */
export function FilterGroupList({ tabs, setTabs, tabId, onTabId }: {
    tabs: CollectTab[];
    setTabs: (tabs: CollectTab[]) => void;
    /** 고른 탭. 새 필터도 이 탭에 들어간다(Filter.tsx) */
    tabId: string;
    onTabId: (id: string) => void;
}) {
    const { globalSetting } = useGlobalSettingContext();
    const adapter = getAdapter(globalSetting.platform);
    const { filterGroup, setFilterGroup, upsertCompositeFilter, removeSubFilter, removeFilterField } = useFilterGroupContext();
    const platformFilters = useMemo(() => filterGroup.filter(f => f.platform === globalSetting.platform), [filterGroup, globalSetting.platform]);
    const tabFilters = useMemo(() => platformFilters.filter(f => tabIdOf(f, tabs) === tabId), [platformFilters, tabs, tabId]);
    const tabCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        for (const f of platformFilters) { const id = tabIdOf(f, tabs); counts[id] = (counts[id] ?? 0) + 1; }
        return counts;
    }, [platformFilters, tabs]);

    // 채널별 보기 — 왼쪽 채널 목록에서 고른 채널의 필터만 보인다(필터 시험은 늘 전체 필터로).
    const { channels, common } = useRailChannels(tabFilters);
    const [channelView, setChannelView] = useState<string>(VIEW_ALL);
    useEffect(() => {
        if (channelView !== VIEW_ALL && channelView !== VIEW_COMMON && !channels.some(c => c.id === channelView)) setChannelView(VIEW_ALL);
    }, [channels, channelView]);
    // 범위가 넓은 필터만 보기 — 머리 줄의 경고 버튼으로 켜고 끈다
    const broadCount = useMemo(() => tabFilters.filter(isBroadFilter).length, [tabFilters]);
    const [broadOnly, setBroadOnly] = useState(false);
    useEffect(() => { if (broadCount === 0) setBroadOnly(false); }, [broadCount]);
    // 조건이 같은 필터 — 줄에 '중복', 머리 줄 버튼으로 그것만 보기(같은 것끼리 붙여서)
    const duplicates = useMemo(() => findDuplicateFilterIds(tabFilters), [tabFilters]);
    const [dupOnly, setDupOnly] = useState(false);
    useEffect(() => { if (duplicates.size === 0) setDupOnly(false); }, [duplicates]);
    const { t } = useTranslation();
    // 필터 찾기 — 채널 보기·범위 넓음·중복 결과 안에서 한 번 더 거른다
    const [search, setSearch] = useState('');
    const visibleFilters = useMemo(() => {
        let rows = filterByView(tabFilters, channelView);
        if (broadOnly) rows = rows.filter(isBroadFilter);
        if (dupOnly) rows = rows.filter(r => duplicates.has(r.id)).sort((a, b) => filterSignature(a).localeCompare(filterSignature(b)));
        return search.trim() ? rows.filter(r => matchesFilterSearch(r, search, v => kindChipLabel(t, v))) : rows;
    }, [tabFilters, channelView, broadOnly, dupOnly, duplicates, search, t]);
    // 채널을 지정한 필터가 없으면 채널 목록 없이 지금 모양 그대로
    const rail = channels.length > 0;

    useChannelImages(globalSetting.platform, platformFilters, setFilterGroup);

    const { addAlert } = useAlertContext();
    const [testerOpen, setTesterOpen] = useState(false);
    // 시험 입력은 닫아도 남겨 둔다 — 필터를 고치고 다시 열어 같은 채팅으로 확인하게.
    const [testInput, setTestInput] = useState<TestInput>(EMPTY_TEST);
    const testResult = useFilterTest(testInput, tabFilters, adapter);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [dialogType, setDialogType] = useState<DialogType>(null);
    const [dialogMode, setDialogMode] = useState<DialogMode>(null);
    const [selectedFilterList, setSelectedFilterList] = useState<CompositeFilterElement>();
    const [selectedFilterId, setSelectedFilterId] = useState<string | undefined>('');

    const openFilterDialog = (type: DialogType, filterList: CompositeFilterElement, mode: DialogMode, filterId?: string) => {
        setDialogType(type);
        setSelectedFilterList(filterList);
        setSelectedFilterId(filterId);
        setDialogMode(mode);
        setDialogOpen(true);
    };

    // 탭을 바꾸면 보던 채널, 걸러 보기, 찾기를 처음으로
    useEffect(() => { setChannelView(VIEW_ALL); setBroadOnly(false); setDupOnly(false); setSearch(''); }, [tabId]);

    const [tabDialog, setTabDialog] = useState<{ tab?: CollectTab } | null>(null);
    const [confirm, confirmDialog] = useConfirm();
    const saveTab = ({ name, color }: { name: string; color?: string }) => {
        const edit = tabDialog?.tab;
        if (edit) {
            setTabs(tabs.map(x => x.id === edit.id ? { id: x.id, name, ...(color ? { color } : {}) } : x));
            return;
        }
        const id = crypto.randomUUID();
        setTabs([...tabs, { id, name, ...(color ? { color } : {}) }]);
        onTabId(id);
    };
    // 탭을 지우면 탭 안의 필터도 함께 지운다(두 플랫폼 모두). 첫 탭으로 옮기면 그 탭의 제외 필터와 섞여
    // 수집 결과가 말없이 바뀐다. 몇 초 동안 되돌릴 수 있다.
    const deleteTab = async (tab: CollectTab) => {
        const inTab = filterGroup.map((r, i) => [i, r] as const).filter(([, r]) => tabIdOf(r, tabs) === tab.id);
        const name = tabName(tab, t('collect_tab.default_name'));
        const ok = await confirm({
            title: t('collect_tab.delete_title', { name }),
            message: inTab.length ? t('collect_tab.delete_message', { count: inTab.length }) : undefined,
            confirmLabel: t('collect_tab.delete'),
            cancelLabel: t('common.cancel'),
        });
        if (!ok) return;
        const prevTabs = tabs;
        const ids = new Set(inTab.map(([, r]) => r.id));
        setTabs(tabs.filter(x => x.id !== tab.id));
        setFilterGroup(rows => rows.filter(r => !ids.has(r.id)));
        onTabId(prevTabs.find(x => x.id !== tab.id)!.id);
        addAlert({
            serverity: 'info',
            message: t('collect_tab.deleted', { name }),
            ttl: 8000,
            action: {
                label: t('filter_list.undo'),
                onClick: () => {
                    setTabs(prevTabs);
                    setFilterGroup(rows => {
                        const next = [...rows];
                        for (const [i, r] of inTab) if (!next.some(x => x.id === r.id)) next.splice(Math.min(i, next.length), 0, r);
                        return next;
                    });
                    onTabId(tab.id);
                },
            },
        });
    };
    const multiTab = tabs.length > 1;

    const actions: FilterListActions = {
        editAtom: (row, atomId) => openFilterDialog('filter', row, 'edit', atomId),
        addAtom: (row) => openFilterDialog('filter', row, 'add'),
        removeAtom: (row, atomId) => removeSubFilter(row.id, atomId),
        editChannel: (row) => openFilterDialog('channel', row, row.filterChannelName ? 'edit' : 'add'),
        removeChannel: (row) => {
            removeFilterField(row.id, 'filterChannelId');
            removeFilterField(row.id, 'filterChannelName');
            removeFilterField(row.id, 'filterChannelImage');
        },
        editNote: (row) => openFilterDialog('note', row, row.filterNote ? 'edit' : 'add'),
        removeNote: (row) => removeFilterField(row.id, 'filterNote'),
        rotateType: (row) => setFilterGroup(rows => rows.map(r => (r.id === row.id ? { ...r, filterType: rotateFilterType(r.filterType) } : r))),
        setColor: (row, color) => upsertCompositeFilter({ ...row, markerColor: color }),
        removeColor: (row) => removeFilterField(row.id, 'markerColor'),
        // 선택 삭제는 몇 초 동안 되돌릴 수 있다 — 전체 선택으로 수백 개를 잘못 지우면 복구할 길이 없어서.
        deleteMany: (ids) => {
            const removed = filterGroup.map((r, i) => [i, r] as const).filter(([, r]) => ids.has(r.id));
            if (!removed.length) return;
            setFilterGroup(rows => rows.filter(r => !ids.has(r.id)));
            addAlert({
                serverity: 'info',
                message: t('filter_list.deleted', { count: removed.length }),
                ttl: 8000,
                action: {
                    label: t('filter_list.undo'),
                    // 원래 자리에 다시 끼운다(앞 번호부터 넣어야 뒤 번호가 맞는다). 그사이 같은 필터가 다시 생겼으면 건너뛴다.
                    onClick: () => setFilterGroup(rows => {
                        const next = [...rows];
                        for (const [i, r] of removed) if (!next.some(x => x.id === r.id)) next.splice(Math.min(i, next.length), 0, r);
                        return next;
                    }),
                },
            });
        },
        // 옮긴 필터는 이 탭에서 사라진다. 몇 초 동안 되돌릴 수 있다(원래 tabId가 없던 필터는 없는 채로)
        moveMany: (ids, to) => {
            const moved = filterGroup.filter(r => ids.has(r.id)).map(r => [r.id, r.tabId] as const);
            if (!moved.length) return;
            const target = tabs.find(x => x.id === to);
            if (!target) return;
            setFilterGroup(rows => rows.map(r => ids.has(r.id) ? { ...r, tabId: to } : r));
            const before = new Map(moved);
            addAlert({
                serverity: 'info',
                message: t('filter_list.moved', { name: tabName(target, t('collect_tab.default_name')), count: moved.length }),
                ttl: 8000,
                action: {
                    label: t('filter_list.undo'),
                    onClick: () => setFilterGroup(rows => rows.map(r => {
                        if (!before.has(r.id)) return r;
                        const { tabId: _, ...rest } = r;
                        const prev = before.get(r.id);
                        return prev ? { ...rest, tabId: prev } : rest;
                    })),
                },
            });
        },
        explainBroad: () => addAlert({ serverity: 'warning', message: t('filter_list.broad_explain') }),
        explainDuplicate: () => addAlert({ serverity: 'info', message: t('filter_list.duplicate_explain') }),
    };

    return (
        <>
            {multiTab && <CollectTabBar tabs={tabs} value={tabId} onChange={onTabId} counts={tabCounts}
                onAdd={() => setTabDialog({})} onEdit={tab => setTabDialog({ tab })} onDelete={tab => void deleteTab(tab)} />}
            <div className={`${s.layout} ${rail ? s.withRail : ''} ${testerOpen ? s.testing : ''}`}>
                {rail && <ChannelRail total={tabFilters.length} common={common} channels={channels} view={channelView} onView={v => {
                    setChannelView(v);
                    // 고른 채널로 필터 시험도 맞춘다 — 안 그러면 그 채널 필터가 '다른 채널'로 흐려진다
                    if (v !== VIEW_ALL && v !== VIEW_COMMON) setTestInput(i => ({ ...i, channelId: v }));
                }} />}
                <FilterList rows={visibleFilters} adapter={adapter} actions={actions} duplicates={duplicates}
                    moveTargets={multiTab ? tabs.filter(x => x.id !== tabId).map(x => ({ id: x.id, name: tabName(x, t('collect_tab.default_name')) })) : undefined}
                    test={testerOpen ? testResult.rows : undefined}
                    toolbarExtra={<>
                        <FilterSearch value={search} onChange={setSearch} />
                        {!multiTab && <Button size="sm" icon="add" onClick={() => setTabDialog({})}>{t('collect_tab.add')}</Button>}
                        {duplicates.size > 0 && (
                            <Button size="sm" icon={dupOnly ? 'close' : 'content_copy'} variant={dupOnly ? 'primary' : 'secondary'} aria-pressed={dupOnly}
                                onClick={() => { setDupOnly(d => !d); setBroadOnly(false); setChannelView(VIEW_ALL); }}>
                                {t('filter_list.duplicate_count', { count: duplicates.size })}
                            </Button>
                        )}
                        {broadCount > 0 && (
                            <Button size="sm" icon={broadOnly ? 'close' : 'warning'} variant="primary" aria-pressed={broadOnly}
                                onClick={() => { setBroadOnly(b => !b); setDupOnly(false); setChannelView(VIEW_ALL); }}>
                                {t('filter_list.broad_count', { count: broadCount })}
                            </Button>
                        )}
                        {!testerOpen && <Button size="sm" icon="science" onClick={() => setTesterOpen(true)}>{t('filter_test.button')}</Button>}
                    </>} />
                {testerOpen && (
                    <div className={s.tester}>
                        <FilterTesterPanel input={testInput} onInput={setTestInput} result={testResult} rules={tabFilters} adapter={adapter} onClose={() => setTesterOpen(false)} />
                    </div>
                )}
            </div>
            <TabEditDialog open={!!tabDialog} tab={tabDialog?.tab} onClose={() => setTabDialog(null)} onSave={saveTab} />
            {confirmDialog}
            <FilterDialog
                open={dialogOpen}
                onClose={() => setDialogOpen(false)}
                type={dialogType}
                mode={dialogMode}
                selectedFilterList={selectedFilterList}
                filterId={selectedFilterId}
                onSave={(_type, updatedData) => {
                    if (!updatedData) return;
                    upsertCompositeFilter(updatedData);
                }}
            />
        </>
    );
}


/**
 * 채널 사진이 없는 치지직 필터(검색 전에 만든 것)에 사진을 채운다. 치지직 탭이 열려 있거나 권한을 받았을 때만.
 * 한 번 물어본 채널은 이 페이지에서 다시 묻지 않는다(사진이 없는 채널도 있다).
 */
function useChannelImages(platform: string, filters: CompositeFilterElement[], setFilterGroup: ReturnType<typeof useFilterGroupContext>['setFilterGroup']) {
    const tried = useRef(new Set<string>());
    const missing = useMemo(() => platform !== 'chzzk' ? [] : [...new Set(filters
        .filter(f => f.filterChannelId && !f.filterChannelImage).map(f => f.filterChannelId!))]
        .filter(id => !tried.current.has(id)), [platform, filters]);
    const key = missing.join(',');
    useEffect(() => {
        if (!missing.length) return;
        let cancelled = false;
        (async () => {
            if (!(await canReachChzzkApi())) return;
            const images = new Map<string, string>();
            for (const id of missing) {
                tried.current.add(id);
                try {
                    const c = await fetchChzzkChannel(id);
                    if (c.imageUrl) images.set(id, c.imageUrl);
                } catch { /* 없는 채널 등 — 이름만 둔다 */ }
                if (cancelled) return;
            }
            if (!images.size) return;
            setFilterGroup(rows => rows.map(r => r.platform === 'chzzk' && r.filterChannelId && !r.filterChannelImage && images.has(r.filterChannelId)
                ? { ...r, filterChannelImage: images.get(r.filterChannelId) } : r));
        })();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
}
