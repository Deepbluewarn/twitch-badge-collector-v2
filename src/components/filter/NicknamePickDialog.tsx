/**
 * AI가 닉네임 조건을 채웠을 때 폼에 넣기 전에 띄우는 확인 창(#53 영역 5, 치지직만).
 * 닉네임마다 치지직 검색 결과를 보여 주고 사람을 고르게 한다. 고르면 사람(userId)으로 맞아 닉네임을 바꿔도 계속 맞는다.
 * 검색에 안 나오는 시청자도 많아서(실측 5명 중 2명) 글자로 두는 길도 같은 무게로 둔다.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Spinner } from '@/ui';
import { canReachChzzkApi, requestChzzkApiAccess, searchChzzkChannels, type ChzzkChannel } from '@/api/chzzk-channel';
import { verifiedMarkUrl } from '@/platform/chzzk-verified';
import { ChannelAvatar } from './ChannelSearch';
import s from './NicknamePickDialog.module.css';

/** 닉네임마다 고른 사람. 글자로 두면 null */
export type NicknamePicks = Record<string, ChzzkChannel | null>;

export function NicknamePickDialog({ names, onDone }: { names: string[]; onDone: (picks: NicknamePicks) => void }) {
    const { t } = useTranslation();
    const [picks, setPicks] = useState<NicknamePicks>({});
    const [index, setIndex] = useState(0);
    const [access, setAccess] = useState<boolean | null>(null);
    const [results, setResults] = useState<ChzzkChannel[] | null>(null);
    const name = names[index];

    useEffect(() => { canReachChzzkApi().then(setAccess); }, []);
    useEffect(() => {
        setResults(null);
        if (!access || !name) return;
        const ctrl = new AbortController();
        searchChzzkChannels(name, ctrl.signal)
            .then(r => { if (!ctrl.signal.aborted) setResults(r); })
            .catch(e => { if (!ctrl.signal.aborted) { console.warn('[tbcv2] user search failed', e); setResults([]); } });
        return () => ctrl.abort();
    }, [name, access]);

    const choose = (c: ChzzkChannel | null) => {
        const next = { ...picks, [name]: c };
        if (index + 1 < names.length) { setPicks(next); setIndex(index + 1); }
        else onDone(next);
    };
    // 창을 닫으면 남은 닉네임은 글자로 둔다
    const close = () => onDone({ ...Object.fromEntries(names.map(n => [n, null])), ...picks });

    return (
        <Dialog open onClose={close} width="sm"
            title={names.length > 1 ? `${t('nickname_pick.title', { name })} ${index + 1}/${names.length}` : t('nickname_pick.title', { name })}
            actions={<Button onClick={() => choose(null)}>{t('nickname_pick.keep_text')}</Button>}>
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
                <Spinner />
            ) : results.length === 0 ? (
                <p className={s.empty}>{t('nickname_pick.no_result', { name })}</p>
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
