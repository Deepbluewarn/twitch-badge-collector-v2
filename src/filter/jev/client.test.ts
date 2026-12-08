/** 중계 서버 응답을 한도 상태로 바꾸는 것(#56) */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fakeBrowser } from '@webext-core/fake-browser';

vi.stubGlobal('browser', fakeBrowser);
const { JevError, relayAsk, remainingNow } = await import('./client');

const ctx = { request: '문장', badges: [], kinds: [], tabs: [] };
const respond = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe('relayAsk', () => {
    beforeEach(() => fakeBrowser.reset());
    afterEach(() => vi.unstubAllGlobals());

    it('첫 응답의 남은 횟수와 그 횟수가 맞는 시각을 넘긴다', async () => {
        vi.stubGlobal('browser', fakeBrowser);
        respond(200, { answers: {}, remaining: 5, cooldownUntil: 1, resetAt: 2 });
        const onQuota = vi.fn();
        await relayAsk(ctx, 'chzzk', onQuota)({}, '문장');
        expect(onQuota).toHaveBeenCalledWith({ remaining: 5, resetAt: 2, cooldownUntil: 1 });
    });

    it.each([['user_limit', 'user'], ['ip_limit', 'ip'], ['global_limit', 'global']])('429 %s는 %s 한도', async (error, kind) => {
        vi.stubGlobal('browser', fakeBrowser);
        respond(429, { error, resetAt: 9 });
        const e = await relayAsk(ctx, 'chzzk', vi.fn())({}, '문장').catch(x => x);
        expect(e).toBeInstanceOf(JevError);
        expect(e.quota).toEqual({ remaining: 0, resetAt: 9, limit: { kind, resetAt: 9 } });
    });

    it('쿨타임은 한도가 아니라 기다릴 시각만', async () => {
        vi.stubGlobal('browser', fakeBrowser);
        respond(429, { error: 'cooldown', cooldownUntil: 7 });
        const e = await relayAsk(ctx, 'chzzk', vi.fn())({}, '문장').catch(x => x);
        expect(e.quota).toEqual({ cooldownUntil: 7 });
    });
});

describe('remainingNow', () => {
    it('그날 안에서만 남은 횟수가 있다', () => {
        expect(remainingNow({ remaining: 3, resetAt: 100 }, 50)).toBe(3);
        expect(remainingNow({ remaining: 3, resetAt: 100 }, 100)).toBeUndefined();
        expect(remainingNow({ remaining: 0, resetAt: 100 }, 150)).toBeUndefined();
        // 시각이 없는 값(예전에 저장된 것)은 믿지 않는다
        expect(remainingNow({ remaining: 3 }, 50)).toBeUndefined();
    });
});
