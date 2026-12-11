/**
 * PROTOTYPE (버릴 코드): AI로 채운 필터의 동작을 풀어 보여 주는 시안 5개. 설정 페이지 ?variant=a..e, 아래 띠의 화살표나 ←→ 키로 바꾼다.
 *  a: 문장 상자, 폼 위
 *  b: 폼 안 "아래 목록을 모두 만족하는 채팅에 적용됩니다." 자리, AI로 채운 칸과 같은 보라 표시
 *  c: AI 카드 안, 입력 칸 아래에 만든 필터 문장
 *  d: 초안 띠(칩)를 문장 목록으로. 줄을 누르면 그 필터를 폼에 띄운다
 *  e: 문장이 곧 편집기. "있는/없는", "수집합니다/수집하지 않습니다"를 눌러 바꾼다
 *  f: 폼에는 아무것도 없고, 필터 추가를 누르면 확인 창에 문장을 보여 준다
 * ?demo=1..4 로 예시 초안을 채워 추가 창을 연다(Jev를 부르지 않는다). 문장은 한국어만.
 */
import { createContext, Fragment, useContext, useEffect } from 'react';
import { nanoid } from 'nanoid';
import type { AtomicFilterElement, FilterType } from '@/interfaces/filter';
import type { FilterDraft } from '@/filter/ai-json';
import { badgeToFilter } from './utils/badge-utils';
import type { ChannelValue } from './ChannelInput';
import type { FilterDrafts } from './AiDrafts';

const VARIANTS = ['a', 'b', 'c', 'd', 'e', 'f'] as const;
export type SummaryVariant = (typeof VARIANTS)[number];
const NAMES: Record<SummaryVariant, string> = { a: '문장 상자, 폼 위', b: '폼 안 + AI 표시', c: 'AI 카드 안', d: '초안 띠를 문장 목록으로', e: '문장이 곧 편집기', f: '추가할 때 확인 창' };
const q = () => new URLSearchParams(location.search);
export const readVariant = (): SummaryVariant => { const v = q().get('variant') as SummaryVariant; return VARIANTS.includes(v) ? v : 'a'; };
export const SummaryContext = createContext<SummaryVariant>('a');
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

const KIND: Record<string, string> = { donation: '후원', subscription: '구독 알림', bits: '비트 응원', emote_only: '이모티콘만 있는 채팅' };
const badgeName = (r: AtomicFilterElement) => (r.badgeName ?? r.value).replace(/^[^:]*: /, '');

/** 조건 하나를 [앞말, 있는 쪽 꼴, 없는 쪽 꼴]로. 받침에 따라 갈리는 조사는 피한다 */
function parts(r: AtomicFilterElement): [string, string, string] {
    switch (r.category) {
        case 'badge': return [`${badgeName(r)} 배지가 `, '있는', '없는'];
        case 'name': return [`'${r.value}' 닉네임`, '인', '이 아닌'];
        case 'keyword': return [`'${r.value}' 글자가 `, '들어간', '없는'];
        case 'kind': return r.value === 'emote_only' ? ['이모티콘만 ', '있는', '있지는 않은'] : [`${KIND[r.value] ?? r.value} 채팅`, '인', '이 아닌'];
        default: return [`${r.category} '${r.value}'`, '인', '이 아닌'];
    }
}
const clause = (r: AtomicFilterElement) => { const [a, yes, no] = parts(r); return a + (r.type === 'exclude' ? no : yes); };
const filled = (rows: AtomicFilterElement[]) => rows.filter(r => r.value);
const where = (channel?: ChannelValue) => channel?.id ? `'${channel.name || channel.id}' 채널에서 ` : '';

export function sentence(type: FilterType, rows: AtomicFilterElement[], channel?: ChannelValue): string {
    const list = filled(rows);
    if (!list.length) return '';
    if (type === 'sleep') return '비활성화된 필터입니다.';
    const who = `${list.map(clause).join(', ')} 채팅`;
    return type === 'exclude' ? `${where(channel)}${who}은 수집하지 않습니다. 다른 필터로 수집되는 채팅에서도 빠집니다.` : `${where(channel)}${who}을 수집합니다.`;
}
/** 폼에 띄운 것은 고친 그대로, 나머지는 초안 그대로 */
const allDrafts = (d: FilterDrafts) => d.drafts.map((x, i) => i === d.active ? { ...x, type: d.type, rows: d.rows } : x);

const box: React.CSSProperties = { borderRadius: 8, padding: '10px 12px', fontSize: 14, lineHeight: 1.6, background: 'var(--ui-soft, rgba(127,127,127,.08))', color: 'var(--ui-ink)' };
const label: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: 'var(--ui-muted)', marginBottom: 2 };

/** a: 폼 위 문장 상자 */
export function SummaryTop({ on, type, rows, channel }: { on: boolean; type: FilterType; rows: AtomicFilterElement[]; channel: ChannelValue }) {
    if (useSummaryVariant() !== 'a' || !on || !filled(rows).length) return null;
    return <div style={box}>{sentence(type, rows, channel)}</div>;
}

/** b: 폼 안 고정 안내 자리. AI로 채웠으면 이 필터의 문장을 AI 표시로, 아니면 원래 안내 */
export function InlineSummary({ on, type, rows, channel, fallback, className }: { on: boolean; type: FilterType; rows: AtomicFilterElement[]; channel: ChannelValue; fallback: string; className?: string }) {
    const text = useSummaryVariant() === 'b' && on ? sentence(type, rows, channel) : '';
    if (!text) return <p className={className}>{fallback}</p>;
    return (
        <div data-ai="">
            <p className={className} style={{ border: '1px solid var(--ui-line)', background: 'var(--ui-paper)', borderRadius: 8, padding: '8px 12px', color: 'var(--ui-ink)', fontSize: 14 }}>{text}</p>
        </div>
    );
}

/** c: AI 카드 안, 입력 칸 아래. 입력한 문장과 만든 필터를 나란히 맞춰 보게 */
export function CardEcho({ drafts, channel }: { drafts: FilterDrafts; channel: ChannelValue }) {
    if (useSummaryVariant() !== 'c' || !drafts.on) return null;
    const list = allDrafts(drafts).map(d => sentence(d.type, d.rows, channel)).filter(Boolean);
    if (!list.length) return null;
    return (
        <div style={{ borderTop: '1px solid rgba(127,127,127,.25)', paddingTop: 10, marginTop: 2 }}>
            <div style={label}>만든 필터</div>
            {list.length === 1 ? <div style={{ fontSize: 14 }}>{list[0]}</div>
                : <ol style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{list.map((x, i) => <li key={i}>{x}</li>)}</ol>}
        </div>
    );
}

/** d: 초안 띠 대신. 한 줄에 필터 하나, 누르면 그 필터를 폼에 */
export function SentenceBar({ drafts, channel }: { drafts: FilterDrafts; channel: ChannelValue }) {
    if (!drafts.on) return null;
    const list = allDrafts(drafts);
    return (
        <div style={{ ...box, padding: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {list.map((d, i) => {
                const on = i === drafts.active;
                return (
                    <button key={i} type="button" onClick={() => !on && drafts.pick(i)} aria-pressed={on}
                        style={{ display: 'flex', gap: 10, alignItems: 'baseline', textAlign: 'left', border: on ? '1px solid rgba(127,127,127,.35)' : '1px solid transparent', borderRadius: 6,
                            padding: '7px 10px', background: on ? 'var(--ui-paper)' : 'transparent', color: 'var(--ui-ink)', font: 'inherit', fontSize: 14, cursor: on ? 'default' : 'pointer' }}>
                        {list.length > 1 && <span style={{ fontWeight: 700, color: 'var(--ui-muted)' }}>{i + 1}</span>}
                        <span>{sentence(d.type, d.rows, channel) || '조건이 없습니다.'}</span>
                    </button>
                );
            })}
        </div>
    );
}

/** e: 문장이 곧 편집기. 굵은 말은 값, 밑줄 말은 눌러 반대로 */
export function MadLib({ on, type, setType, rows, setRows, channel }: { on: boolean; type: FilterType; setType: (t: FilterType) => void; rows: AtomicFilterElement[]; setRows: (r: AtomicFilterElement[]) => void; channel: ChannelValue }) {
    if (useSummaryVariant() !== 'e' || !on || !filled(rows).length) return null;
    const tog: React.CSSProperties = { border: 0, padding: '0 2px', background: 'transparent', color: 'var(--ui-ink)', font: 'inherit', fontWeight: 700, cursor: 'pointer',
        textDecoration: 'underline dashed', textUnderlineOffset: 4, textDecorationColor: '#9b6bff' };
    const flip = (id: string) => setRows(rows.map(r => r.id === id ? { ...r, type: r.type === 'exclude' ? 'include' : 'exclude' } : r));
    const list = filled(rows);
    const include = type !== 'exclude';
    return (
        <div style={{ ...box, fontSize: 15 }}>
            {where(channel)}
            {list.map((r, i) => {
                const [a, yes, no] = parts(r);
                return (
                    <Fragment key={r.id}>
                        {i > 0 && ', '}{a}<button type="button" style={tog} onClick={() => flip(r.id)}>{r.type === 'exclude' ? no : yes}</button>
                    </Fragment>
                );
            })}
            {' 채팅'}{include ? '을 ' : '은 '}
            <button type="button" style={tog} onClick={() => setType(include ? 'exclude' : 'include')}>{include ? '수집합니다' : '수집하지 않습니다'}</button>.
        </div>
    );
}

/** 아래 띠: ← 이전, 이름, 다음 →. 키보드 ←→도(입력 칸에 있을 때는 빼고) */
export function VariantBar({ variant, onChange }: { variant: SummaryVariant; onChange: (v: SummaryVariant) => void }) {
    const i = VARIANTS.indexOf(variant);
    const go = (d: number) => onChange(VARIANTS[(i + d + VARIANTS.length) % VARIANTS.length]);
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement;
            if (el.closest('input, textarea, [contenteditable]')) return;
            if (e.key === 'ArrowLeft') go(-1);
            if (e.key === 'ArrowRight') go(1);
        };
        addEventListener('keydown', key);
        return () => removeEventListener('keydown', key);
    });
    const btn: React.CSSProperties = { border: 0, borderRadius: 999, width: 32, height: 32, background: 'transparent', color: '#eee', fontSize: 16, cursor: 'pointer' };
    return (
        <div style={{ position: 'fixed', bottom: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 2000, display: 'flex', alignItems: 'center', gap: 4, padding: 4,
            borderRadius: 999, background: '#111', boxShadow: '0 6px 20px rgba(0,0,0,.35)', color: '#eee', fontSize: 13, fontWeight: 700 }}>
            <button type="button" style={btn} onClick={() => go(-1)} aria-label="이전 시안">←</button>
            <span style={{ padding: '0 8px', whiteSpace: 'nowrap' }}><span style={{ color: '#ffd400' }}>{variant.toUpperCase()}</span> {NAMES[variant]}</span>
            <button type="button" style={btn} onClick={() => go(1)} aria-label="다음 시안">→</button>
        </div>
    );
}

/** f: 확인 창 본문 */
export function confirmBody(list: { type: FilterType; rows: AtomicFilterElement[] }[], channel: ChannelValue): React.ReactNode {
    const lines = list.map(d => sentence(d.type, d.rows, channel)).filter(Boolean);
    return lines.length === 1 ? <p style={{ margin: 0 }}>{lines[0]}</p> : <ol style={{ margin: 0, paddingLeft: 18 }}>{lines.map((x, i) => <li key={i}>{x}</li>)}</ol>;
}
