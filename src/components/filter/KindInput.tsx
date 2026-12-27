/**
 * 채팅 종류(kind) 조건의 값 고르기. 카테고리를 "채팅 종류"로 고르면 내용 칸 자리에 나온다.
 * 플랫폼마다 있는 종류가 다르다(PlatformAdapter.chatKinds).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, TextInput } from '@/ui';
import { MIN_KINDS, type AtomicFilterElement, type ChatKind } from '@/interfaces/filter';
import type { SettingInterface } from '@/interfaces/setting';
import { getAdapter } from '@/platform';
import { kindLabel } from '@/filter/kind-label';
import { toMin, withMin } from '@/filter/kind-min';

type Platform = SettingInterface['platform'];

/** 목록 칩 앞 아이콘. 구독은 구독자의 채팅이 아니라 구독 알림 줄이다. 칩 글자만으로는 키워드 조건("후원 채팅")과 헷갈려 배지 그림처럼 앞에 둔다 */
export const KIND_ICON: Record<string, string> = { donation: 'paid', subscription: 'star', subscriber: 'loyalty', bits: 'diamond', emote_only: 'mood' };

/** 수를 적지 않았을 때 칸에 보이는 값. 그 종류의 채팅을 모두 고른다는 뜻이고 min으로 저장하지 않는다 */
const MIN_DEFAULT: Record<string, string> = { donation: '0', subscriber: '1', bits: '1' };

/** 종류와, 수가 딸린 종류(MIN_KINDS)면 "N 이상" 칸. 비우면 기본값이 보이고 종류만 본다. 종류를 바꾸면 단위가 달라 수는 지운다 */
export function KindValueInput({ platform, value: row, onChange }: { platform: Platform; value: AtomicFilterElement; onChange: (v: AtomicFilterElement) => void }) {
    const { t } = useTranslation();
    // 적는 동안에는 기본값을 자리 표시로만 둔다. 값으로 두면 "1" 뒤에 12를 적어 112가 된다
    const [editing, setEditing] = useState(false);
    const values = getAdapter(platform).chatKinds;
    const v = values.includes(row.value as ChatKind) ? row.value : values[0];
    const unit = MIN_KINDS.includes(v) ? t(`filter.min_unit.${v}`) : '';
    return (
        <div style={{ display: 'flex', gap: 8 }}>
            <Select value={v} onChange={k => onChange(withMin({ ...row, value: k }, undefined))}
                options={values.map(k => ({ value: k, label: kindLabel(t, k) }))} style={{ flex: 1, minWidth: 0 }} />
            {unit && (
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                    <TextInput value={row.min ?? (editing ? '' : MIN_DEFAULT[v])} placeholder={MIN_DEFAULT[v]}
                        onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} onChange={e => onChange(withMin(row, toMin(e.target.value)))}
                        inputMode="numeric" aria-label={unit} style={{ flex: 1, minWidth: 0 }} />
                    <span style={{ whiteSpace: 'nowrap' }}>{unit}</span>
                </span>
            )}
        </div>
    );
}
