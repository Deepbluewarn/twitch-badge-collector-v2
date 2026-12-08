import { ChatInfo } from "@/interfaces/chat";
import { CompositeFilterElement } from "@/interfaces/filter";
import { evaluateFilterGroup } from "./evaluate";

/**
 * 수집 창 탭(#53 영역 4). 필터를 탭으로 나누고, 수집 창은 고른 탭에 걸린 채팅만 보여 준다.
 * 탭 목록은 저장소 `collectTabs`에 순서대로 둔다. 플랫폼과 상관없이 하나다.
 * 필터는 `tabId`로 탭에 속한다. 없거나 지워진 탭을 가리키면 첫 탭 소속이라, 탭이 생기기 전 필터는
 * 바꾸지 않아도 첫 탭("기본")에 들어간다.
 */
export interface CollectTab {
    id: string;
    /** 비어 있으면 화면에서 "기본"으로 보인다 */
    name: string;
    /** 마커 색. 정하지 않는 것이 기본이다(늘 있으면 필터 색이 보이지 않는다) */
    color?: string;
}

export const COLLECT_TABS_KEY = 'collectTabs';
export const DEFAULT_TAB_ID = 'default';
export const DEFAULT_TABS: CollectTab[] = [{ id: DEFAULT_TAB_ID, name: '' }];

/** 저장소 값을 탭 목록으로. 모양이 맞지 않는 항목은 버리고, 비면 기본 탭 하나 */
export function normalizeTabs(raw: unknown): CollectTab[] {
    if (!Array.isArray(raw)) return DEFAULT_TABS;
    const seen = new Set<string>();
    const tabs: CollectTab[] = [];
    for (const t of raw) {
        if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id || seen.has(t.id)) continue;
        seen.add(t.id);
        tabs.push({
            id: t.id,
            name: typeof t.name === 'string' ? t.name : '',
            ...(typeof t.color === 'string' && t.color ? { color: t.color } : {}),
        });
    }
    return tabs.length > 0 ? tabs : DEFAULT_TABS;
}

/** 필터가 속한 탭 id */
export function tabIdOf(filter: CompositeFilterElement, tabs: CollectTab[]): string {
    return filter.tabId && tabs.some(t => t.id === filter.tabId) ? filter.tabId : tabs[0].id;
}

export interface TabsEvalResult {
    pass: boolean;
    /** 통과한 탭 id. 탭 순서대로 */
    tabIds: string[];
    /** 탭 색 → 필터 색 순. 둘 다 없으면 undefined → 호출자에서 기본색 */
    markerColor?: string;
}

/**
 * 탭마다 그 탭 필터만으로 따로 판정한다. 제외가 이기는 규칙도 탭 안에서만 적용돼,
 * 한 탭의 제외가 다른 탭 결과를 바꾸지 않는다. 한 탭이라도 통과하면 수집한다.
 * 탭이 하나면 evaluateFilterGroup과 같다.
 *
 * 마커 색: 통과한 탭 중 색을 정한 첫 탭의 색, 없으면 통과한 첫 탭의 필터 색.
 */
export function evaluateTabs(
    chat: ChatInfo,
    filters: CompositeFilterElement[],
    tabs: CollectTab[],
    channelId?: string | null,
): TabsEvalResult {
    const byTab = new Map<string, CompositeFilterElement[]>(tabs.map(t => [t.id, []]));
    for (const f of filters) byTab.get(tabIdOf(f, tabs))!.push(f);

    const tabIds: string[] = [];
    let tabColor: string | undefined;
    let filterColor: string | undefined;
    for (const tab of tabs) {
        const r = evaluateFilterGroup(chat, byTab.get(tab.id)!, channelId);
        if (!r.pass) continue;
        if (tabIds.length === 0) filterColor = r.markerColor;
        tabIds.push(tab.id);
        tabColor ??= tab.color;
    }
    return { pass: tabIds.length > 0, tabIds, markerColor: tabColor ?? filterColor };
}

/** 수집 창에 보이는 탭(팝업, 수집 창에서 고른 것). 플랫폼과 상관없이 하나 */
export const ACTIVE_TAB_KEY = 'collectTabActive';

/**
 * 이 채널에서 고를 수 있는 탭: 이 플랫폼 필터 중 채널 지정이 없거나 이 채널인 것이 하나라도 있는 탭.
 * 다른 채널 전용 필터만 든 탭은 숨긴다(채널마다 탭을 만든 사람). 하나도 없으면 첫 탭.
 */
export function visibleTabs(tabs: CollectTab[], filters: CompositeFilterElement[], platform: string, channelId?: string | null): CollectTab[] {
    const used = new Set<string>();
    for (const f of filters) {
        if (f.platform !== platform) continue;
        if (f.filterChannelId && f.filterChannelId !== channelId) continue;
        used.add(tabIdOf(f, tabs));
    }
    const shown = tabs.filter(t => used.has(t.id));
    return shown.length > 0 ? shown : [tabs[0]];
}

/** 고른 탭이 보이는 탭 중에 없으면 첫 탭 */
export const activeTabOf = (visible: CollectTab[], active: string | undefined): CollectTab =>
    visible.find(t => t.id === active) ?? visible[0];

/**
 * 고른 필터를 다른 탭으로 옮긴다. apply와 undo는 저장소 최신 목록에 적용한다. 되돌리기는 옮긴 필터만 원래 탭으로(원래 tabId가 없던 필터는 없는 채로),
 * 그 사이 다른 필터를 고친 것은 그대로 둔다.
 */
export function moveToTab(filters: CompositeFilterElement[], ids: Set<string>, to: string) {
    const before = new Map(filters.filter(f => ids.has(f.id)).map(f => [f.id, f.tabId] as const));
    return {
        count: before.size,
        apply: (rows: CompositeFilterElement[]) => rows.map(r => ids.has(r.id) ? { ...r, tabId: to } : r),
        undo: (rows: CompositeFilterElement[]): CompositeFilterElement[] => rows.map(r => {
            if (!before.has(r.id)) return r;
            const { tabId: _, ...rest } = r;
            const prev = before.get(r.id);
            return prev ? { ...rest, tabId: prev } : rest;
        }),
    };
}
