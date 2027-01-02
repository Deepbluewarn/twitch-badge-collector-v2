/**
 * 치지직 채팅의 ID. 소켓과 REST는 `작성자_시각`이고, 화면의 줄(host key)은 라이브에서 그 뒤에 랜덤 값이 붙는다(`작성자_시각_랜덤`).
 * 다시보기의 줄은 `작성자_시각` 그대로다.
 */

/** host key에서 ID를 읽는다. 형식이 다르면(CUSTOM_ 등 클라이언트가 만든 메시지) null */
export function socketIdFromHostKey(key: string): string | null {
    const m = /^([^_]+)_(\d+)(?:_|$)/.exec(key);
    if (!m || m[1] === 'CUSTOM') return null;
    return `${m[1]}_${m[2]}`;
}

/** ID에 적힌 작성자 */
export const uidOfChatId = (id: string) => id.slice(0, id.lastIndexOf('_'));
