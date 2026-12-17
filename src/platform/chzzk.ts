import { BadgeInterface, ChatInfo, UnavailableChatField } from "@/interfaces/chat";
import type { PlatformAdapter } from "./";
import { msToTime } from "@/utils/utils-common";
import { fetchChzzkBadgeGroups } from "@/api/chzzk";
import { CHAT_ATTR } from "@/interfaces/chat-attributes";
import { getPlatformConfig, detectPageMode, extractChannelId } from "./host-selectors";
import { verifiedMarkUrl, type VerifiedMarkType } from "./chzzk-verified";

const cfg = () => getPlatformConfig('chzzk');

/**
 * 인증 마크 종류. 없으면 null.
 *
 * class hash가 바뀔 때마다 selector를 고치지 않으려고 접근성 라벨('인증 마크')로 찾는다. host는
 * `<i class="… mark is_partner"><span class="blind">인증 마크</span></i>`로 그리고, 종류는 hash 붙은
 * class 이름(is_partner, is_challenger, is_official)으로만 드러난다. 이름 없는 배지도 같은 라벨을
 * 쓰므로(`title ?? '인증 마크'`), 부모가 마크(mark·is_*)일 때만 인증으로 본다.
 */
function verifiedMarkTypeOf(chat_clone: Element): VerifiedMarkType | null {
    const sel = cfg().selectors;
    if (!sel.blindText) return null;
    for (const b of chat_clone.querySelectorAll(sel.blindText)) {
        if (b.textContent !== '인증 마크') continue;
        const cls = b.parentElement?.getAttribute('class') ?? '';
        if (/is_partner/.test(cls)) return 'PARTNER';
        if (/is_challenger/.test(cls)) return 'CHALLENGER';
        if (/is_official/.test(cls)) return 'OFFICIAL';
        // 종류 class가 없어도 마크 요소면 인증 — 종류를 모르면 파트너 마크(나뉘기 전의 인증 마크)
        if (/(^|[_\s-])mark([_\s-]|$)/.test(cls)) return 'PARTNER';
    }
    return null;
}

/**
 * host 채팅 key에서 작성자 ID(userIdHash)를 꺼낸다. 라이브는 `${uid}_${time}_${랜덤}`, 다시보기는 `${uid}_${time}`.
 * 익명 후원(`anonymous`)이나 클라이언트 메시지(`CUSTOM_`)처럼 사람 ID가 아니면 null.
 */
export function userIdFromHostKey(key: string): string | null {
    const m = /^([0-9a-f]{32})_\d+(?:_|$)/i.exec(key);
    return m ? m[1] : null;
}

export class ChzzkAdapter implements PlatformAdapter {
    readonly type = 'chzzk' as const;

    readonly displayName = '치지직';
    readonly brandColor = '#00ffa3e6';

    readonly chatOrder = 'newest-top' as const;

    readonly supportsChannelBadgeQuery = false;

    readonly supportsChatPersistence = true;
    readonly chatKinds = ['donation', 'subscription', 'emote_only'] as const;

    extract(node: Node): ChatInfo | undefined {
        const nodeElement = node as HTMLElement;
        if (nodeElement.nodeType !== 1) return;
        if (nodeElement.parentElement?.id !== 'tbc-chzzk-chat-list-wrapper') return;

        const sel = cfg().selectors;
        // popup profile 등 채팅이 아닌 노드 무시
        if (sel.popupProfileHeader && nodeElement.matches(sel.popupProfileHeader)) return;

        const chat_clone = nodeElement.cloneNode(true) as Element;

        // selector 하나가 깨져도 전량 폐기하지 않는다. 못 뽑은 필드만 unavailable로
        // 표시해 넘기면 evaluateFilterGroup이 그 필드를 쓰는 composite만 건너뛴다.
        // rev 13에서 displayName(username class hash) 하나 때문에 채팅이 100% 유실된
        // 사고를 부분 유실로 완화하는 경로.
        const unavailable: UnavailableChatField[] = [];

        const display_name = chat_clone.querySelector(sel.displayName);
        const badges = chat_clone.querySelectorAll(sel.badge);
        const textContents = chat_clone.querySelectorAll(sel.messageText);
        const donationTextContents = sel.donationText
            ? chat_clone.querySelectorAll(sel.donationText)
            : [];

        // 채팅이 아닌 노드(list_bottom marker, padding item, popup 등)는 아무 필드도
        // 안 잡힌다. 그건 "selector 깨짐"이 아니라 "채팅이 아님" 이므로 여기서 걸러야
        // 한다 — unavailable을 잔뜩 달아 흘려보내면 필터 로그가 쓰레기로 찬다.
        if (!display_name && textContents.length === 0 && donationTextContents.length === 0) return;

        const nameText = display_name?.textContent ?? "";
        if (!display_name) unavailable.push('name');

        // 배지는 출처를 둘로 둔다 — selector 하나에 매달리지 않기 위해서다.
        //  1. inject가 React props(displayBadgeList)에서 읽어 박아둔 data 속성
        //  2. selector로 긁은 <img src>
        // 실측 3개 채널 38건에서 두 값이 완전히 일치했고, 필터가 저장하는 값도 같은
        // 이미지 URL이다. 어느 한쪽이 깨져도 배지 필터는 계속 동작한다 (TwitchAdapter가
        // 이미 쓰던 방식). 이 덕분에 "배지 selector가 깨졌나"를 판정할 필요 자체가 없다.
        //
        // 중복은 무해하다 — evaluate는 badges.some()으로만 본다.
        const dataBadges: string[] = (() => {
            try { return JSON.parse(chat_clone.getAttribute(CHAT_ATTR.BADGES) || '[]'); }
            catch { return []; }
        })();

        // selector를 hash 없는 형태로 넓히면 <img> 없는 노드를 잡을 여지가 생긴다.
        // 예전 코드는 `getElementsByTagName("img")[0].src`로 바로 접근해서 그 순간
        // TypeError가 나고 extract 전체가 죽었다. img 없는 매칭은 그냥 버린다.
        const selectorBadges = Array.from(badges)
            .map((badge) => badge.getElementsByTagName("img")[0]?.src)
            .filter((src): src is string => !!src);

        const badgeArr = Array.from(new Set([...dataBadges, ...selectorBadges]));
        const textArr = Array.from(textContents).map((text) => text.textContent);
        const donationTextArr = Array.from(donationTextContents).map((text) => text.textContent);

        const markType = verifiedMarkTypeOf(chat_clone);
        if (markType) badgeArr.push(verifiedMarkUrl(markType));

        const userId = userIdFromHostKey(chat_clone.getAttribute(CHAT_ATTR.KEY) ?? '');

        // 채팅 종류는 inject가 props에서 읽어 단 값만 쓴다. 글자나 그림으로 짐작하면 원래 없는 채팅과 구분이 안 된다
        const kinds = (() => {
            try { const v = JSON.parse(chat_clone.getAttribute(CHAT_ATTR.KINDS) ?? 'null'); return Array.isArray(v) ? v : null; }
            catch { return null; }
        })();
        if (!kinds) unavailable.push('kind');

        return {
            badges: [...badgeArr],
            textContents: [...textArr, ...donationTextArr],
            loginName: nameText,
            nickName: nameText,
            ...(userId ? { userId } : {}),
            ...(kinds ? { kinds } : {}),
            ...(unavailable.length > 0 ? { unavailable } : {}),
        } as ChatInfo;
    }

    getCurrentChannelId(): string | null {
        return extractChannelId(window.location.pathname, cfg());
    }

    getPageMode(): 'live' | 'video' | 'unknown' {
        return detectPageMode(window.location.pathname, cfg());
    }

    computeDragRatio(rect: DOMRect, clientY: number): number {
        // constants는 OTA로 갈아끼워지는 값 — manifest에서 통째로 빠질 수 있고,
        // 그러면 undefined가 산술에 섞여 결과가 NaN이 된다. clamp의 Math.max/min은
        // NaN을 통과시키므로 여기서 막지 않으면 NaN이 그대로 저장까지 흘러간다.
        const headerOffset = Number(cfg().constants?.dragHeaderOffset ?? 0) || 0;
        const footerOffset = Number(cfg().constants?.dragFooterOffset ?? 0) || 0;

        const usableHeight = rect.height - headerOffset - footerOffset;

        // 채팅창이 아직 레이아웃 전(높이 0)이거나 offset이 높이보다 클 때. 0으로 나누면
        // ±Infinity가 되고 clamp가 그걸 0이나 100으로 접어서, 사용자가 "한쪽 100%"를
        // 고른 것처럼 저장된다. NaN을 돌려 호출측(doDrag)이 이 프레임을 버리게 한다.
        if (!(usableHeight > 0)) return NaN;

        const ratio = (1 - (clientY - rect.y - headerOffset) / usableHeight) * 100;
        if (!Number.isFinite(ratio)) return NaN;

        return Math.max(0, Math.min(100, Math.round(ratio)));
    }

    getBadgeImageUrl(value: string, _density: '1x' | '2x' | '4x'): string {
        // Chzzk는 배지 식별자 자체가 이미 이미지 URL이라 그대로 반환. density는 무시.
        return value;
    }

    getBadgeIdentity(url: string): string {
        // Chzzk는 URL 자체가 식별자.
        return url;
    }

    prepareChatClone(clone: HTMLElement): void {
        // 복제된 채팅의 username 컨테이너에 시간 표시를 prepend.
        const usernameSel = cfg().selectors.usernameContainer;
        if (!usernameSel) return;
        const usernameElem = clone.querySelector<HTMLElement>(usernameSel);
        if (!usernameElem) return;

        const time = parseInt(clone.getAttribute(CHAT_ATTR.TIME) ?? '0', 10);
        const isReplay = clone.getAttribute(CHAT_ATTR.REPLAY_CHAT);
        const chatTimeStr = isReplay
            ? msToTime(time)
            : new Date(time).toLocaleTimeString(navigator.language, { hour: '2-digit', minute: '2-digit', hour12: false });

        const chatTime = document.createElement('div');
        chatTime.classList.add('tbcv2-chat-time');
        chatTime.textContent = chatTimeStr;
        usernameElem.classList.add('tbcv2-chat-username');
        usernameElem.style.display = 'inline-flex';
        usernameElem.prepend(chatTime);
    }

    async fetchBadges(_opts: { scope: 'global' | 'channel'; channelLogin?: string }): Promise<BadgeInterface[]> {
        // Chzzk는 채널별 배지 개념이 없어 scope/channelLogin 모두 무시.
        // channel 자리에 그룹 이름(역할, 후원 순위 …)을 넣어 카드에 표시하고 검색에도 걸리게 한다.
        const groups = await fetchChzzkBadgeGroups();
        return groups.flatMap(group => group.badges.map(badge => ({
            id: badge.imageUrl,
            badgeImage: {
                badge_img_url_1x: badge.imageUrl,
                badge_img_url_2x: badge.imageUrl,
                badge_img_url_4x: badge.imageUrl,
            },
            channel: group.title,
            note: badge.condition ?? '',
            badgeName: badge.name,
            filterType: 'include',
        } as BadgeInterface)));
    }
}
