import type { TFunction } from 'i18next';

/** 채팅 종류(kind) 값의 이름. 모르는 값(다른 플랫폼 것, 손으로 고친 백업)은 그대로 보인다 */
export const kindLabel = (t: TFunction, value: string) => t(`filter.kind.${value}`, { defaultValue: value });

const count = (min: string) => Number(min).toLocaleString('en-US');

/** 문장 안의 이름. "N 이상"이 있으면 함께. 예: 12개월 이상 구독자 */
export const kindPhrase = (t: TFunction, value: string, min?: string) => min
    ? t(`filter.kind_min.${value}`, { n: count(min), defaultValue: kindLabel(t, value) }) : kindLabel(t, value);

/** 목록 칩 글자. 예: 후원 채팅, 이모티콘만 있는 채팅, 구독자 12개월 이상. 종류마다 말이 달라 따로 둔다 */
export const kindChipLabel = (t: TFunction, value: string, min?: string) => min
    ? t(`filter.kind_chip_min.${value}`, { n: count(min), defaultValue: kindPhrase(t, value, min) })
    : t(`filter.kind_chip.${value}`, { defaultValue: kindLabel(t, value) });
