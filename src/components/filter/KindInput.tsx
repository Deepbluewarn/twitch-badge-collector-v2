/**
 * 채팅 종류(kind) 조건의 값 고르기. 카테고리를 "채팅 종류"로 고르면 내용 칸 자리에 나온다.
 * 플랫폼마다 있는 종류가 다르다. 치지직 구독 선물은 구독에 묶었다(chzzkKinds).
 */
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Select } from '@/ui';
import type { ChatKind } from '@/interfaces/filter';
import type { SettingInterface } from '@/interfaces/setting';

type Platform = SettingInterface['platform'];

export function kindValues(platform: Platform): ChatKind[] {
    return platform === 'chzzk' ? ['donation', 'subscription', 'emote_only'] : ['bits', 'subscription', 'emote_only'];
}

/** 모르는 값(다른 플랫폼 것, 손으로 고친 백업)은 그대로 보인다 */
export const kindLabel = (t: TFunction, value: string) => t(`filter.kind.${value}`, { defaultValue: value });

/** 목록 칩 앞 아이콘. 구독은 구독자의 채팅이 아니라 구독 알림 줄이다. 칩 글자만으로는 키워드 조건("후원 채팅")과 헷갈려 배지 그림처럼 앞에 둔다 */
export const KIND_ICON: Record<string, string> = { donation: 'paid', subscription: 'star', bits: 'diamond', emote_only: 'mood' };

/** 목록 칩 글자. 예: 후원 채팅, 이모티콘만 있는 채팅. 종류마다 말이 달라 따로 둔다 */
export const kindChipLabel = (t: TFunction, value: string) => t(`filter.kind_chip.${value}`, { defaultValue: kindLabel(t, value) });

export function KindValueInput({ platform, value, onChange }: { platform: Platform; value: string; onChange: (v: string) => void }) {
    const { t } = useTranslation();
    const values = kindValues(platform);
    const v = values.includes(value as ChatKind) ? value : values[0];
    return <Select value={v} onChange={onChange} options={values.map(k => ({ value: k, label: kindLabel(t, k) }))} style={{ width: '100%' }} />;
}
