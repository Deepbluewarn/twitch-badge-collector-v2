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
 * 필터가 하나도 없는 탭도 보인다. 방금 만든 탭이 목록에 없으면 추가되지 않은 것으로 보인다.
 * 다른 채널이나 다른 플랫폼 필터만 든 탭은 숨긴다(채널마다 탭을 만든 사람). 하나도 없으면 첫 탭.
 */
export function visibleTabs(tabs: CollectTab[], filters: CompositeFilterElement[], platform: string, channelId?: string | null): CollectTab[] {
    const used = new Set<string>();
    const filled = filledTabIds(tabs, filters);
    for (const f of filters) {
        if (f.platform !== platform) continue;
        if (f.filterChannelId && f.filterChannelId !== channelId) continue;
        used.add(tabIdOf(f, tabs));
    }
    const shown = tabs.filter(t => used.has(t.id) || !filled.has(t.id));
    return shown.length > 0 ? shown : [tabs[0]];
}

const filledTabIds = (tabs: CollectTab[], filters: CompositeFilterElement[]) => new Set(filters.map(f => tabIdOf(f, tabs)));

/**
 * 고른 탭이 보이는 탭 중에 없으면 필터가 있는 첫 탭. 빈 탭은 직접 골랐을 때만 연다.
 * 그러지 않으면 필터를 모두 다른 탭으로 옮긴 사람의 수집 창이 빈 "기본" 탭으로 열린다.
 */
export function activeTabOf(visible: CollectTab[], active: string | undefined, tabs: CollectTab[], filters: CompositeFilterElement[]): CollectTab {
    const picked = visible.find(t => t.id === active);
    if (picked) return picked;
    const filled = filledTabIds(tabs, filters);
    return visible.find(t => filled.has(t.id)) ?? visible[0];
}
