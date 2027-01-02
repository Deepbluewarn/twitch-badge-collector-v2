/**
 * "클린봇이 가린 채팅" 설정의 첫 값. 치지직에서 클린봇을 꺼 둔 사용자는 원본 채팅창에서 원문을 보고 있으므로
 * 수집 창도 원문으로 시작한다. 저장된 값이 없을 때 한 번만 정하고, 그 뒤로는 치지직 설정을 다시 읽지 않는다.
 *
 * background의 기본값 채우기(ensureDefaultSettings)에는 이 키를 넣지 않는다. 거기서 먼저 저장하면 사용자가 고른 값과 구분할 수 없다.
 * 정해지기 전에는 화면이 초기값(눌러서 보기)으로 동작한다.
 */
const KEY = 'chzzkCleanbot';
/** 치지직이 브라우저에 저장하는 클린봇 설정. 'false'만 끈 것이고, 없으면 켜진 것이다(치지직 번들, 2027-01-02). */
const HOST_KEY = 'cleanbot';

export async function ensureCleanbotDefault(): Promise<void> {
    try {
        const stored = (await browser.storage.local.get(KEY))[KEY];
        if (stored !== undefined && stored !== null) return;
        // 읽지 못하면(localStorage 차단) 모름이다. 저장하지 않고 다음에 열 때 다시 정한다.
        const host = localStorage.getItem(HOST_KEY);
        await browser.storage.local.set({ [KEY]: host === 'false' ? 'show' : 'fold' });
    } catch (e) {
        console.warn('[tbcv2] 클린봇 설정의 첫 값을 정하지 못함', e);
    }
}
