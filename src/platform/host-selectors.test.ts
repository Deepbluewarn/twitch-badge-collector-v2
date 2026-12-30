import { beforeEach, describe, expect, it, vi } from 'vitest';
import prod from './bundled-selectors.prod.json';
import old from './bundled-selectors.json';
import { detectPageMode, extractChannelId, type PlatformHostConfig } from './host-selectors';

type Platform = 'twitch' | 'chzzk';

describe('OTA로 받은 설정의 주소 규칙 검사', () => {
    beforeEach(() => { vi.resetModules(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
    const apply = async (platform: Platform, over: Record<string, unknown>) => {
        const m = await import('./host-selectors');
        const next = structuredClone(prod) as any;
        next.rev += 1;
        Object.assign(next.platforms[platform], over);
        return { ok: m.setManifest(next), read: () => [m.detectPageMode('/live/abc', m.getPlatformConfig('chzzk')), m.extractChannelId('/live/abc', m.getPlatformConfig('chzzk'))] };
    };

    it.each<[string, Record<string, unknown>]>([
        ['깨진 정규식(라이브)', { livePathRegex: '^/(live' }],
        ['깨진 정규식(다시보기)', { vodPathRegex: '[' }],
        ['빈 정규식(모든 주소에 맞음)', { vodPathRegex: '' }],
        ['정규식 없음', { livePathRegex: undefined }],
        ['칸 번호 없음', { channelIdPathIndex: undefined }],
        ['칸 번호가 문자열', { channelIdPathIndex: '2' }],
        ['칸 번호가 0(늘 빈 칸)', { channelIdPathIndex: 0 }],
        ['칸 번호가 소수', { channelIdPathIndex: 1.5 }],
    ])('%s: 적용하지 않고 원래 규칙을 사용한다', async (_, over) => {
        for (const platform of ['chzzk', 'twitch'] as const) {
            vi.resetModules();
            const { ok, read } = await apply(platform, over);
            expect(ok, platform).toBe(false);
            expect(read()).toEqual(['live', 'abc']);
        }
    });

    it('치지직이 주소 형식을 바꾸면 OTA로 고칠 수 있다', async () => {
        const { ok } = await apply('chzzk', { livePathRegex: '^/channel/[^/]+/live', channelIdPathIndex: 2 });
        expect(ok).toBe(true);
    });
});

/**
 * 형식은 맞지만 뜻이 틀린 규칙은 확장이 거르지 못한다. 이 파일들은 푸시가 곧 배포(OTA)라 푸시할 때 막는다
 * (.githooks/pre-push). 사이트의 주소 형식이 실제로 바뀌었으면 아래 예시도 함께 바꾼다.
 */
describe.each([['bundled-selectors.prod.json', prod], ['bundled-selectors.json', old]])('%s의 주소 규칙', (_, manifest) => {
    const id = 'c'.repeat(32);
    it.each<[Platform, string, string, string | null]>([
        ['chzzk', `/live/${id}`, 'live', id],
        ['chzzk', `/live/${id}/chat`, 'live', id],
        ['chzzk', '/video/12345', 'video', '12345'],
        ['chzzk', '/', 'unknown', null],
        ['chzzk', '/following', 'unknown', null],
        ['twitch', '/streamer', 'live', 'streamer'],
        ['twitch', '/videos/12345', 'video', 'videos'],
    ])('%s %s는 %s, 채널 %s', (platform, path, mode, channel) => {
        const config = manifest.platforms[platform] as unknown as PlatformHostConfig;
        expect([detectPageMode(path, config), extractChannelId(path, config)]).toEqual([mode, channel]);
    });
});
