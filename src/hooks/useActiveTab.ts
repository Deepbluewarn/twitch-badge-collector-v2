import { onStorageChange, whileConnected } from '@/utils/extension-api';
import { useCallback, useEffect, useState } from "react";
import { ACTIVE_TAB_KEY } from "@/filter/tabs";
import { markUsage } from "@/telemetry/usage-mark";

/**
 * 수집 창에 보이는 탭(src/filter/tabs.ts). 팝업과 수집 창이 함께 쓴다. 팝업에서 고르면 수집 창이 바로 따라온다.
 * 탭 목록은 필터와 한 덩어리라 Filter 저장소(useFilterState, useFilterGroup)에서 읽는다.
 */
export default function useActiveTab() {
    const [active, setActiveState] = useState<string | undefined>();

    useEffect(() => {
        const apply = (v: unknown) => setActiveState(typeof v === 'string' ? v : undefined);
        browser.storage.local.get(ACTIVE_TAB_KEY).then(r => apply(r[ACTIVE_TAB_KEY])).catch(() => {});
        const listener = (changes: Record<string, { newValue?: unknown }>) => {
            if (ACTIVE_TAB_KEY in changes) apply(changes[ACTIVE_TAB_KEY].newValue);
        };
        const stopWatching = onStorageChange(listener);
        return stopWatching;
    }, []);

    const setActive = useCallback((id: string) => {
        markUsage('tabSwitch');
        setActiveState(id);
        void whileConnected(() => browser.storage.local.set({ [ACTIVE_TAB_KEY]: id }));
    }, []);

    return { active, setActive };
}
