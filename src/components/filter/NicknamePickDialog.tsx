/**
 * AI가 닉네임 조건이나 적용 채널을 채웠을 때 폼에 넣기 전에 띄우는 확인 창(#53 영역 5, 치지직만).
 * 값마다 치지직 검색 결과를 보여 주고 계정을 고르게 한다. 고르면 계정(userId)으로 맞아 닉네임을 바꿔도 계속 맞는다.
 * 검색어는 AI가 고른 값으로 시작하고 고칠 수 있다("홍길동"으로는 "왓구홍길동"이 안 나온다).
 * 검색에 안 나오는 시청자도 많아서(실측 5명 중 2명) 닉네임은 글자로 두는 길도 같은 무게로 둔다. 채널은 ID가 있어야 해서 건너뛰기만.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Spinner, TextInput } from '@/ui';
import { canReachChzzkApi, requestChzzkApiAccess, searchChzzkChannels, type ChzzkChannel } from '@/api/chzzk-channel';
import { verifiedMarkUrl } from '@/platform/chzzk-verified';
import { ChannelAvatar } from './ChannelSearch';
import s from './NicknamePickDialog.module.css';

export interface PickItem { kind: 'name' | 'channel'; value: string }
/** 고른 계정, 고친 닉네임 글자, 건너뜀(null) */
export type Pick = ChzzkChannel | string | null;
export type Picks = Record<string, Pick>;
export const pickKey = (item: PickItem) => `${item.kind}:${item.value}`;

export function NicknamePickDialog({ items, onDone }: { items: PickItem[]; onDone: (picks: Picks) => void }) {
    const { t } = useTranslation();
    const [picks, setPicks] = useState<Picks>({});
    const [index, setIndex] = useState(0);
    const [access, setAccess] = useState<boolean | null>(null);
    const item = items[index];
    const [query, setQuery] = useState(item?.value ?? '');
    const [results, setResults] = useState<ChzzkChannel[] | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { canReachChzzkApi().then(setAccess); }, []);
    useEffect(() => { setQuery(item?.value ?? ''); }, [index]);
    // 입력이 멈추면 검색. 처음(AI가 고른 값)은 바로
    useEffect(() => {
        setResults(null);
        const q = query.trim();
        if (!access || !q) return;
        const ctrl = new AbortController();
        const timer = setTimeout(() => {
            searchChzzkChannels(q, ctrl.signal)
                .then(r => { if (!ctrl.signal.aborted) setResults(r); })
                .catch(e => { if (!ctrl.signal.aborted) { console.warn('[tbcv2] user search failed', e); setResults([]); } });
        }, q === item?.value ? 0 : 300);
        return () => { clearTimeout(timer); ctrl.abort(); };
    }, [query, access]);

    if (!item) return null;
    const choose = (p: Pick) => {
        const next = { ...picks, [pickKey(item)]: p };
        if (index + 1 < items.length) { setPicks(next); setIndex(index + 1); }
        else onDone(next);
    };
    // 창을 닫으면 남은 값은 건너뛴다(닉네임은 AI가 고른 글자 그대로)
    const close = () => onDone({ ...Object.fromEntries(items.map(i => [pickKey(i), null])), ...picks });
    const channel = item.kind === 'channel';
    const title = t(channel ? 'nickname_pick.channel_title' : 'nickname_pick.title', { name: item.value });

    return (
        <Dialog open onClose={close} width="sm"
            title={items.length > 1 ? `${title} ${index + 1}/${items.length}` : title}
            actions={channel
                ? <Button onClick={() => choose(null)}>{t('nickname_pick.channel_skip')}</Button>
                : <Button onClick={() => choose(query.trim() || item.value)}>{t('nickname_pick.keep_text')}</Button>}>
            <TextInput ref={inputRef} lead="search" value={query} onChange={e => setQuery(e.target.value)} className={s.query}
                aria-label={t('channel_search.button')} trail={access && query.trim() && results === null ? <Spinner /> : undefined} />
            {access === false ? (
                // 목록이 뜰 자리를 흐린 빈 목록으로 보여 주고 그 위에 검색 버튼. 누르면 이 자리에 목록이 뜬다
                <div className={s.locked}>
                    <ul className={s.ghost} aria-hidden>
                        {[0, 1, 2].map(i => <li key={i}><span className={s.ghostAvatar} /><span className={s.ghostName} /></li>)}
                    </ul>
                    <Button variant="primary" icon="search" className={s.allow}
                        onClick={async () => { if (await requestChzzkApiAccess()) setAccess(true); }}>
                        {t('user_search.allow')}
                    </Button>
                </div>
            ) : results === null ? (
                <div className={s.list} />
            ) : results.length === 0 ? (
                <p className={s.empty}>{t('nickname_pick.no_result', { name: query.trim() })}</p>
            ) : (
                <ul className={s.list}>
                    {results.map(c => (
                        <li key={c.id}>
                            <button type="button" className={s.item} onClick={() => choose(c)}>
                                <ChannelAvatar src={c.imageUrl} size={28} />
                                <span className={s.name}>{c.name}</span>
                                {c.verified && <img src={verifiedMarkUrl(c.verified)} alt="" className={s.verified} />}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </Dialog>
    );
}
