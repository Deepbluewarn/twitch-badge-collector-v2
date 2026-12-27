/** 화면(설정, 팝업, 수집 창)과 백그라운드 사이의 말. 콘텐츠 스크립트에 들어가므로 가볍게 둔다. */
/** 예시 버튼. 정해 둔 변경을 바로 적용한다(Jev에 묻지 않고 횟수도 쓰지 않는다). 내용은 run.ts, 문구는 _locales의 styleAskEx_* */
export const STYLE_EXAMPLES = ['nick', 'badge', 'dark', 'bubble'] as const;
export type StyleExample = typeof STYLE_EXAMPLES[number];

export const STYLE_ASK_MESSAGE = 'tbc-style-ask';
export const STYLE_UNDO_MESSAGE = 'tbc-style-undo';
/** AI가 한 최근 변경들(storage.local). 비어 있지 않으면 세 화면 모두 되돌리기를 보인다 */
export const STYLE_HISTORY_KEY = 'styleJevHistory';

export type StyleAskResult =
    | { ok: true; undone?: boolean }
    | { ok: false; why: 'html' | 'same' | 'unclear' | 'cannot' | 'long' | 'limit' | 'bad_key' | 'failed' };
export type StyleUndoResult = { ok: boolean };

const PLEASE = '\\s?((해|놔|돌려)\\s?)?(줘|줘요|주세요)?';
const UNDO = new RegExp(`^((방금|아까|마지막)\\s?(거|것|꺼|건|변경)?\\s?)?(다시\\s)?(원래대로|되돌리기|되돌려|취소|실행\\s?취소|undo)${PLEASE}$`, 'i');
const RESET = new RegExp(`^(((전부|모두|다|전체)\\s?)+(초기화|처음으로|처음\\s?상태로|원래대로)|초기화)${PLEASE}$`);
/** Jev에 묻지 않고 확장이 바로 하는 말. 횟수를 쓰지 않고 문장도 보내지 않는다 */
export function localAction(text: string): 'undo' | 'reset' | undefined {
    const t = text.trim().replace(/[.!~\s]+$/, '').replace(/\s+/g, ' ');
    return RESET.test(t) ? 'reset' : UNDO.test(t) ? 'undo' : undefined;
}
