import { onStorageChange } from '@/utils/extension-api';
import type { CompositeFilterElement } from "@/interfaces/filter";
import { COLLECT_TABS_KEY, CollectTab, normalizeTabs } from "./tabs";

/**
 * Filter 저장소. 필터(`filter`)와 수집 창 탭(`collectTabs`)은 한 덩어리라 늘 함께 읽고 함께 쓴다.
 * 저장된 값은 읽는 곳마다 다듬지 않고 여기서 한 번 다듬는다(normalizeFilterGroup).
 * 수집 창에 보이는 탭(`collectTabActive`)은 화면 상태라 useCollectTabs가 따로 다룬다.
 */
export const FILTER_KEY = 'filter';

export interface FilterState {
    filters: CompositeFilterElement[];
    tabs: CollectTab[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * 저장된 필터를 판정에 쓸 수 있는 모양으로. 배열이 아니면 빈 목록.
 * - 플랫폼이 없는 필터(아주 옛 버전)는 트위치.
 * - 조건이 없는 필터는 버린다. 모든 채팅에 맞아 포함이면 전부 수집하고 제외면 전부 버린다.
 * - 값이 문자열이 아닌 조건이 있는 필터(예전에 검사 없이 가져온 것)는 버린다. 판정에서 어떤 채팅에도 맞지 않던 필터다.
 */
export function normalizeFilterGroup(raw: unknown): CompositeFilterElement[] {
    if (!Array.isArray(raw)) return [];
    const list: CompositeFilterElement[] = [];
    for (const f of raw) {
        if (!isObject(f) || !Array.isArray(f.filters) || f.filters.length === 0) continue;
        if (f.filters.some(a => !isObject(a) || typeof a.value !== 'string')) continue;
        list.push((f.platform ? f : { ...f, platform: 'twitch' }) as unknown as CompositeFilterElement);
    }
    return list;
}

export const filterStateOf = (stored: Record<string, unknown>): FilterState => ({
    filters: normalizeFilterGroup(stored[FILTER_KEY]),
    tabs: normalizeTabs(stored[COLLECT_TABS_KEY]),
});

export async function readFilterState(): Promise<FilterState> {
    return filterStateOf(await browser.storage.local.get([FILTER_KEY, COLLECT_TABS_KEY]));
}

/** 바뀐 칸만 한 번에 쓴다. 필터와 탭을 함께 고친 것(탭 지우기, 가져오기)이 반쯤 저장되지 않게 */
export async function writeFilterState(next: Partial<FilterState>): Promise<void> {
    const out: Record<string, unknown> = {};
    if (next.filters) out[FILTER_KEY] = next.filters;
    if (next.tabs) out[COLLECT_TABS_KEY] = next.tabs;
    if (Object.keys(out).length) await browser.storage.local.set(out);
}

/**
 * 저장소를 읽고, 바뀔 때마다 필터와 탭 한 벌을 넘긴다. React 밖(수집 판정, 보관함)에서도 쓴다.
 * 다 읽기 전에 온 변경은 읽은 값 위에 덮는다. 돌려준 함수로 멈춘다.
 */
export function watchFilterState(onState: (state: FilterState) => void, onError?: () => void): () => void {
    let state: FilterState | null = null;
    let early: Record<string, unknown> = {};
    const listener = (changes: Record<string, { newValue?: unknown }>) => {
        if (!(FILTER_KEY in changes) && !(COLLECT_TABS_KEY in changes)) return;
        if (!state) {
            for (const key of [FILTER_KEY, COLLECT_TABS_KEY]) if (key in changes) early[key] = changes[key].newValue;
            return;
        }
        state = {
            filters: FILTER_KEY in changes ? normalizeFilterGroup(changes[FILTER_KEY].newValue) : state.filters,
            tabs: COLLECT_TABS_KEY in changes ? normalizeTabs(changes[COLLECT_TABS_KEY].newValue) : state.tabs,
        };
        onState(state);
    };
    let stopped = false;
    const stopWatching = onStorageChange(listener);
    browser.storage.local.get([FILTER_KEY, COLLECT_TABS_KEY])
        .then(stored => {
            if (stopped) return;
            state = filterStateOf({ ...stored, ...early });
            early = {};
            onState(state);
        })
        .catch(() => onError?.());
    return () => {
        stopped = true;
        stopWatching();
    };
}

/**
 * 저장된 필터를 고쳐 다시 쓴다(설치, 업데이트 때 이전). 다듬은 값에 fn을 적용하고, 다듬기만으로 바뀌어도 쓴다.
 * fn이 null을 돌려주고 다듬어 바뀐 것도 없으면 쓰지 않는다.
 */
export async function updateStoredFilters(fn: (filters: CompositeFilterElement[]) => CompositeFilterElement[] | null): Promise<void> {
    const raw = (await browser.storage.local.get(FILTER_KEY))[FILTER_KEY];
    const filters = normalizeFilterGroup(raw);
    const next = fn(filters);
    const normalizedChanged = JSON.stringify(filters) !== JSON.stringify(raw ?? []);
    if (next === null && !normalizedChanged) return;
    await browser.storage.local.set({ [FILTER_KEY]: next ?? filters });
}
