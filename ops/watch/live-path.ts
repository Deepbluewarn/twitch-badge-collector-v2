/**
 * 6시간 실제 시험(live-check.ts)에서 경로 하나의 판정. 입출력 없는 순수 함수만 둔다.
 *
 * "소켓 끔"은 대체 경로(HTML)가 혼자 수집하는지 보는 유일한 시험이다. 소켓이 켜진 채로 통과하면 아무것도
 * 확인하지 못한 것이므로(2026-10-24부터 12-28까지 그랬다) 수집 창의 키로 어느 경로였는지 먼저 가린다.
 */
import { hostChats, type PageObservation } from './main-path.ts';

/** 화면 채팅 대비 수집 창 채팅이 이보다 적으면 대체 경로가 채팅을 놓치는 것으로 본다 */
export const HTML_RATIO = 0.5;

/** 트위치, 다시보기. 수집 창은 화면보다 늦게 붙어 정상일 때도 절반쯤이다(2026-12-28 트위치 9/19) */
export const MAIN_RATIO = 0.25;
/** 배지는 달지 않은 사람도 있어 이만큼 모였는데 하나도 없을 때만 본다 */
const BADGE_MIN = 20;

/** 수집 창은 이만큼만 채워져도 충분하다. 창에는 채팅 수 상한이 있다 */
const ENOUGH = 100;

export type LiveVerdict = 'ok' | 'low' | 'no-name' | 'no-badge' | 'broken' | 'unknown';

/** 소켓으로 수집된 채팅의 키는 `${uid}_${msgTime}`, HTML 경로의 키는 치지직 것 그대로 `${uid}_${msgTime}_${랜덤}` */
export const isSocketKey = (key: string) => key.split('_').length === 2;

export function judgeLive(o: Pick<PageObservation, 'sockets' | 'domChats' | 'pane' | 'paneSocketKeys' | 'paneWithName' | 'paneWithBadge'>, socketOff: boolean): { verdict: LiveVerdict; note?: string } {
    if (!o.pane) return { verdict: hostChats(o) > 0 ? 'broken' : 'unknown' };
    if (socketOff && o.paneSocketKeys) return { verdict: 'unknown', note: `소켓이 꺼지지 않음 (수집 창 ${o.pane}줄 중 ${o.paneSocketKeys}줄이 소켓 경로)` };
    // 소켓 메시지 수에는 화면에 그려지지 않는 채팅도 들어 있어 화면 줄 수와 비교한다
    if (o.pane < Math.min(o.domChats, ENOUGH) * (socketOff ? HTML_RATIO : MAIN_RATIO)) return { verdict: 'low' };
    if (o.paneWithName < o.pane / 2) return { verdict: 'no-name' };
    if (o.pane >= BADGE_MIN && !o.paneWithBadge) return { verdict: 'no-badge' };
    return { verdict: 'ok' };
}
