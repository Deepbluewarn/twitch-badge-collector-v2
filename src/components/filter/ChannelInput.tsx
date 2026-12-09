import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Field, TextInput } from '@/ui';
import { requestChzzkApiAccess } from '@/api/chzzk-channel';
import { ChannelAvatar, ChannelSearch } from './ChannelSearch';
import s from './ChannelInput.module.css';

/**
 * 필터의 채널 지정 칸 — 채널 수정 대화상자, 새 필터 추가(기본·고급)가 같이 쓴다.
 *
 * 치지직은 검색 하나만 — 검색 권한을 거절했을 때만 ID·이름 칸을 대신 준다. 칸 옆 검색 버튼으로 권한을 다시 요청한다.
 * 트위치는 검색이 없어 처음부터 두 칸.
 * 고른 채널은 칩 하나로 보인다 — 고를 칸이 없으니 ID를 잘못 고칠 일도 없다. ✕로 지우면 다시 검색이나 입력 칸.
 * 검색 모드에서는 사진 없이 ID만 있는 채널(예전에 칸에 직접 쓴 것)도 칩으로 보인다. 안 그러면 지정된 채널이 안 보인다.
 */
export interface ChannelValue { id: string; name: string; image?: string }
export const EMPTY_CHANNEL: ChannelValue = { id: '', name: '' };

/** 채널 주소를 붙여 넣으면 채널 ID만 뽑는다. 주소가 아니면 그대로. */
export function channelIdFromInput(input: string, platform: string): string {
    const v = input.trim();
    if (platform === 'chzzk') {
        const m = v.match(/chzzk\.naver\.com\/(?:live\/)?([0-9a-f]{32})/i);
        if (m) return m[1];
    } else if (platform === 'twitch') {
        const m = v.match(/twitch\.tv\/(?:popout\/)?([A-Za-z0-9_]+)/i);
        if (m) return m[1].toLowerCase();
    }
    return input;
}

export function ChannelInput({ platform, value, onChange, onPick, row, autoFocus }: {
    platform: string;
    value: ChannelValue;
    onChange: (v: ChannelValue) => void;
    /** 검색에서 고른 채널. 없으면 onChange로 (목록 줄의 작은 창은 고르면 바로 저장한다) */
    onPick?: (v: ChannelValue) => void;
    /** 처음 보이는 칸(검색이나 ID)에 포커스 */
    autoFocus?: boolean;
    /** ID·이름 칸을 가로로 (새 필터 추가). 기본은 세로 (대화상자). */
    row?: boolean;
}) {
    const { t } = useTranslation();
    const [denied, setDenied] = React.useState(false);
    const fields = platform !== 'chzzk' || denied;

    if (value.id && (value.image || !fields)) {
        return (
            <div className={s.chip}>
                <ChannelAvatar src={value.image} size={28} />
                <span className={s.text}>
                    <span className={s.name}>{value.name || value.id}</span>
                </span>
                <button type="button" className={s.clear} onClick={() => onChange(EMPTY_CHANNEL)} aria-label={t('common.remove')}>×</button>
            </div>
        );
    }
    return (
        <div className={s.stack}>
            {!fields && <ChannelSearch platform={platform} onPick={c => (onPick ?? onChange)({ id: c.id, name: c.name, image: c.imageUrl })} onDenied={() => setDenied(true)} autoFocus={autoFocus} />}
            {fields && <div className={row ? s.row : s.stack}>
                <Field label={t('common.channel_id')}>
                    <TextInput value={value.id} autoFocus={autoFocus} placeholder={t('common.channel_id_placeholder')}
                        onChange={e => onChange({ ...value, id: channelIdFromInput(e.target.value, platform), image: undefined })} />
                </Field>
                <Field label={t('common.channel_name')}>
                    <TextInput value={value.name} placeholder={t('common.channel_name_placeholder')} onChange={e => onChange({ ...value, name: e.target.value })} />
                </Field>
                {denied && platform === 'chzzk' && <Button icon="search" className={s.retry}
                    onClick={async () => { if (await requestChzzkApiAccess()) setDenied(false); }}>{t('channel_search.button')}</Button>}
            </div>}
        </div>
    );
}
