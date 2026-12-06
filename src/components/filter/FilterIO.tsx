import { useTranslation } from "react-i18next";
import { useFilterGroupContext } from "@/context/FilterGroup";
import { 
    CompositeFilterElement, 
} from "@/interfaces/filter";
import { useGlobalSettingContext } from "@/context/GlobalSetting";
import { useCallback, useRef } from "react";
import { useAlertContext } from "@/context/Alert";
import { Button, LabelButton } from "@/ui";
import { exportFilters, importTabs, parseFilterImport, replacePlatformFilters } from "@/filter/import";
import useCollectTabs from "@/hooks/useCollectTabs";

type IOProps = { size?: 'sm' | 'md'; variant?: 'secondary' | 'text'; /** 메뉴 안에 둘 때 끝나면 닫기 */ onDone?: () => void };

export function ImportFilter({ size, variant, onDone }: IOProps = {}) {
    const {globalSetting} = useGlobalSettingContext();
    const { setFilterGroup } = useFilterGroupContext();
    const { tabs, setTabs } = useCollectTabs();
    const { t } = useTranslation();
    const { addAlert } = useAlertContext();
    const inputRef = useRef<HTMLInputElement>(null);

    const importFilters = useCallback((text: string) => {
        const parsed = parseFilterImport(text);
        if (!parsed.ok) {
            addAlert({ serverity: 'warning', message: t('alert.import_invalid_file') });
            return;
        }
        if (parsed.skipped > 0) {
            addAlert({ serverity: 'warning', message: t('alert.import_skipped', { count: parsed.skipped }) });
        }
        const platform = globalSetting.platform;
        if (!parsed.list.some(f => f.platform === platform)) {
            addAlert({ serverity: 'info', message: t('alert.no_platform_filters') });
            return;
        }
        // 백업에 적힌 수집 창 탭 중 없는 것은 만든다
        const { tabs: nextTabs, list } = importTabs(tabs, parsed.list);
        if (nextTabs.length !== tabs.length) setTabs(nextTabs);
        // 비우고 하나씩 넣으면 중간에 멈췄을 때 지운 필터가 그대로 사라진다. 한 번에 바꾼다.
        setFilterGroup(prev => replacePlatformFilters(prev, list, platform));
    }, [globalSetting.platform, tabs, setTabs]);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const fileReader = new FileReader();

        if (!event.target.files) return;

        fileReader.readAsText(event.target.files[0], "UTF-8");

        fileReader.onloadend = (e: ProgressEvent<FileReader>) => {
            if (!e.target) return;
            importFilters(e.target.result as string);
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
    const { filterGroup } = useFilterGroupContext();
    const { tabs } = useCollectTabs();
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