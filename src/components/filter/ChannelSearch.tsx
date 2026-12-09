import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChzzkChannel, canReachChzzkApi, requestChzzkApiAccess, searchChzzkChannels } from '@/api/chzzk-channel';
import { Button, Spinner, TextInput } from '@/ui';
import { verifiedMarkUrl } from '@/platform/chzzk-verified';
import { Dropdown } from './NicknameInput';
import s from './ChannelSearch.module.css';

/**
 * 채널 이름으로 찾아 고르기 (치지직만). 고르면 ID·이름·프로필 사진을 onPick으로 넘긴다.
 * 치지직 탭도 없고 호스트 권한도 없으면 버튼 하나만 — 누르면 브라우저가 권한을 묻고, 허용하면 검색 칸이 열린다.
 * 거절하면 onDenied — 부르는 쪽이 ID·이름 칸으로 대신한다.
 */
export function ChannelSearch({ platform, onPick, onDenied, autoFocus }: { platform: string; onPick: (c: ChzzkChannel) => void; onDenied?: () => void; autoFocus?: boolean }) {
    const { t } = useTranslation();
    const [access, setAccess] = useState<boolean | null>(null);
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<ChzzkChannel[] | null>(null);
    const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
    const inputRef = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(true);

    useEffect(() => { if (platform === 'chzzk') canReachChzzkApi().then(setAccess); }, [platform]);

    // 입력이 멈추면 검색. 앞선 요청은 취소한다.
    useEffect(() => {
        const q = query.trim();
        if (!access || !q) { setResults(null); setState('idle'); return; }
        const ctrl = new AbortController();
        const timer = setTimeout(() => {
            setState('loading');
            searchChzzkChannels(q, ctrl.signal)
                .then(r => { if (!ctrl.signal.aborted) { setResults(r); setState('idle'); } })
                .catch(e => { if (!ctrl.signal.aborted) { console.warn('[tbcv2] channel search failed', e); setState('error'); } });
        }, 300);
        return () => { clearTimeout(timer); ctrl.abort(); };
    }, [query, access]);

    if (platform !== 'chzzk' || access === null) return null;

    if (!access) {
        return (
            <Button icon="search" onClick={async () => {
                if (await requestChzzkApiAccess()) {
                    setAccess(true);
                    setTimeout(() => inputRef.current?.focus());
                } else onDenied?.();
            }}>{t('channel_search.button')}</Button>
        );
    }

    const pick = (c: ChzzkChannel) => { onPick(c); setQuery(''); };
    return (
        <div className={s.root}>
            <TextInput ref={inputRef} lead="search" value={query} autoFocus={autoFocus} onChange={e => { setQuery(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
                placeholder={t('channel_search.placeholder')} aria-label={t('channel_search.button')}
                trail={state === 'loading' ? <Spinner /> : undefined} />
            {open && query.trim() && state !== 'loading' && (state === 'error' || results) && (
                <Dropdown anchor={inputRef}>
                    {state === 'error' ? <li className={s.empty}>{t('channel_search.error')}</li>
                        : results!.length === 0 ? <li className={s.empty}>{t('channel_search.empty')}</li>
                            : results!.map(c => (
                                <li key={c.id}>
                                    <button type="button" className={s.item} onMouseDown={e => e.preventDefault()} onClick={() => pick(c)}>
                                        <ChannelAvatar src={c.imageUrl} size={28} />
                                        <span className={s.name}>{c.name}</span>
                                        {c.verified && <img src={verifiedMarkUrl(c.verified)} alt="" className={s.verified} />}
                                    </button>
                                </li>
                            ))}
                </Dropdown>
            )}
        </div>
    );
}

/** 채널 프로필 사진. 없으면 빈 동그라미. */
/**
 * 치지직 프로필 이미지는 원본이 커서(수백 px) 24px로 줄이면 가장자리가 깨진다. 이미지 서버가 줄여 주는 크기로 받는다.
 * 서버는 정해진 크기만 준다(40, 60, 120 확인, 48과 64는 404). 화면 크기의 2배를 담는 것으로
 */
export function avatarUrl(src: string, size: number) {
    if (!/^https:\/\/nng-phinf\.pstatic\.net\/[^?]+$/.test(src)) return src;
    const px = size * 2 <= 60 ? 60 : 120;
    return `${src}?type=f${px}_${px}_na`;
}

export function ChannelAvatar({ src, size = 16 }: { src?: string; size?: number }) {
    const [broken, setBroken] = useState(false);
    useEffect(() => setBroken(false), [src]);
    return src && !broken
        ? <img className={s.avatar} src={avatarUrl(src, size)} alt="" width={size} height={size} onError={() => setBroken(true)} />
        : <span className={`${s.avatar} ${s.blank}`} style={{ width: size, height: size }} aria-hidden="true" />;
}
