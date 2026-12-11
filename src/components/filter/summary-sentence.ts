/**
 * PROTOTYPE (버릴 코드): 필터 동작 문장 만들기. 화면 없이 부를 수 있게 SummaryPrototype에서 뗐다.
 * scripts로 모든 조합을 뽑아 검토한다.
 *
 * 조건은 "~고"로 잇고 마지막만 "~ㄴ/는"으로 끝내 끝 이름("채팅")을 꾸민다: 배지가 있고 'ㅋㅋ' 글자가 포함된 채팅.
 * 채팅 종류(있음)는 꾸밈말이 아니라 끝 이름 자리를 바꾼다: 배지가 있는 후원 채팅.
 * 조사는 받침에 따라 갈리지 않는 자리에만 붙인다(값 뒤에는 "배지가", "닉네임", "글자가"처럼 고정된 말을 둔다).
 */
import type { AtomicFilterElement, FilterType } from '@/interfaces/filter';

export interface ChannelLike { id: string; name: string }

export const CAT: Record<string, string> = { badge: '배지', name: '닉네임', keyword: '글자', kind: '채팅 종류' };
export const badgeName = (r: AtomicFilterElement) => (r.badgeName ?? r.value).replace(/^[^:]*: /, '');
export const filled = (rows: AtomicFilterElement[]) => rows.filter(r => r.value);
export const yes = (r: AtomicFilterElement) => r.type !== 'exclude';

/** 채팅 종류 있음: 끝 이름 자리 [칩, 나머지]. clause면 그 자체로 꾸밈말이라 앞 조건을 모두 이음꼴로 */
const KIND_HEAD: Record<string, { chip: string; rest: string; clause?: boolean }> = {
    donation: { chip: '후원', rest: ' 채팅' },
    subscription: { chip: '구독 알림', rest: ' 채팅' },
    bits: { chip: '비트 응원', rest: ' 채팅' },
    emote_only: { chip: '이모티콘만', rest: ' 있는 채팅', clause: true },
};
export const kindChip = (v: string) => KIND_HEAD[v]?.chip ?? v;

/** 조건 한 조각. 글로 쓸 때는 quote(chip) + after + word, 화면에서는 chip을 칩으로 */
export interface Seg { r: AtomicFilterElement; chip: string; quote: boolean; after: string; word: string; neg: boolean }

/** [이음꼴, 끝맺음꼴] */
type Forms = [string, string];
function seg(r: AtomicFilterElement, last: boolean): Seg {
    const pick = (f: Forms) => f[last ? 1 : 0];
    const y = yes(r);
    switch (r.category) {
        case 'badge': return { r, chip: badgeName(r), quote: false, after: ' 배지가 ', word: pick(y ? ['있고', '있는'] : ['없고', '없는']), neg: !y };
        case 'name': return { r, chip: r.value, quote: true, after: ' 닉네임', word: pick(y ? ['이고', '인'] : ['이 아니고', '이 아닌']), neg: !y };
        case 'keyword': return { r, chip: r.value, quote: true, after: ' 글자가 ', word: pick(y ? ['포함되어 있고', '포함된'] : ['포함되지 않고', '포함되지 않은']), neg: !y };
        case 'kind':
            // 이모티콘만 없음은 "이모티콘만 있지는 않은" 대신 같은 뜻의 긍정으로(이모티콘이 아닌 텍스트가 하나라도 있다)
            if (r.value === 'emote_only') return { r, chip: '', quote: false, after: '', word: pick(['텍스트가 포함되어 있고', '텍스트가 포함된']), neg: false };
            return { r, chip: kindChip(r.value), quote: false, after: '이 ', word: pick(['아니고', '아닌']), neg: true };
        default: return { r, chip: r.value, quote: true, after: ` ${r.category}`, word: pick(y ? ['이고', '인'] : ['이 아니고', '이 아닌']), neg: !y };
    }
}

/** 꾸밈 조각들과 끝 이름 자리(있음인 채팅 종류) */
export function phrase(rows: AtomicFilterElement[]) {
    const list = filled(rows);
    const headRow = list.find(r => r.category === 'kind' && yes(r));
    const head = headRow ? KIND_HEAD[headRow.value] ?? { chip: headRow.value, rest: ' 채팅' } : undefined;
    const mods = list.filter(r => r !== headRow);
    const segs = mods.map((r, i) => seg(r, i === mods.length - 1 && !head?.clause));
    return { segs, head, empty: !list.length };
}

export const segText = (s: Seg) => `${s.quote ? `'${s.chip}'` : s.chip}${s.after}${s.word}`;
export const where = (channel?: ChannelLike) => channel?.id ? `'${channel.name || channel.id}' 채널에서 ` : '';

export function sentence(type: FilterType, rows: AtomicFilterElement[], channel?: ChannelLike): string {
    const { segs, head, empty } = phrase(rows);
    if (empty) return '';
    const who = [...segs.map(segText), head ? head.chip + head.rest : '채팅'].join(' ');
    return type === 'exclude' ? `${where(channel)}${who}은 수집하지 않습니다.` : `${where(channel)}${who}을 수집합니다.`;
}
