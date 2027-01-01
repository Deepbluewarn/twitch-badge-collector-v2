// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/utils/extension-api', async o => ({ ...(await o<typeof import('@/utils/extension-api')>()), contextAlive: () => false, uiMessage: () => '새로고침하십시오' }));
vi.mock('./salvage', () => ({ snapshotLeftoverChats: () => {} }));

afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); vi.resetModules(); });

it.each([
    ['채팅창 분할', '<aside><header></header><div id="tbc-chzzk-chat-list-container" class="room"></div></aside>'],
    ['팝오버', '<aside><header></header><div id="tbc-floating-chzzk"></div><div class="room"></div></aside>'],
])('새 스크립트 없이 확장이 끊기면 %s에서도 채팅창 위에 새로고침 안내가 뜬다', async (_, html) => {
    vi.useFakeTimers();
    const { startInstance, onTeardown } = await import('./lifecycle');
    startInstance('chzzk', 'a');
    document.body.innerHTML = html;   // 창은 스크립트가 시작된 뒤에 만든다
    onTeardown(() => document.getElementById('tbc-floating-chzzk')?.remove());
    await vi.advanceTimersByTimeAsync(5_000);
    expect(document.getElementById('tbcv2-updated-notice')).toBeNull();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(document.querySelector('.room')!.previousElementSibling?.id).toBe('tbcv2-updated-notice');
});
