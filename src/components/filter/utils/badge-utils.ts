import { SettingInterface } from "../../../interfaces/setting";
import { BadgeInterface } from '../../../interfaces/chat';
import { AtomicFilterElement } from '../../../interfaces/filter';
import { badgeCondition } from '@/filter/badge';

/**
 * 간편 모드: 단일 필터 객체의 배지 정보 설정
 * @param badge 선택한 배지
 * @param platform 현재 플랫폼
 * @param setFilter 필터 객체 상태 설정 함수
 */
export function setBadgeInSimpleFilter(
    badge: BadgeInterface,
    platform: SettingInterface['platform'],
    setFilter: React.Dispatch<React.SetStateAction<AtomicFilterElement | undefined>>
): void {
    const { id: _, type: __, ...badgeFields } = badgeCondition(badge, platform);
    setFilter(current => current ? { ...current, ...badgeFields } : current);
}

/**
 * 고급 모드: 배지를 새 필터로 필터 배열에 추가
 * @param badge 선택한 배지
 * @param platform 현재 플랫폼
 * @param setFilters 필터 배열 상태 설정 함수
 */
export function setBadgeInFilterArray(
    badge: BadgeInterface,
    platform: SettingInterface['platform'],
    setFilters: React.Dispatch<React.SetStateAction<AtomicFilterElement[]>>
): void {
    setFilters(current => [
        ...current,
        badgeCondition(badge, platform)
    ]);
}

/**
 * 고급 모드: 여러 배지를 새 필터로 필터 배열에 추가
 * @param badges 선택한 배지 배열
 * @param platform 현재 플랫폼
 * @param setFilters 필터 배열 상태 설정 함수
 */
export function setMultipleBadgesInFilterArray(
    badges: BadgeInterface[],
    platform: SettingInterface['platform'],
    setFilters: React.Dispatch<React.SetStateAction<AtomicFilterElement[]>>
): void {
    setFilters(current => [
        ...current,
        ...badges.map(badge => badgeCondition(badge, platform))
    ]);
}