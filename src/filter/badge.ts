import { nanoid } from 'nanoid';
import type { BadgeInterface } from '@/interfaces/chat';
import type { AtomicFilterElement } from '@/interfaces/filter';
import type { SettingInterface } from '@/interfaces/setting';
import { getAdapter } from '@/platform';
import { formatBadgeName } from './badge-name';

/**
 * 배지 조건(category 'badge'). 판정 값은 Platform Adapter가 정한 배지 식별자이고, 이름은 "그룹: 이름"으로 둔다
 * (치지직 "역할: 스트리머", 트위치 "채널: 배지"). 이름은 표시와 이전(배지 주소 갱신, 인증 마크 나누기)에 쓴다.
 */
export function badgeCondition(badge: BadgeInterface, platform: SettingInterface['platform']): AtomicFilterElement {
    return {
        category: 'badge',
        id: nanoid(),
        type: 'include',
        value: getAdapter(platform).getBadgeIdentity(badge.badgeImage.badge_img_url_1x),
        badgeName: formatBadgeName(badge.channel, badge.badgeName),
        badgeSetId: badge.badgeSetId,
        channelLogin: badge.channelLogin,
        channelId: badge.channelId,
    };
}
