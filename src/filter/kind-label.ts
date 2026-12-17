import type { TFunction } from 'i18next';

/** 채팅 종류(kind) 값의 이름. 모르는 값(다른 플랫폼 것, 손으로 고친 백업)은 그대로 보인다 */
export const kindLabel = (t: TFunction, value: string) => t(`filter.kind.${value}`, { defaultValue: value });

/** 목록 칩 글자. 예: 후원 채팅, 이모티콘만 있는 채팅. 종류마다 말이 달라 따로 둔다 */
export const kindChipLabel = (t: TFunction, value: string) => t(`filter.kind_chip.${value}`, { defaultValue: kindLabel(t, value) });
