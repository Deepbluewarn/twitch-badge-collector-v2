import { useCallback, useEffect, useRef, useState } from "react";
import { COLLECT_TABS_KEY, CollectTab, DEFAULT_TABS, normalizeTabs } from "@/filter/tabs";

/**
 * 수집 창 탭 목록(src/filter/tabs.ts). 저장소를 읽고 바뀌면 따라간다.
 * `tabsRef`는 React 밖(채팅 판정)에서 최신 값을 읽기 위한 것.
 * `setTabs`는 사용자가 바꿀 때만 쓴다 — 바뀐 값을 받아 다시 쓰지 않으므로 저장 반향 고리가 없다.
 */
export default function useCollectTabs() {
    const [tabs, setTabsState] = useState<CollectTab[]>(DEFAULT_TABS);
    const tabsRef = useRef<CollectTab[]>(DEFAULT_TABS);

    useEffect(() => {
        const apply = (raw: unknown) => {
            const next = normalizeTabs(raw);
            tabsRef.current = next;
            setTabsState(next);
        };
        browser.storage.local.get(COLLECT_TABS_KEY).then(r => apply(r[COLLECT_TABS_KEY])).catch(() => {});
        const listener = (changes: Record<string, { newValue?: unknown }>) => {
            if (COLLECT_TABS_KEY in changes) apply(changes[COLLECT_TABS_KEY].newValue);
        };
        browser.storage.local.onChanged.addListener(listener);
        return () => browser.storage.local.onChanged.removeListener(listener);
    }, []);

    const setTabs = useCallback((next: CollectTab[]) => {
        tabsRef.current = next;
        setTabsState(next);
        void browser.storage.local.set({ [COLLECT_TABS_KEY]: next });
    }, []);

    return { tabs, tabsRef, setTabs };
}
