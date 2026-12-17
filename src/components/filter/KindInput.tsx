/**
 * 채팅 종류(kind) 조건의 값 고르기. 카테고리를 "채팅 종류"로 고르면 내용 칸 자리에 나온다.
 * 플랫폼마다 있는 종류가 다르다(PlatformAdapter.chatKinds).
 */
import { useTranslation } from 'react-i18next';
import { Select } from '@/ui';
import type { ChatKind } from '@/interfaces/filter';
import type { SettingInterface } from '@/interfaces/setting';
import { getAdapter } from '@/platform';
import { kindLabel } from '@/filter/kind-label';

type Platform = SettingInterface['platform'];

/** 목록 칩 앞 아이콘. 구독은 구독자의 채팅이 아니라 구독 알림 줄이다. 칩 글자만으로는 키워드 조건("후원 채팅")과 헷갈려 배지 그림처럼 앞에 둔다 */
export const KIND_ICON: Record<string, string> = { donation: 'paid', subscription: 'star', bits: 'diamond', emote_only: 'mood' };

export function KindValueInput({ platform, value, onChange }: { platform: Platform; value: string; onChange: (v: string) => void }) {
    const { t } = useTranslation();
    const values = getAdapter(platform).chatKinds;
    const v = values.includes(value as ChatKind) ? value : values[0];
    return <Select value={v} onChange={onChange} options={values.map(k => ({ value: k, label: kindLabel(t, k) }))} style={{ width: '100%' }} />;
}
