/** 못 보던 채팅의 정답(치지직이 그린 카드)을 사건으로 바꾼다. 입출력 없는 순수 함수만 둔다 (card-check.ts) */
import { needsCard, type RarePacket } from '../../scripts/canary/rare.ts';
import type { Finding } from './incidents.ts';

export type RarePackets = Record<string, RarePacket & { at: number }>;
export interface CardAnswer {
    at: number;
    /** 치지직이 채팅 목록에 그렸는지 */
    drawn: boolean;
    /** 그리려다 치지직 채팅창이 멈춤. 지운 값이나 빠진 값 때문이라 정답을 뽑지 못했다 */
    crashed?: boolean;
    packet: RarePacket;
    html?: string;
    /** 그 카드에 걸리는 치지직 CSS 규칙과 색 변수 값 */
    css?: string;
    /** 카드를 찍은 그림 파일 (LOOKS_DIR) */
    shot?: string;
    /** 값을 바꾸니 모양이 달라진 것. css는 위에 없는 규칙만 */
    variants?: { label: string; html: string; css: string; shot?: string }[];
    /** 바꿔 본 것 전부 */
    tried?: string[];
}
export type CardState = Record<string, CardAnswer>;

const RECHECK_MS = 7 * 86_400_000;
export const cardFile = (kind: string, n = 0) => `card-${kind.replace(/[^\w-]+/g, '-')}${n ? `-${n}` : ''}.png`;
const shotUrl = (file?: string) => (file ? `http://192.168.1.162:3400/looks/${file}` : '없음');

/** 아직 넣어 보지 않은 종류. 그리지 않던 것은 치지직이 나중에 그릴 수 있어 일주일마다 다시 본다 */
export function pendingCards(packets: RarePackets, state: CardState, now: number): string[] {
    return Object.keys(packets).filter((k) => needsCard(k) && (!state[k] || (!state[k].drawn && !state[k].crashed && now - state[k].at > RECHECK_MS)));
}

export function cardFindings(state: CardState): Finding[] {
    return Object.entries(state).filter(([k]) => needsCard(k)).map(([kind, a]): Finding => a.crashed
        ? { key: `card:${kind}`, level: 'info', title: `새 채팅 카드: ${kind} (정답을 뽑지 못함)`, lines: ['치지직이 그리려다 오류로 멈췄다. 그리는 종류는 맞다. 번들에서 이 종류가 읽는 필드를 확인한다'], evidence: { packet: a.packet } }
        : a.drawn
        ? { key: `card:${kind}`, level: 'info', title: `새 채팅 카드: ${kind}`, lines: [`치지직이 그린 그림(집 안에서만 열림): ${shotUrl(a.shot)}`,
            `모양이 달라지는 경우 ${a.variants?.length ?? 0}가지 (바꿔 본 값 ${a.tried?.length ?? 0}가지)`], evidence: { packet: a.packet, html: a.html, css: a.css, tried: a.tried, variants: a.variants?.map((v) => ({ ...v, shot: shotUrl(v.shot) })) } }
        : { key: `card-hidden:${kind}`, level: 'info', title: `치지직이 채팅 목록에 그리지 않는 데이터: ${kind}`, lines: ['화면에 나타나기 시작하면 이슈를 연다. 일주일마다 다시 확인'] });
}
