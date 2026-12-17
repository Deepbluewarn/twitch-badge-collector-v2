import type { AtomicFilterElement } from '@/interfaces/filter';

/**
 * 배지 조건의 이름 "그룹: 이름"(치지직 "역할: 스트리머", 트위치 "채널: 배지"). 의존성이 없어 background(이전)도 쓴다.
 * 조건은 src/filter/badge.ts가 만든다.
 */
export const formatBadgeName = (group: string, name: string) => `${group}: ${name}`;

/** "그룹: 이름"을 나눈다. 공식 이름 자체에 ':'가 들어간 배지가 있어 첫 ':'에서 나눈다. ':'가 없으면 이름만 */
export function splitBadgeName(badgeName: string): { group?: string; name: string } {
    const sep = badgeName.indexOf(':');
    return sep < 0 ? { name: badgeName.trim() } : { group: badgeName.slice(0, sep).trim(), name: badgeName.slice(sep + 1).trim() };
}

/** 조건 칩, 문장에 쓰는 배지 이름(그룹 뺀 것). 이름이 없는 아주 오래된 조건은 값 그대로 */
export const badgeShortName = (atom: Pick<AtomicFilterElement, 'badgeName' | 'value'>) =>
    atom.badgeName ? splitBadgeName(atom.badgeName).name : atom.value;
