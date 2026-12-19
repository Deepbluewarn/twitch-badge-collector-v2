import { CompositeFilterElement } from "./interfaces/filter";
import { COLLECT_TABS_KEY, CollectTab, DEFAULT_TAB_ID } from "./filter/tabs";

/** 새 설치 때 함께 넣는 후원 탭. 탭 기능을 처음부터 보이게 한다 */
export const DONATION_TAB_ID = 'donation';

/** 탭 이름은 저장소에 글자로 들어가서 설치할 때 UI 언어로 정한다 */
export const defaultTabs = (donationName = browser.i18n.getMessage('collectTabDonation' as any)): CollectTab[] => [
    { id: DEFAULT_TAB_ID, name: '' },
    { id: DONATION_TAB_ID, name: donationName },
];

/**
 * 새 설치 때 저장할 값. 필터가 있으면 두지 않는다(Firefox는 같은 ID 임시 로드도 install이고 저장소를 같이 쓴다).
 * 탭만 남아 있으면 탭을 덮지 않고 후원 탭 필터 없이 넣는다.
 */
export function installDefaults(stored: { filter?: unknown; collectTabs?: unknown }, tabs: () => CollectTab[] = defaultTabs): Record<string, unknown> | null {
    if (Array.isArray(stored.filter) && stored.filter.length > 0) return null;
    if (Array.isArray(stored.collectTabs) && stored.collectTabs.length > 0) return { filter: defaultFilter.filter(f => !f.tabId) };
    return { filter: defaultFilter, [COLLECT_TABS_KEY]: tabs() };
}

const defaultFilter: CompositeFilterElement[] = [
    {
        filterType: "include",
        id: "D3vnlEqK-CNmYHe8zkvIJ",
        filters: [
            {
                category: "badge",
                id: "FFWMIjmuhi_CA1LEqQ54a",
                type: "include",
                value: "5527c58c-fb7d-422d-b71b-f309dcb85cc1",
                badgeName: "Broadcaster",
                badgeSetId: "broadcaster/1",
            },
        ],
        platform: "twitch",
        filterNote: '',
    },
    {
        filterType: "include",
        id: "4bb2qQg-CDc9XRWFeeq5O",
        filters: [
            {
                category: "badge",
                id: "GNv9Z1B871ELNn9Dpi0aL",
                type: "include",
                value: "d12a2e27-16f6-41d0-ab77-b780518f00a3",
                badgeName: "Verified",
                badgeSetId: "partner/1",
            },
        ],
        platform: "twitch",
        filterNote: '',
    },
    {
        filterType: "include",
        id: "j7jfgsFu6pcqQyqyMkDi8",
        filters: [
            {
                category: "badge",
                id: "zeBtJOVDokIsJnqvR7vKl",
                type: "include",
                value: "3267646d-33f0-4b17-b3df-f923a41db1d0",
                badgeName: "Moderator",
                badgeSetId: "moderator/1",
            },
        ],
        platform: "twitch",
        filterNote: '',
    },
    {
        filterType: "include",
        id: "c3J9E9R0jz5Xoep0mWqWn",
        filters: [
            {
                category: "badge",
                id: "h8POvmrJvxXFcy_RmeAcB",
                type: "include",
                value: "b817aba4-fad8-49e2-b88a-7cc744dfa6ec",
                badgeName: "VIP",
                badgeSetId: "vip/1",
            },
        ],
        platform: "twitch",
        filterNote: '',
    },
    {
        filterType: "exclude",
        id: "t6NQofv66qyQHrN5kWNBK",
        filters: [
            {
                category: "name",
                id: "Gw7DHMQgmaKGN683pxx42",
                type: "include",
                value: "nightbot"
            },
        ],
        platform: "twitch",
        filterNote: '',
    },
    {
        filterType: "exclude",
        id: "sqqUpNNJLi7pGuEi57Q6N",
        filters: [
            {
                category: "name",
                id: "HbbDvh8DorU3t7Tt6G76G",
                type: "include",
                value: "ssakdook"
            },
        ],
        platform: "twitch",
        filterNote: '',
    },
    {
        filterType: "exclude",
        id: "ovNj84MDv5ny6A7Ms9BX3",
        filters: [
            {
                category: "name",
                id: "KCxw62v9joMSm3Tu7QdgV",
                type: "include",
                value: "bbangddeock"
            },
        ],
        platform: "twitch",
        filterNote: '',
    },
    {
        "filterType": "include",
        "id": "W8UGZEMJ9YZLjr0K7Mt23",
        "filterNote": "",
        "filters": [
            {
                "category": "badge",
                "id": "v-Epvo6VlPk6jQD2gkzFx",
                "type": "include",
                "value": "https://ssl.pstatic.net/static/nng/glive/icon/streamer.png",
                "badgeName": "역할: 스트리머"
            }
        ],
        "platform": "chzzk"
    },
    {
        "filterType": "include",
        "id": "E55_YANaL1A9rX-BA-xz-",
        "filterNote": "",
        "filters": [
            {
                "category": "badge",
                "id": "VfLzvfvOu2TmG2UAA61Ys",
                "type": "include",
                "value": "https://ssl.pstatic.net/static/nng/glive/image/icon_partner_mark.png",
                "badgeName": "역할: 파트너 마크"
            }
        ],
        "platform": "chzzk"
    },
    // 다른 방송에 온 스트리머는 파트너나 챌린저 마크를 단다. 챌린저도 파트너만큼 자주 온다(2026-12-09 측정)
    {
        "filterType": "include",
        "id": "Pv8921SgFWKxP7UGo9tED",
        "filterNote": "",
        "filters": [
            {
                "category": "badge",
                "id": "4sU2qz0fD6_maRCjzhL69",
                "type": "include",
                "value": "https://ssl.pstatic.net/static/nng/glive/image/icon_challenger_mark.png",
                "badgeName": "역할: 챌린저 마크"
            }
        ],
        "platform": "chzzk"
    },
    {
        "filterType": "include",
        "id": "E2dw_LqUT8kR6bVWVPmL3",
        "filterNote": "",
        "filters": [
            {
                "category": "badge",
                "id": "0se_daH9IWMnTCZuXXmmg",
                "type": "include",
                "value": "https://ssl.pstatic.net/static/nng/glive/icon/manager.png",
                "badgeName": "역할: 채널 관리자"
            }
        ],
        "platform": "chzzk"
    },
    {
        "filterType": "include",
        "id": "Gxk9417R2LRU-uWSDwwAK",
        "filterNote": "",
        "filters": [
            {
                "category": "kind",
                "id": "mVKXb1N0Gnl2QUpsoLMyV",
                "type": "include",
                "value": "donation"
            }
        ],
        "platform": "chzzk",
        "tabId": DONATION_TAB_ID
    },
    {
        "filterType": "include",
        "id": "aZhKMnMLw5lhbHMDpOml4",
        "filterNote": "",
        "filters": [
            {
                "category": "kind",
                "id": "RdDA24zCxveclWR8zKIN4",
                "type": "include",
                "value": "subscription"
            }
        ],
        "platform": "chzzk",
        "tabId": DONATION_TAB_ID
    },
    // 트위치에는 후원 채팅이 없어 비트를 후원 탭에
    {
        "filterType": "include",
        "id": "K2i2kqDBVqXfMLfzXoYU5",
        "filterNote": "",
        "filters": [
            {
                "category": "kind",
                "id": "tVBMKk-9my-f7Yy7sX4zi",
                "type": "include",
                "value": "bits"
            }
        ],
        "platform": "twitch",
        "tabId": DONATION_TAB_ID
    },
    {
        "filterType": "include",
        "id": "dxWHwUi4leY2InNmmsZgO",
        "filterNote": "",
        "filters": [
            {
                "category": "kind",
                "id": "bQWuKz4cGmJaCiZh8bkZi",
                "type": "include",
                "value": "subscription"
            }
        ],
        "platform": "twitch",
        "tabId": DONATION_TAB_ID
    }
];

export default defaultFilter;