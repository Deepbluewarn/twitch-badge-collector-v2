/**
 * 필터가 무엇을 하는지 한 문장으로(#53). AI로 채운 필터를 추가하기 전 확인 창에 쓴다.
 * 문장 틀은 번역 파일 filter_sentence에 있고, 여기서는 조건을 조각으로 고르고 잇기만 한다.
 *
 *  - 조건은 _and 꼴로 잇고 마지막만 끝맺음꼴: "배지가 있고 'ㅋㅋ' 글자가 포함된 채팅"
 *  - 채팅 종류(있음)는 조건이 아니라 끝 이름 자리를 바꾼다: "배지가 있는 후원 채팅"(이모티콘만 있는 채팅인 채팅 방지)
 *  - 이모티콘만 없음은 같은 뜻의 긍정 "텍스트가 포함된"으로
 *  - 틀 안의 <b>, <n>은 강조와 부정 강조, {{v}}는 값 칩. 값은 칩으로 넣고 글자로 끼워 넣지 않는다
 * 조합별 문장은 sentence.test.ts가 고정한다.
 */
import type { TFunction } from 'i18next';
import type { AtomicFilterElement, FilterType } from '@/interfaces/filter';

export type Tok =
    | { text: string; em?: 'strong' | 'neg' }
    /** 값 칩. quote: 글로 쓸 때 따옴표로 감싼다(닉네임, 글자, 채널). badge는 배지 그림, avatar는 고른 사람이나 채널의 프로필 사진 */
    | { value: string; quote: boolean; badge?: AtomicFilterElement; avatar?: string };

const MARK = '\u0001';
const badgeName = (r: AtomicFilterElement) => (r.badgeName ?? r.value).replace(/^[^:]*: /, '');
const kindLabel = (t: TFunction, v: string) => t(`filter.kind.${v}`, { defaultValue: v });

/** 틀을 조각으로. 자리({{이름}})는 slots의 조각 목록으로 바꾸고, <b>, <n>은 감싼 글에 강조를 단다 */
function fill(t: TFunction, key: string, slots: Record<string, Tok[]>): Tok[] {
    const names = Object.keys(slots);
    const raw = t(`filter_sentence.${key}`, { ...Object.fromEntries(names.map(n => [n, `${MARK}${n}${MARK}`])), interpolation: { escapeValue: false } });
    const out: Tok[] = [];
    let em: 'strong' | 'neg' | undefined;
    raw.split(MARK).forEach((part, i) => {
        if (i % 2) { out.push(...(slots[part] ?? [])); return; }
        for (const piece of part.split(/(<\/?[bn]>)/)) {
            if (piece === '<b>') em = 'strong';
            else if (piece === '<n>') em = 'neg';
            else if (piece === '</b>' || piece === '</n>') em = undefined;
            else if (piece) out.push(em ? { text: piece, em } : { text: piece });
        }
    });
    return out;
}

function condition(t: TFunction, r: AtomicFilterElement, and: boolean): Tok[] {
    const has = r.type !== 'exclude';
    const form = (key: string) => `${key}${and ? '_and' : ''}`;
    switch (r.category) {
        case 'badge': return fill(t, form(has ? 'badge_has' : 'badge_lacks'), { v: [{ value: badgeName(r), quote: false, badge: r }] });
        case 'name': return fill(t, form(has ? 'name_has' : 'name_lacks'), { v: [{ value: r.value, quote: true, ...(r.userImage ? { avatar: r.userImage } : {}) }] });
        case 'kind':
            if (r.value === 'emote_only') return fill(t, form('text_has'), {});
            return fill(t, form(`kind_not.${r.value}`), { v: [{ value: kindLabel(t, r.value), quote: false }] });
        default: return fill(t, form(has ? 'keyword_has' : 'keyword_lacks'), { v: [{ value: r.value, quote: true }] });
    }
}

/** 값이 있는 조건으로 만든 문장 조각. 조건이 없으면 빈 목록 */
export function filterSentence(t: TFunction, type: FilterType, rows: AtomicFilterElement[], channel?: { id: string; name: string; image?: string }): Tok[] {
    const list = rows.filter(r => r.value);
    if (!list.length) return [];
    const headRow = list.find(r => r.category === 'kind' && r.type !== 'exclude');
    const mods = list.filter(r => r !== headRow);
    // "이모티콘만 있는 채팅"처럼 끝 이름 자리가 꾸밈말로 시작하면 앞 조건은 모두 이음꼴
    const clauseHead = headRow?.value === 'emote_only';
    const modToks = mods.flatMap((r, i) => [
        ...(i ? fill(t, 'join', {}) : []),
        ...condition(t, r, i < mods.length - 1 || clauseHead),
    ]);
    const head = headRow
        ? fill(t, clauseHead ? 'head_emote_only' : 'head_kind', { v: [{ value: kindLabel(t, headRow.value), quote: false }] })
        : fill(t, 'head_chat', {});
    const who = mods.length ? fill(t, 'who', { mods: modToks, head }) : head;
    const where = channel?.id ? fill(t, 'where', { v: [{ value: channel.name || channel.id, quote: true, ...(channel.image ? { avatar: channel.image } : {}) }] }) : [];
    return fill(t, type === 'exclude' ? 'skip' : 'collect', { who, where });
}

/** 글로만. 테스트와 읽기 도구용 */
export const sentenceText = (toks: Tok[]) => toks.map(x => 'text' in x ? x.text : x.quote ? `'${x.value}'` : x.value).join('');
