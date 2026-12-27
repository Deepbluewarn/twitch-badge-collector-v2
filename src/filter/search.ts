import type { CompositeFilterElement } from "@/interfaces/filter";

/**
 * 필터 목록 검색 — 조건 값(배지는 이름, 채팅 종류는 화면 이름), 채널 이름·ID, 메모 중 어디에든 검색어가 들어 있으면 맞다.
 * 대소문자는 가리지 않는다. 빈 검색어는 모두 맞다.
 * kindText: 채팅 종류 값(donation)을 화면 이름(후원 채팅)으로. 화면 언어를 따르므로 부르는 쪽이 넘긴다.
 */
export function matchesFilterSearch(f: CompositeFilterElement, query: string, kindText: (value: string, min?: string) => string = v => v): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const has = (v?: string) => !!v && v.toLowerCase().includes(q);
    return f.filters.some(a => has(a.category === 'badge' ? a.badgeName || a.value : a.category === 'kind' ? kindText(a.value, a.min) : a.value))
        || has(f.filterChannelName) || has(f.filterChannelId) || has(f.filterNote);
}
