/**
 * 필터 동작 문장(src/filter/sentence.ts)을 그리고, AI로 채운 필터를 추가하기 전에 확인받는다(#53).
 * 폼에는 아무것도 더하지 않고 추가하는 순간에만 보인다. 직접 입력한 필터는 확인 없이 바로 추가한다.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Icon } from '@/ui';
import { getAdapter, getBadgeSrcSet } from '@/platform';
import type { AtomicFilterElement, CompositeFilterElement, FilterType } from '@/interfaces/filter';
import { filterSentence, type Tok } from '@/filter/sentence';
import { ChannelAvatar } from './ChannelSearch';
import s from './FilterSentence.module.css';

type Platform = CompositeFilterElement['platform'];
interface Item { type: FilterType; rows: AtomicFilterElement[] }
interface Channel { id: string; name: string; image?: string }

function Toks({ toks, platform }: { toks: Tok[]; platform: Platform }) {
    return <>{toks.map((x, i) => {
        if ('text' in x) return x.em ? <b key={i} className={x.em === 'neg' ? s.neg : undefined}>{x.text}</b> : <React.Fragment key={i}>{x.text}</React.Fragment>;
        return (
            <span key={i} className={s.chip}>
                {x.badge && <img className={s.badge} srcSet={getBadgeSrcSet(getAdapter(platform), x.badge.value)} alt="" />}
                {x.avatar && <ChannelAvatar src={x.avatar} size={16} />}
                {x.value}
            </span>
        );
    })}</>;
}

/** 필터 하나: 수집/수집 안 함 표시 + 문장 */
export function FilterSentence({ item, channel, platform }: { item: Item; channel?: Channel; platform: Platform }) {
    const { t } = useTranslation();
    const include = item.type !== 'exclude';
    return (
        <div className={s.line}>
            <span className={`${s.mark} ${include ? s.in : s.out}`}><Icon name={include ? 'check' : 'block'} size={16} /></span>
            <p className={s.text}><Toks toks={filterSentence(t, item.type, item.rows, channel)} platform={platform} /></p>
        </div>
    );
}

/** 추가 전 확인 창. ask(목록)는 "추가"를 누르면 true. 돌려받은 dialog를 화면에 그려 둬야 한다 */
export function useAddConfirm(channel: Channel, platform: Platform): [(list: Item[]) => Promise<boolean>, React.ReactNode] {
    const { t } = useTranslation();
    const [state, setState] = useState<{ list: Item[]; resolve: (ok: boolean) => void } | null>(null);
    const ask = (list: Item[]) => {
        const shown = list.filter(d => d.rows.some(r => r.value));
        return shown.length ? new Promise<boolean>(resolve => setState({ list: shown, resolve })) : Promise.resolve(true);
    };
    const close = (ok: boolean) => { state?.resolve(ok); setState(null); };
    const list = state?.list ?? [];
    const dialog = (
        <Dialog
            open={!!state}
            onClose={() => close(false)}
            width="sm"
            title={list.length > 1 ? t('filter_sentence.confirm_many', { count: list.length }) : t('filter_sentence.confirm_one')}
            actions={<>
                <Button onClick={() => close(false)}>{t('common.cancel')}</Button>
                <Button variant="primary" onClick={() => close(true)}>{t('filter_sentence.add')}</Button>
            </>}
        >
            <div className={s.list}>
                {list.map((item, i) => <FilterSentence key={i} item={item} channel={channel} platform={platform} />)}
            </div>
        </Dialog>
    );
    return [ask, dialog];
}
