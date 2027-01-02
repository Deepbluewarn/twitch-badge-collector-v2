/** 같은 채널인지. 트위치 주소는 대소문자를 가리지 않는다 */
export const sameChannel = (a: string | null | undefined, b: string | null | undefined) =>
    !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * 채팅과 목록에 적힌 채널이 다시보기의 영상 번호인지. 치지직 라이브는 32자리 16진수, 영상은 숫자이고 트위치 영상은 `videos/숫자`다.
 * 지금 페이지가 다시보기인지로 대신하지 않는다. 옮긴 뒤에는 적힌 채널과 다르다.
 * 트위치 로그인 이름은 숫자로만 되어 있을 수 있어 플랫폼을 함께 본다
 */
export const isVideoId = (type: 'twitch' | 'chzzk', id: string | null | undefined): boolean =>
    !!id && (type === 'twitch' ? /^videos\/\d+$/ : /^\d+$/).test(id);

/** 채널을 옮긴 뒤 앞 채널의 줄이 늦게 그려질 수 있는 시간. 원본은 소켓보다 많아야 2초쯤 늦게 그려진다(실측) */
const LATE_MS = 10_000;

/**
 * 원본 줄이 어느 채널의 채팅인지 정한다. 채널을 옮긴 뒤에도 앞 채널의 줄이 늦게 그려질 수 있어 주소만으로는 모른다.
 * 줄에 적힌 채널(said)은 방금 떠난 채널일 때만 믿는다. 치지직은 보낸 사람의 브라우저가 적는 값이라 드물게
 * 틀리고(2026-12-30 실측 약 24,000개 중 2개), 트위치 합동 방송에는 다른 채널의 채팅이 섞여 올 수 있다.
 * 오래 믿으면 합동 방송의 두 채널을 오갔을 때 앞 채널에서 온 채팅이 계속 버려진다.
 * 소켓으로 받은 채팅은 이것을 쓰지 않고 소켓이 연결된 채널을 적는다(ws-tap.ts).
 */
export function createChatChannel(current: () => string | null) {
    /** 채널마다 마지막으로 보고 있던 때 */
    const seen = new Map<string, number>();
    let last: string | null = null;
    /** 채널을 옮길 때마다, 그리고 줄마다 부른다 */
    return (said?: string | null): string | null => {
        const now = current(), at = Date.now();
        // 마지막으로 부른 뒤로 지금까지는 앞 채널을 보고 있었던 것으로 친다
        if (last) seen.set(last.toLowerCase(), at);
        last = now;
        if (sameChannel(said, now)) return now;
        const left = said ? seen.get(said.toLowerCase()) : undefined;
        return left !== undefined && at - left < LATE_MS ? said! : now;
    };
}
