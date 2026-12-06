import { SettingInterface } from "./setting";

export const TypeArr = ["include", "exclude", "sleep"] as const;
export type FilterType = typeof TypeArr[number];

export const FilterCategoryArr = ["badge", "name", "keyword", "kind"] as const;
export type FilterCategory = typeof FilterCategoryArr[number];

/**
 * kind 조건의 값(채팅 종류). 플랫폼마다 쓰는 것이 다르다: 치지직 후원, 구독, 이모티콘만 / 트위치 비트, 구독, 이모티콘만.
 * 한 채팅이 여러 종류일 수 있다(이모티콘만 있는 후원).
 */
export const ChatKindArr = ["donation", "subscription", "bits", "emote_only"] as const;
export type ChatKind = typeof ChatKindArr[number];

/**
 * 원자형 Filter Element — Filter 트리의 잎. 채팅의 한 측면(category)을
 * 검사해 boolean을 만들고, type(include/exclude/sleep)으로 그 결과를 변형한다.
 */
export interface AtomicFilterElement {
    [index : string] : string | undefined,
    category: FilterCategory;
    id: string;
    type: FilterType;
    value: string;
    badgeName?: string;
    badgeSetId?: string; // for Twitch
    channelLogin?: string; // 일단은 트위치 전용 (채널 배지 구분용)
    channelId?: string; // 트위치 다시보기에서는 채널 login이 없고 id만 있더라
    /** name 조건을 사람으로 맞출 때 (치지직 userIdHash). 있으면 value(닉네임)는 표시용이고 닉네임을 바꿔도 맞는다. */
    userId?: string;
    /** userId로 고른 사람의 프로필 사진 주소. 목록 표시용 */
    userImage?: string;
}

/**
 * 복합 Filter Element — Filter Group의 항목. 채널 스코프 + Filter Type을
 * 가지고, 내부에 AtomicFilterElement들로 구성된 Filter(AND 결합)를 보유한다.
 */
export interface CompositeFilterElement {
    filterType: FilterType;
    id: string;
    filterNote: string;
    filterChannelId?: string; // 채널별 필터 적용 기능
    filterChannelName?: string;
    /** 채널 프로필 사진 주소 (치지직 채널 검색·정보에서). 목록 표시용 */
    filterChannelImage?: string;
    filters: AtomicFilterElement[];
    platform: SettingInterface['platform'];
    /** 호스트 채팅창에서 이 그룹에 매칭된 채팅의 좌측 마커 색. 미지정 시 기본 노랑(#FFC107). */
    markerColor?: string;
    /** 수집 창 탭(src/filter/tabs.ts). 없거나 지워진 탭이면 첫 탭 소속 */
    tabId?: string;
}

/** 사용자의 Filter Group — 평가 순서대로 정렬된 CompositeFilterElement 배열 */
export type FilterGroup = CompositeFilterElement[];

