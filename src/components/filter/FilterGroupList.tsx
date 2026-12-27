import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFilterGroupContext } from "@/context/FilterGroup";
import { CompositeFilterElement } from "../../interfaces/filter";
import { useGlobalSettingContext } from "@/context/GlobalSetting";
import { nanoid } from "nanoid";
import FilterAddDialog from "./FilterAddDialog";
import { getAdapter } from '@/platform';
import { rotateFilterType } from "../chip/FilterTypeChip";
import { FilterList, FilterListActions } from "./FilterList";
import { EMPTY_TEST, FilterTesterPanel, TestInput, useFilterTest } from "./FilterTester";
import s from "./FilterGroupList.module.css";
import { Button } from "@/ui";
import { isBroadFilter } from "@/filter/broad";
import { matchesFilterSearch } from "@/filter/search";
import { kindChipLabel } from "@/filter/kind-label";
import { filterSignature, findDuplicateFilterIds } from "@/filter/duplicate";
import { FilterSearch } from "./FilterSearch";
import { ChannelRail, filterByView, useRailChannels, VIEW_ALL, VIEW_COMMON } from "./ChannelRail";
import { canReachChzzkApi, fetchChzzkChannel } from "@/api/chzzk-channel";
import { useTranslation } from "react-i18next";
import { useAlertContext } from "@/context/Alert";
import { CollectTab, tabIdOf } from "@/filter/tabs";
import type { FilterRunResult } from "@/hooks/useFilterGroup";
import { CollectTabBar } from "../collect-tabs/CollectTabBar";
import { claimPickerGuide, TabPickerGuideDialog } from "../collect-tabs/TabPickerGuideDialog";
import { TabEditDialog } from "../collect-tabs/TabEditDialog";
import { tabName } from "../collect-tabs/CollectTabParts";
import { useConfirm } from "@/ui/useConfirm";

/**
 * 지금 플랫폼의 필터 목록 + 필터 편집 대화상자. 목록 모양은 FilterList, 저장은 필터 그룹 context.
 * 수집 창 탭이 둘 이상이면 위에 탭 줄을 두고 고른 탭의 필터만 보인다(찾기, 중복, 필터 시험도 그 탭 안에서).
 */
export function FilterGroupList({ tabId, onTabId, startAddTab }: {
    /** 고른 탭. 새 필터도 이 탭에 들어간다(Filter.tsx) */
    tabId: string;
    onTabId: (id: string) => void;
    /** 처음부터 탭 추가 창을 연다 */
    startAddTab?: boolean;
}) {
    const { globalSetting } = useGlobalSettingContext();
    const adapter = getAdapter(globalSetting.platform);
    const { filterGroup, tabs, run } = useFilterGroupContext();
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
        return search.trim() ? rows.filter(r => matchesFilterSearch(r, search, (v, min) => kindChipLabel(t, v, min))) : rows;
    }, [tabFilters, channelView, broadOnly, dupOnly, duplicates, search, t]);
    // 채널을 지정한 필터가 없으면 채널 목록 없이 지금 모양 그대로
    const rail = channels.length > 0;

    useChannelImages(globalSetting.platform, platformFilters, images => run({ type: 'channelImages', images }));

    const { addAlert } = useAlertContext();
    const [testerOpen, setTesterOpen] = useState(false);
    // 시험 입력은 닫아도 남겨 둔다 — 필터를 고치고 다시 열어 같은 채팅으로 확인하게.
    const [testInput, setTestInput] = useState<TestInput>(EMPTY_TEST);
    const testResult = useFilterTest(testInput, tabFilters, adapter, tabs.find(x => x.id === tabId)?.color);
    // 조건, 채널, 메모를 누르면 필터 추가 창을 그 필터로 채워 연다(#53 수정 화면). focus는 처음 초점을 둘 조건
    const [editing, setEditing] = useState<{ row: CompositeFilterElement; focus?: string } | null>(null);

    // 탭을 바꾸면 보던 채널, 걸러 보기, 찾기를 처음으로
    useEffect(() => { setChannelView(VIEW_ALL); setBroadOnly(false); setDupOnly(false); setSearch(''); }, [tabId]);

    const [tabDialog, setTabDialog] = useState<{ tab?: CollectTab } | null>(startAddTab ? {} : null);
    const [confirm, confirmDialog] = useConfirm();
    // 처음 탭을 추가한 직후, 수집 창에서 바로 탭을 바꾸는 설정을 소개한다. 설치 후 한 번만, 이미 켰으면 띄우지 않는다.
    // 새 설치는 처음부터 탭이 둘이라 탭 개수로 처음인지 가리지 않는다
    const [pickerGuide, setPickerGuide] = useState(false);
    const saveTab = ({ name, color }: { name: string; color?: string }) => {
        const id = tabDialog?.tab?.id ?? crypto.randomUUID();
        const r = run({ type: 'saveTab', tab: { id, name, color } });
        if (tabDialog?.tab) return;
        onTabId(id);
        if (r.ok && globalSetting.collectTabPicker !== 'on') void claimPickerGuide().then(first => { if (first) setPickerGuide(true); });
    };
    // 탭을 지우면 탭 안의 필터도 함께 지운다(두 플랫폼 모두, src/filter/commands.ts). 몇 초 동안 되돌릴 수 있다.
    const deleteTab = async (tab: CollectTab) => {
        const inTab = filterGroup.filter(r => tabIdOf(r, tabs) === tab.id);
        const name = tabName(tab, t('collect_tab.default_name'));
        const ok = await confirm({
            title: t('collect_tab.delete_title', { name }),
            message: inTab.length ? t('collect_tab.delete_message', { count: inTab.length }) : undefined,
            confirmLabel: t('collect_tab.delete'),
            cancelLabel: t('common.cancel'),
        });
        if (!ok) return;
        const r = run({ type: 'deleteTab', id: tab.id });
        if (!r.ok) return;
        onTabId(tabs.find(x => x.id !== tab.id)!.id);
        addAlert({
            serverity: 'info',
            message: t('collect_tab.deleted', { name }),
            ttl: 8000,
            action: { label: t('filter_list.undo'), onClick: () => { r.undo?.(); onTabId(tab.id); } },
        });
    };
    // 지운 것을 알리고 몇 초 동안 되돌릴 수 있게 한다
    const undoable = (r: FilterRunResult, message: string) => {
        if (!r.ok || !r.undo) return;
        addAlert({ serverity: 'info', message, ttl: 8000, action: { label: t('filter_list.undo'), onClick: r.undo } });
    };
    const multiTab = tabs.length > 1;

    const actions: FilterListActions = {
        editAtom: (row, atomId) => setEditing({ row, focus: atomId }),
        addAtom: (row) => {
            const id = nanoid();
            setEditing({ row: { ...row, filters: [...row.filters, { id, category: 'keyword', type: 'include', value: '' }] }, focus: id });
        },
        // 마지막 조건을 빼면 필터째 지운다(조건 없는 필터는 모든 채팅에 맞는다)
        removeAtom: (row, atomId) => {
            const r = run({ type: 'removeCondition', id: row.id, conditionId: atomId });
            if (r.ok && r.removedFilter) undoable(r, t('filter_list.deleted', { count: 1 }));
        },
        setChannel: (row, c) => run({ type: 'patch', id: row.id, patch: { filterChannelId: c.id, filterChannelName: c.name, filterChannelImage: c.image } }),
        removeChannel: (row) => run({ type: 'patch', id: row.id, patch: { filterChannelId: undefined, filterChannelName: undefined, filterChannelImage: undefined } }),
        setNote: (row, note) => run({ type: 'patch', id: row.id, patch: { filterNote: note } }),
        removeNote: (row) => run({ type: 'patch', id: row.id, patch: { filterNote: undefined } }),
        rotateType: (row) => run({ type: 'patch', id: row.id, patch: { filterType: rotateFilterType(row.filterType) } }),
        setColor: (row, color) => run({ type: 'patch', id: row.id, patch: { markerColor: color } }),
        removeColor: (row) => run({ type: 'patch', id: row.id, patch: { markerColor: undefined } }),
        // 선택 삭제는 몇 초 동안 되돌릴 수 있다 — 전체 선택으로 수백 개를 잘못 지우면 복구할 길이 없어서.
        deleteMany: (ids) => {
            const r = run({ type: 'delete', ids });
            if (r.ok) undoable(r, t('filter_list.deleted', { count: r.count }));
        },
        // 옮긴 필터는 이 탭에서 사라진다. 몇 초 동안 되돌릴 수 있다
        moveMany: (ids, to) => {
            const target = tabs.find(x => x.id === to);
            const r = run({ type: 'move', ids, to });
            if (r.ok && target) undoable(r, t('filter_list.moved', { name: tabName(target, t('collect_tab.default_name')), count: r.count }));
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
            <TabEditDialog open={!!tabDialog} tab={tabDialog?.tab} intro={!multiTab} onClose={() => setTabDialog(null)} onSave={saveTab} />
            <TabPickerGuideDialog open={pickerGuide} onClose={() => setPickerGuide(false)} />
            {confirmDialog}
            <FilterAddDialog open={!!editing} editing={editing?.row} focus={editing?.focus} onClose={() => setEditing(null)} />
        </>
    );
}


/**
 * 채널 사진이 없는 치지직 필터(검색 전에 만든 것)에 사진을 채운다. 치지직 탭이 열려 있거나 권한을 받았을 때만.
 * 한 번 물어본 채널은 이 페이지에서 다시 묻지 않는다(사진이 없는 채널도 있다).
 */
function useChannelImages(platform: string, filters: CompositeFilterElement[], fill: (images: Map<string, string>) => void) {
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
            fill(images);
        })();
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
}
