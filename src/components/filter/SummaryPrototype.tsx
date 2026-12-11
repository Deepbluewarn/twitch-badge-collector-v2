/**
 * PROTOTYPE (버릴 코드): AI로 채운 필터를 추가할 때 뜨는 확인 창의 본문 시안 3개. 설정 페이지 ?variant=1|2|3, 아래 띠의 화살표나 ←→ 키로 바꾼다.
 *  1: 필터 카드. 수집/수집 안 함 표시와 조건 줄(배지 그림, 값, 있음/없음)
 *  2: 꾸민 문장. 배지 그림, 값 칩, 없는/아닌과 동사 강조
 *  3: 예시 채팅. 이 필터에 맞는 가짜 채팅과 조건 하나씩 뒤집은 채팅이 수집되는지
 * ?demo=1..4 로 예시 초안을 채워 추가 창을 연다(Jev를 부르지 않는다). 필터 추가를 누르면 확인 창. 문장은 한국어만.
 * 앞 시안 6개(폼 위 상자, 폼 안, AI 카드, 문장 띠, 문장 편집기, 확인 창)는 prototype/filter-summary 브랜치.
 */
import { createContext, Fragment, useContext, useEffect, useState } from 'react';
import { nanoid } from 'nanoid';
import type { AtomicFilterElement, FilterType } from '@/interfaces/filter';
import type { FilterDraft } from '@/filter/ai-json';
import { Button, Dialog, Icon } from '@/ui';
import { getAdapter, getBadgeSrcSet } from '@/platform';
import { badgeToFilter } from './utils/badge-utils';
import type { ChannelValue } from './ChannelInput';
import { CAT, badgeName, filled, kindChip, phrase, sentence, where, yes } from './summary-sentence';

const VARIANTS = ['1', '2', '3'] as const;
export type SummaryVariant = (typeof VARIANTS)[number];
const NAMES: Record<SummaryVariant, string> = { 1: '필터 카드', 2: '꾸민 문장', 3: '예시 채팅' };
const q = () => new URLSearchParams(location.search);
export const readVariant = (): SummaryVariant => { const v = q().get('variant') as SummaryVariant; return VARIANTS.includes(v) ? v : '1'; };
export const SummaryContext = createContext<SummaryVariant>('1');
export const useSummaryVariant = () => useContext(SummaryContext);

const badge = (name: string, icon: string, type: FilterType = 'include'): AtomicFilterElement => ({
    ...badgeToFilter({ id: icon, channel: '역할', badgeName: name, note: '', filterType: 'include', badgeSetId: '', badgeImage: { badge_img_url_1x: `https://ssl.pstatic.net/static/nng/glive/icon/${icon}.png`, badge_img_url_2x: '', badge_img_url_4x: '' } }, 'chzzk'),
    type,
});
const row = (category: AtomicFilterElement['category'], value: string, type: FilterType = 'include'): AtomicFilterElement => ({ id: nanoid(), category, value, type });
const DEMOS: Record<string, FilterDraft[]> = {
    // "이모티콘만 있는 채팅 빼고 나머지 다 모아"를 정반대로 만든 것(12-11 고치기 전)
    1: [{ type: 'include', rows: [row('kind', 'emote_only')] }],
    // "스트리머 채팅 말고 다 보여줘"
    2: [{ type: 'include', rows: [badge('스트리머', 'streamer', 'exclude')] }],
    // "매니저 아닌데 ㅋㅋ 쓴 사람"
    3: [{ type: 'include', rows: [badge('채널 관리자', 'manager', 'exclude'), row('keyword', 'ㅋㅋ')] }],
    // "매니저 채팅 모으고, 'ㅋㅋ' 들어간 채팅은 빼"
    4: [{ type: 'include', rows: [badge('채널 관리자', 'manager')] }, { type: 'exclude', rows: [row('keyword', 'ㅋㅋ')] }],
};
export const readDemo = (): FilterDraft[] | null => DEMOS[q().get('demo') ?? ''] ?? null;

function BadgeImg({ r, size = 18 }: { r: AtomicFilterElement; size?: number }) {
    return <img srcSet={getBadgeSrcSet(getAdapter('chzzk'), r.value)} width={size} height={size} alt="" style={{ verticalAlign: '-4px', borderRadius: 4 }} />;
}

type Item = { type: FilterType; rows: AtomicFilterElement[] };
const INK = 'var(--ui-ink)';
const MUTE = 'var(--ui-muted)';
const SOFT = 'rgba(127,127,127,.08)';
const LINE = 'rgba(127,127,127,.25)';
/** 폼의 수집/제외 버튼과 같은 꼴 */
function ActionTag({ include }: { include: boolean }) {
    return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 24, padding: '0 9px', borderRadius: 6, fontSize: 13, fontWeight: 700,
            background: include ? '#d9efe1' : '#f1e1dc', color: include ? '#1d6b3c' : '#9a3412' }}>
            <Icon name={include ? 'check' : 'block'} size={15} />{include ? '수집' : '수집 안 함'}
        </span>
    );
}

/** 1: 필터 카드 */
function Cards({ list, channel }: { list: Item[]; channel: ChannelValue }) {
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {list.map((d, i) => (
                <div key={i} style={{ border: `1px solid ${LINE}`, borderRadius: 10, overflow: 'hidden' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: SOFT }}>
                        {list.length > 1 && <b style={{ color: MUTE }}>{i + 1}</b>}
                        <ActionTag include={d.type !== 'exclude'} />
                        {channel.id && <span style={{ fontSize: 13, color: MUTE }}>{channel.name || channel.id} 채널에서만</span>}
                    </div>
                    {filled(d.rows).map(r => (
                        <div key={r.id} style={{ display: 'grid', gridTemplateColumns: '72px 1fr auto', alignItems: 'center', gap: 8, padding: '8px 12px', borderTop: `1px solid ${LINE}`, fontSize: 14 }}>
                            <span style={{ color: MUTE, fontSize: 13 }}>{CAT[r.category] ?? r.category}</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                                {r.category === 'badge' && <BadgeImg r={r} />}{r.category === 'badge' ? badgeName(r) : r.category === 'kind' ? kindChip(r.value) : `'${r.value}'`}
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 700, color: yes(r) ? INK : '#9a3412' }}>{yes(r) ? (r.category === 'keyword' ? '들어감' : '있음') : (r.category === 'keyword' || r.category === 'badge' ? '없음' : '아님')}</span>
                        </div>
                    ))}
                </div>
            ))}
        </div>
    );
}

/** 2: 꾸민 문장 */
function Rich({ list, channel }: { list: Item[]; channel: ChannelValue }) {
    const chip: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 4, padding: '0 7px', borderRadius: 6, background: SOFT, border: `1px solid ${LINE}`, fontWeight: 600, lineHeight: '22px' };
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {list.map((d, i) => {
                const include = d.type !== 'exclude';
                return (
                    <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                        <span style={{ flex: 'none', width: 28, height: 28, borderRadius: 999, display: 'grid', placeItems: 'center', background: include ? '#d9efe1' : '#f1e1dc', color: include ? '#1d6b3c' : '#9a3412' }}>
                            <Icon name={include ? 'check' : 'block'} size={16} />
                        </span>
                        <div style={{ fontSize: 15, lineHeight: '28px' }}>
                            {where(channel)}
                            {(() => {
                                const { segs, head } = phrase(d.rows);
                                return <>
                                    {segs.map(g => <Fragment key={g.r.id}>
                                        {g.chip && <span style={chip}>{g.r.category === 'badge' && <BadgeImg r={g.r} size={16} />}{g.chip}</span>}{g.after}<b style={g.neg ? { color: '#9a3412' } : {}}>{g.word}</b>{' '}
                                    </Fragment>)}
                                    {head ? <><span style={chip}>{head.chip}</span>{head.rest}</> : '채팅'}
                                </>;
                            })()}
                            {include ? '을 ' : '은 '}<b>{include ? '수집합니다' : '수집하지 않습니다'}</b>.
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

/** 3: 예시 채팅. 조건을 모두 맞춘 채팅 하나와, 조건을 하나씩 뒤집은 채팅 */
type Chat = { badge?: AtomicFilterElement; nick: string; text: string };
function chatFor(rows: AtomicFilterElement[], flip?: string): Chat {
    const c: Chat = { nick: '시청자', text: '오늘 방송 재밌다' };
    for (const r of rows) {
        const want = r.id === flip ? !yes(r) : yes(r);
        if (r.category === 'badge' && want) { c.badge = r; c.nick = badgeName(r) === '스트리머' ? '방송인' : '매니저'; }
        if (r.category === 'name') c.nick = want ? r.value : '시청자';
        if (r.category === 'keyword' && want) c.text = `${r.value} ${c.text}`;
        if (r.category === 'kind' && want) c.text = r.value === 'emote_only' ? '😀😀😀' : r.value === 'donation' ? `💰 1,000원 후원 ${c.text}` : r.value === 'subscription' ? '⭐ 3개월째 구독' : c.text;
    }
    return c;
}
function ChatLine({ c, mark }: { c: Chat; mark: 'in' | 'out' | 'other' }) {
    const tag = mark === 'in' ? { t: '수집', bg: '#d9efe1', fg: '#1d6b3c', icon: 'check' } : mark === 'out' ? { t: '수집 안 함', bg: '#f1e1dc', fg: '#9a3412', icon: 'block' } : { t: '이 필터와 무관', bg: SOFT, fg: MUTE, icon: 'remove' };
    return (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: 8, background: SOFT, fontSize: 14 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                {c.badge && <BadgeImg r={c.badge} size={16} />}<b>{c.nick}</b><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.text}</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12, fontWeight: 700, padding: '2px 8px', borderRadius: 6, background: tag.bg, color: tag.fg, whiteSpace: 'nowrap' }}>
                <Icon name={tag.icon} size={14} />{tag.t}
            </span>
        </div>
    );
}
function Examples({ list, channel }: { list: Item[]; channel: ChannelValue }) {
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {list.map((d, i) => {
                const include = d.type !== 'exclude';
                const rows = filled(d.rows);
                return (
                    <div key={i}>
                        <div style={{ fontSize: 13, color: MUTE, marginBottom: 6 }}>{list.length > 1 && <b>{i + 1} </b>}{sentence(d.type, d.rows, channel)}</div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <ChatLine c={chatFor(rows)} mark={include ? 'in' : 'out'} />
                            {rows.map(r => <ChatLine key={r.id} c={chatFor(rows, r.id)} mark={include ? 'out' : 'other'} />)}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

/** 필터 추가 전에 띄우는 확인 창. ask(목록)는 추가하면 true */
export function useAddConfirm(channel: ChannelValue): [(list: Item[]) => Promise<boolean>, React.ReactNode] {
    const variant = useSummaryVariant();
    const [state, setState] = useState<{ list: Item[]; resolve: (ok: boolean) => void } | null>(null);
    const ask = (list: Item[]) => new Promise<boolean>(resolve => setState({ list: list.filter(d => filled(d.rows).length), resolve }));
    const close = (ok: boolean) => { state?.resolve(ok); setState(null); };
    const list = state?.list ?? [];
    const Body = variant === '1' ? Cards : variant === '2' ? Rich : Examples;
    const dialog = (
        <Dialog open={!!state} onClose={() => close(false)} width="sm" title={list.length > 1 ? `필터 ${list.length}개를 추가합니다` : '필터를 추가합니다'}
            actions={<><Button onClick={() => close(false)}>돌아가기</Button><Button variant="primary" onClick={() => close(true)}>추가</Button></>}>
            <Body list={list} channel={channel} />
        </Dialog>
    );
    return [ask, dialog];
}

/** 아래 띠: ← 이전, 이름, 다음 →. 키보드 ←→도(입력 칸에 있을 때는 빼고) */
export function VariantBar({ variant, onChange }: { variant: SummaryVariant; onChange: (v: SummaryVariant) => void }) {
    const i = VARIANTS.indexOf(variant);
    const go = (d: number) => onChange(VARIANTS[(i + d + VARIANTS.length) % VARIANTS.length]);
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return;
            if (e.key === 'ArrowLeft') go(-1);
            if (e.key === 'ArrowRight') go(1);
        };
        addEventListener('keydown', key);
        return () => removeEventListener('keydown', key);
    });
    const btn: React.CSSProperties = { border: 0, borderRadius: 999, width: 32, height: 32, background: 'transparent', color: '#eee', fontSize: 16, cursor: 'pointer' };
    return (
        <div style={{ position: 'fixed', bottom: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 3000, display: 'flex', alignItems: 'center', gap: 4, padding: 4,
            borderRadius: 999, background: '#111', boxShadow: '0 6px 20px rgba(0,0,0,.35)', color: '#eee', fontSize: 13, fontWeight: 700 }}>
            <button type="button" style={btn} onClick={() => go(-1)} aria-label="이전 시안">←</button>
            <span style={{ padding: '0 8px', whiteSpace: 'nowrap' }}><span style={{ color: '#ffd400' }}>{variant}</span> {NAMES[variant]}</span>
            <button type="button" style={btn} onClick={() => go(1)} aria-label="다음 시안">→</button>
        </div>
    );
}
