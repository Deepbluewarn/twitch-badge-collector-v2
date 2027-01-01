import { BadgeInterface, ChatInfo } from "@/interfaces/chat";
import type { PlatformAdapter } from "./";
import { readKindAttrs } from "./kind-detail";
import { CHAT_ATTR } from "@/interfaces/chat-attributes";
import { getPlatformConfig, detectPageMode, extractChannelId, type PlatformHostConfig } from "./host-selectors";

const TWITCH_BADGE_CDN = 'https://static-cdn.jtvnw.net/badges/v1';
const TWITCH_DENSITY_TO_PATH = { '1x': '1', '2x': '2', '4x': '3' } as const;
/** Dynamic getter — OTA로 갱신된 값을 매 호출마다 읽음. */
const cfg = () => getPlatformConfig('twitch');

/**
 * 채널 이름이 주소의 첫 칸에 있지 않은 페이지. 해당하지 않으면 null.
 *  - 채팅만 띄운 창과 매니저 화면: `/popout/채널/chat`, `/embed/채널/chat`, `/moderator/채널`, `/popout/moderator/채널/chat`
 *  - 다시보기 `/videos/번호`: 주소에 채널이 없어 영상마다 다른 값(`videos/번호`)을 준다. 다른 영상으로 옮기면 수집 창을 비운다
 */
export function twitchChannelOf(pathname: string): string | null {
    const video = /^\/videos\/(\d+)/.exec(pathname);
    if (video) return `videos/${video[1]}`;
    return /^\/(?:(?:popout|embed)\/)?moderator\/([^/]+)/.exec(pathname)?.[1]
        ?? /^\/(?:popout|embed)\/([^/]+)/.exec(pathname)?.[1]
        ?? null;
}

/** 첫 조각이 채널 이름이 아닌 페이지. 채널로 읽으면 들렀다 돌아올 때 다른 방송으로 옮긴 것이 된다 */
const NOT_CHANNELS = new Set(['', 'directory', 'search', 'settings', 'subscriptions', 'wallet', 'drops', 'inventory', 'friends',
    'downloads', 'jobs', 'turbo', 'prime', 'store', 'p', 'u', 'login', 'signup', 'following', 'privacy', 'annual-recap']);

/** 지금 보는 방송. 라이브는 채널 이름, 다시보기는 videos/번호, 방송이 아닌 페이지면 null */
export function twitchPageId(pathname: string, config: PlatformHostConfig): string | null {
    const special = twitchChannelOf(pathname);
    if (special) return special;
    const id = extractChannelId(pathname, config);
    return id && !NOT_CHANNELS.has(id.toLowerCase()) ? id : null;
}

export class TwitchAdapter implements PlatformAdapter {
    readonly type = 'twitch' as const;

    readonly displayName = '트위치';
    readonly brandColor = '#9147ff';

    readonly chatOrder = 'newest-bottom' as const;

    readonly supportsChannelBadgeQuery = false;

    readonly supportsChatPersistence = false;
    readonly chatKinds = ['bits', 'subscriber', 'subscription', 'emote_only'] as const;

    extract(node: Node): ChatInfo | undefined {
        const nodeElement = node as HTMLElement;
        if (nodeElement.nodeType !== 1) return;
        if (!nodeElement.closest('#tbc-twitch-chat-list-wrapper')) return;

        const chat_clone = nodeElement.cloneNode(true) as Element;

        const sel = cfg().selectors;
        const display_name = chat_clone.querySelector(sel.displayName);
        const chatter_name = sel.chatterName
            ? chat_clone.querySelector(sel.chatterName)
            : null;

        // 부분 수집(ChatInfo.unavailable)은 chzzk에만 적용한다.
        // 사고가 난 건 chzzk였고, 여기 같은 정책을 넣으면 조기 반환 조건이 느슨해져
        // 이름 없이 본문만 있는 노드(구독 알림, 레이드 공지 등 트위치 시스템 메시지)가
        // 새로 통과한다. 라이브 트위치에서 그 영향을 확인하기 전엔 건드리지 않는다.
        if (!display_name && !chatter_name) return;

        let loginName: string = "";
        let nickName: string = "";
        let subLoginName: string = "";
        let subNickname: string = "";

        if (display_name) {
            // non-null assertion을 쓰면 data-a-user가 빠진 순간 undefined가 그대로
            // ChatInfo에 들어가고, evaluate의 loginName.toLowerCase()에서 터진다.
            loginName = display_name.getAttribute("data-a-user")?.toLowerCase() ?? "";
            nickName = display_name.textContent?.toLowerCase() ?? "";
        }
        if (chatter_name) {
            subLoginName = chatter_name.textContent!;
            subLoginName = subLoginName.substring(1, subLoginName.length - 1);
            subNickname = chatter_name.parentNode?.childNodes[0].textContent!;
        }

        loginName = loginName ? loginName : subLoginName;
        nickName = nickName ? nickName : subNickname;

        const textContents = chat_clone.querySelectorAll<HTMLSpanElement>(sel.messageText);
        const badgeElements = chat_clone.querySelectorAll<HTMLImageElement>(sel.badge);
        const dataBadges: string[] = JSON.parse(chat_clone.getAttribute(CHAT_ATTR.BADGES) || '[]');
        const fallbackBadges = Array.from(badgeElements)
            .map((badge) => new URL(badge.src).pathname.split("/")[3]);

        const channel = chat_clone.getAttribute(CHAT_ATTR.CHANNEL);
        const channelId = chat_clone.getAttribute(CHAT_ATTR.CHANNEL_ID);
        // 채팅 종류는 inject가 단 값만. 못 읽었으면 kind만 모름으로 둔다(불일치 조건이 전원 매칭으로 뒤집히지 않게).
        // 위의 "부분 수집은 chzzk만"은 채팅을 버릴지의 이야기이고, 이것은 채팅을 버리지 않는다.
        const kinds = readKindAttrs(chat_clone);

        return {
            textContents: Array.from(textContents).map((text) => text.textContent),
            badges: [...dataBadges, ...fallbackBadges],
            loginName: loginName,
            nickName: nickName,
            channelLogin: channel,
            channelId: channelId,
            ...(kinds ? kinds : { unavailable: ['kind'] }),
        } as ChatInfo;
    }

    getCurrentChannelId(): string | null {
        return twitchPageId(window.location.pathname, cfg());
    }

    getPageMode(): 'live' | 'video' | 'unknown' {
        // Twitch는 /videos/ 가 아니면 모두 live (현재 코드 의미 유지 — detectPageMode가
        // unknown 줄 수도 있는데 livePathRegex가 ^/(?!videos/) 라서 fallthrough 시 live).
        const mode = detectPageMode(window.location.pathname, cfg());
        return mode === 'unknown' ? 'live' : mode;
    }

    computeDragRatio(rect: DOMRect, clientY: number): number {
        // 높이 0(레이아웃 전)이면 0으로 나눠 ±Infinity가 되고, clamp가 그걸 0이나
        // 100으로 접어 사용자가 고른 값처럼 저장된다. NaN으로 "계산 불가"를 알려
        // 호출측이 이 프레임을 버리게 한다.
        if (!(rect.height > 0)) return NaN;

        const ratio = (1 - (clientY - rect.y) / rect.height) * 100;
        if (!Number.isFinite(ratio)) return NaN;

        return Math.max(0, Math.min(100, Math.round(ratio)));
    }

    getBadgeImageUrl(value: string, density: '1x' | '2x' | '4x'): string {
        return `${TWITCH_BADGE_CDN}/${value}/${TWITCH_DENSITY_TO_PATH[density]}`;
    }

    getBadgeIdentity(url: string): string {
        // Twitch CDN URL 패턴: https://static-cdn.jtvnw.net/badges/v1/<UUID>/<scale>
        try {
            return new URL(url).pathname.split('/')[3];
        } catch {
            return url;
        }
    }

    prepareChatClone(_clone: HTMLElement): void {
        // Twitch는 별도 처리 없음. 채팅 시간/사용자 정보는 inject 단에서 이미 attribute로 박혀있음.
    }

    async fetchBadges(_opts: { scope: 'global' | 'channel'; channelLogin?: string }): Promise<BadgeInterface[]> {
        // 배지 목록을 주던 Helix 중계 서버(badgecollector.dev/api)를 닫았다.
        // 한국에서 트위치가 서비스 종료돼 사용자가 거의 없어서 대체 경로를 두지 않는다.
        return [];
    }
}
