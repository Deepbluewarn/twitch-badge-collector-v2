import { useTranslation } from "react-i18next";
import { useFilterGroupContext } from "@/context/FilterGroup";
import { 
    CompositeFilterElement, 
} from "@/interfaces/filter";
import { useGlobalSettingContext } from "@/context/GlobalSetting";
import React, { useCallback, useRef, useState } from "react";
import { useAlertContext } from "@/context/Alert";
import { Button, Dialog, LabelButton, Tag } from "@/ui";
import { exportFilters, importTabs, parseFilterImport } from "@/filter/import";
import { tabIdOf, type CollectTab } from "@/filter/tabs";
import { tabName } from "../collect-tabs/CollectTabParts";
import { FilterSentence } from "./FilterSentence";
import s from "./FilterIO.module.css";

type IOProps = { size?: 'sm' | 'md'; variant?: 'secondary' | 'text'; /** 메뉴 안에 둘 때 끝나면 닫기 */ onDone?: () => void };

/** 파일에 든 필터를 한 줄씩. 보기만 한다. 탭은 가져온 뒤 들어갈 탭이고, 탭이 여럿일 때만 적는다 */
function ImportList({ filters, tabs: current }: { filters: CompositeFilterElement[]; tabs: CollectTab[] }) {
    const { t } = useTranslation();
    const { tabs, list } = importTabs(current, filters);
    return (
        <ul className={s.list}>
            {list.map((f, i) => {
                // 꺼진 조건은 판정에 쓰이지 않아 문장에서 뺀다. 모두 꺼졌으면 필터가 꺼진 것과 같다
                const on = f.filters.filter(a => a.type !== 'sleep');
                const off = f.filterType === 'sleep' || !on.length;
                const tab = tabs.find(x => x.id === tabIdOf(f, tabs));
                return (
                    <li key={i} className={s.row} data-off={off || undefined}>
                        <div className={s.main}>
                            <FilterSentence item={{ type: f.filterType, rows: on.length ? on : f.filters }} platform={f.platform}
                                channel={f.filterChannelId ? { id: f.filterChannelId, name: f.filterChannelName ?? '', image: f.filterChannelImage } : undefined} />
                            {f.filterNote && <p className={s.note}>{f.filterNote}</p>}
                        </div>
                        {off && <Tag>{t('filter.action.sleep')}</Tag>}
                        {tabs.length > 1 && tab && <Tag>{tabName(tab, t('collect_tab.default_name'))}</Tag>}
                    </li>
                );
            })}
        </ul>
    );
}

/**
 * 백업 파일 내용 가져오기. 이 플랫폼 필터가 이미 있으면 파일에 든 필터를 보여 주고 추가할지 모두 교체할지 고르게 한다. 어느 쪽이든 몇 초 동안 되돌릴 수 있다.
 * 돌려받은 dialog는 가져오기 메뉴 밖에 그린다(메뉴는 파일을 고르면 닫히며 사라진다).
 */
export function useFilterImport(): [(text: string) => void, React.ReactNode] {
    const { globalSetting: { platform } } = useGlobalSettingContext();
    const { run, filterGroup, tabs } = useFilterGroupContext();
    const { t } = useTranslation();
    const { addAlert } = useAlertContext();
    const [asking, setAsking] = useState<CompositeFilterElement[] | null>(null);

    const apply = (filters: CompositeFilterElement[], mode: 'add' | 'replace') => {
        setAsking(null);
        const r = run({ type: 'import', filters, platform, mode });
        if (!r.ok || !r.undo) return;
        addAlert({
            serverity: 'info', message: t(r.skipped ? 'filter_import.done_skipped' : 'filter_import.done', { count: r.count, skipped: r.skipped }), ttl: 8000,
            action: { label: t('filter_list.undo'), onClick: r.undo },
        });
    };

    const importText = (text: string) => {
        const parsed = parseFilterImport(text);
        if (!parsed.ok) {
            addAlert({ serverity: 'warning', message: t('alert.import_invalid_file') });
            return;
        }
        if (parsed.skipped > 0) {
            addAlert({ serverity: 'warning', message: t('alert.import_skipped', { count: parsed.skipped }) });
        }
        const list = parsed.list.filter(f => f.platform === platform);
        if (!list.length) {
            addAlert({ serverity: 'info', message: t('alert.no_platform_filters') });
            return;
        }
        if (filterGroup.some(f => f.platform === platform)) setAsking(list);
        else apply(list, 'replace');
    };

    const dialog = (
        <Dialog open={!!asking} onClose={() => setAsking(null)} title={t('common.filter_import')} width="sm"
            headerExtra={<span className={s.count}>{t('filter_list.total', { count: asking?.length ?? 0 })}</span>}
            actions={<>
                <Button onClick={() => setAsking(null)}>{t('common.cancel')}</Button>
                <Button onClick={() => asking && apply(asking, 'replace')}>{t('filter_import.replace')}</Button>
                <Button variant="primary" autoFocus onClick={() => asking && apply(asking, 'add')}>{t('filter_import.add')}</Button>
            </>}>
            {asking && <ImportList filters={asking} tabs={tabs} />}
        </Dialog>
    );
    return [importText, dialog];
}

export function ImportFilter({ size, variant, onDone, onText }: IOProps & { onText: (text: string) => void }) {
    const { t } = useTranslation();
    const inputRef = useRef<HTMLInputElement>(null);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const fileReader = new FileReader();

        if (!event.target.files) return;

        fileReader.readAsText(event.target.files[0], "UTF-8");

        fileReader.onloadend = (e: ProgressEvent<FileReader>) => {
            if (!e.target) return;
            onText(e.target.result as string);
            if(inputRef.current) inputRef.current.value = '';
            onDone?.();
        };
    };
    
    return (
        <>
            <LabelButton htmlFor="upload-filter" icon="file_upload" size={size} variant={variant} role={onDone ? 'menuitem' : undefined}>
                {t('common.filter_import')}
            </LabelButton>
            <input ref={inputRef} type='file' accept='.tbc' className='hidden' id='upload-filter' onChange={handleChange}></input>
        </>
    )
}

export function ExportFilter({ size, variant, onDone }: IOProps = {}) {
    const { globalSetting } = useGlobalSettingContext();
    const { filterGroup, tabs } = useFilterGroupContext();
    const { t } = useTranslation();

    const today = new Date();
    const year = today.getFullYear();
    const month = ('0' + (today.getMonth() + 1)).slice(-2);
    const day = ('0' + today.getDate()).slice(-2);
    const dateString = year + '-' + month + '-' + day;

    const clickHandler = useCallback(() => {
        const platform = globalSetting.platform;
        const platformFilter = filterGroup.filter((filter) => filter.platform === platform);
        downloadFile(JSON.stringify(exportFilters(platformFilter, tabs)), `${dateString}_${platform}_filter_backup.tbc`, 'text/json');
        onDone?.();
    }, [filterGroup, globalSetting.platform, tabs, onDone])

    return (
        <Button icon="file_download" size={size} variant={variant} role={onDone ? 'menuitem' : undefined} onClick={clickHandler}>
            {t('common.filter_export')}
        </Button>
    );
}

const downloadFile = (data: string, fileName: string, fileType: string) => {
    const blob = new Blob([data], { type: fileType });
    const a = document.createElement('a');

    a.download = fileName;
    a.href = window.URL.createObjectURL(blob);

    const clickEvt = new MouseEvent('click', {
        view: window,
        bubbles: true,
        cancelable: true,
    });

    a.dispatchEvent(clickEvt);
    a.remove();
}