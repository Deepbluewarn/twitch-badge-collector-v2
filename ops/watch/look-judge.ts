/** 같은 채팅의 치지직 원본과 우리가 그린 것을 견준다 (look-check.ts). 입출력 없는 순수 함수만 둔다 */
import type { Finding } from './incidents.ts';

export interface Look {
    /** 그림 파일 이름 */
    images: string[];
    texts: { text: string; color: string; size: string; weight: string; /** 글꼴 목록의 첫 이름 */ font: string }[];
    /** 카드를 넓게 칠한 색 */
    fills: string[];
    width: number;
    height: number;
}
/** kind, name: 모양이 달라지는 갈래마다 하나 (scripts/canary/look-page.ts kindOfChat) */
export interface Pair { id: string; kind: string; /** 예시면 그 예시가 속한 실제 종류 */ base?: string; name: string; host: Look; ours: Look }

/** 종류마다 마지막으로 견준 결과. 드문 종류는 다시 나올 때까지 남는다 */
export interface KindResult {
    name: string;
    at: number;
    pairs: number;
    base?: string;
    /** 다른 점: 몇 건에서, 예 하나 */
    diffs: Record<string, { n: number; sample: string }>;
    /** 두 카드를 찍은 그림 파일 (LOOKS_DIR) */
    shots?: { host: string; ours: string };
}
/** missing: 넣었는데 치지직이 그리지 않은 예시 */
export type LookState = { at: number; kinds: Record<string, KindResult>; missing?: string[] };

const squash = (s: string) => s.replace(/\s+/g, '');
const px = (s: string) => parseFloat(s) || 0;

/** 다른 점. 이름은 알림에 그대로 나온다 */
export function diffLook(host: Look, ours: Look): Record<string, string> {
    const out: Record<string, string> = {};
    const text = (l: Look) => squash(l.texts.map((t) => t.text).join(''));
    if (text(host) !== text(ours)) {
        const [a, b] = [text(host), text(ours)];
        let i = 0;
        while (i < a.length && a[i] === b[i]) i++;
        out['글자'] = `${i + 1}번째부터 원본 "${a.slice(i, i + 40)}", 수집 창 "${b.slice(i, i + 40)}"`;
    }
    const missing = host.images.filter((i) => !ours.images.includes(i)), extra = ours.images.filter((i) => !host.images.includes(i));
    if (missing.length || extra.length) out['그림'] = [missing.length && `없음 ${missing.join(', ')}`, extra.length && `더 있음 ${extra.join(', ')}`].filter(Boolean).join(' / ');
    const fills = (l: Look) => [...new Set(l.fills)].sort().join(' | ');
    if (fills(host) !== fills(ours)) out['배경색'] = `원본 ${fills(host) || '없음'}, 수집 창 ${fills(ours) || '없음'}`;
    // 같은 글자끼리 견준다. 글자를 나누는 자리가 다르면 짝이 없는 조각은 건너뛴다
    for (const a of host.texts) {
        const b = ours.texts.find((t) => squash(t.text) === squash(a.text));
        if (!b) continue;
        if (a.color !== b.color) out['글자 색'] ??= `"${a.text.slice(0, 20)}" 원본 ${a.color}, 수집 창 ${b.color}`;
        if (Math.abs(px(a.size) - px(b.size)) > 0.6) out['글자 크기'] ??= `"${a.text.slice(0, 20)}" 원본 ${a.size}, 수집 창 ${b.size}`;
        if (a.font !== b.font) out['글꼴'] ??= `"${a.text.slice(0, 20)}" 원본 ${a.font}, 수집 창 ${b.font}`;
        // 치지직의 카드 글꼴은 굵기가 하나라 400과 500은 똑같이 보인다
        if (Math.abs(Number(a.weight) - Number(b.weight)) >= 200) out['글자 굵기'] ??= `"${a.text.slice(0, 20)}" 원본 ${a.weight}, 수집 창 ${b.weight}`;
    }
    if (Math.abs(host.height - ours.height) > 4) out['높이'] = `원본 ${host.height}px, 수집 창 ${ours.height}px`;
    return out;
}

/** 이번에 본 종류만 새 결과로 바꾼다 */
export function judgeKind(name: string, at: number, pairs: Pair[]): KindResult {
    const diffs: KindResult['diffs'] = {};
    for (const p of pairs) for (const [k, sample] of Object.entries(diffLook(p.host, p.ours))) diffs[k] = { n: (diffs[k]?.n ?? 0) + 1, sample: diffs[k]?.sample ?? sample };
    // 한두 건만 다르면 그림이 늦게 뜬 것 같은 우연일 수 있다. 그 종류의 절반 이상에서 같을 때만 남긴다
    return { name, at, pairs: pairs.length, ...(pairs[0]?.base ? { base: pairs[0].base } : {}), diffs: Object.fromEntries(Object.entries(diffs).filter(([, d]) => d.n * 2 >= pairs.length)) };
}

/** alertFrom 전에는 참고로만 남긴다(현황판). 기준을 맞추는 동안 알림을 보내지 않으려는 것 */
export function lookFindings(state: LookState, now: number, alertFrom: number): Finding[] {
    const level = now >= alertFrom ? 'risk' : 'info';
    const samples = Object.values(state.kinds).filter((k) => k.base);
    const known = (id: string, diff: string) => samples.some((s) => s.base === id && s.diffs[diff]);
    const out: Finding[] = [];
    for (const [id, k] of Object.entries(state.kinds)) {
        // 실제 방송에서 본 차이가 같은 종류의 예시에도 있으면 하나만 알린다
        const diffs = Object.entries(k.diffs).filter(([d]) => k.base || !known(id, d));
        if (diffs.length) out.push({ key: `look:${id}`, level, title: `${k.name}의 모양이 원본과 다름: ${diffs.map(([d]) => d).join(', ')}`, lines: diffs.map(([d, v]) => `${d} (${v.n}/${k.pairs}): ${v.sample}`) });
    }
    // 예시의 데이터 모양이 바뀌어 치지직이 받지 않는 것. 그 종류는 확인하지 못하고 있다
    if (state.missing?.length) out.push({ key: 'look:missing', level, title: `치지직이 그리지 않은 예시 채팅: ${state.missing.join(', ')}`, lines: ['ops/watch/look-samples.ts의 데이터 모양을 맞춘다'] });
    return out;
}
