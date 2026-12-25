/**
 * 수집 창 위치(위, 아래)를 바꾸면 비율도 뒤집는다. containerRatio는 아래쪽 창의 몫이라, 그대로 두면
 * 새로고침 뒤 수집 창과 원본 채팅창의 크기가 서로 바뀐다.
 * 어느 화면에서 바꾸든 한 번만 뒤집도록 background에서만 부른다.
 *
 * oldValue가 없으면 사용자가 바꾼 것이 아니라 키가 처음 생긴 것(ensureDefaultSettings)이라 그대로 둔다.
 */
let queue: Promise<unknown> = Promise.resolve();

export function flipRatioOnPositionChange(change: { oldValue?: unknown; newValue?: unknown } | undefined): Promise<unknown> {
    if (!change || change.oldValue === undefined || change.newValue === undefined || change.oldValue === change.newValue) return queue;
    // 연달아 바꾸면 앞의 쓰기가 끝난 값을 읽어야 한다
    return queue = queue.then(async () => {
        const { containerRatio } = await browser.storage.local.get('containerRatio');
        const current = typeof containerRatio === 'number' && Number.isFinite(containerRatio) ? containerRatio : 30;
        await browser.storage.local.set({ containerRatio: 100 - current });
    }).catch(e => console.warn('[tbcv2 bg] ratio flip failed', e));
}
