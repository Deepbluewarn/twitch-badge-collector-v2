// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fakeBrowser } from 'wxt/testing';
import { ensureCleanbotDefault } from './cleanbot-default';

vi.stubGlobal('browser', fakeBrowser);

const saved = async () => (await fakeBrowser.storage.local.get('chzzkCleanbot')).chzzkCleanbot;

describe('클린봇이 가린 채팅 설정의 첫 값', () => {
    beforeEach(() => { fakeBrowser.reset(); localStorage.clear(); });
    afterEach(() => vi.restoreAllMocks());

    it.each([['false', 'show'], ['true', 'fold'], [null, 'fold'], ['이상한 값', 'fold']])('치지직 설정이 %s이면 %s', async (host, expected) => {
        if (host !== null) localStorage.setItem('cleanbot', host);
        await ensureCleanbotDefault();
        expect(await saved()).toBe(expected);
    });

    it.each(['fold', 'show'])('이미 정해진 값(%s)은 바꾸지 않는다', async value => {
        await fakeBrowser.storage.local.set({ chzzkCleanbot: value });
        localStorage.setItem('cleanbot', value === 'fold' ? 'false' : 'true');
        await ensureCleanbotDefault();
        expect(await saved()).toBe(value);
    });

    it('한 번 정한 뒤에는 치지직 설정을 바꿔도 따라가지 않는다', async () => {
        localStorage.setItem('cleanbot', 'false');
        await ensureCleanbotDefault();
        localStorage.setItem('cleanbot', 'true');
        await ensureCleanbotDefault();
        expect(await saved()).toBe('show');
    });

    it('치지직 설정을 읽지 못하면 저장하지 않고 다음에 다시 정한다', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const real = localStorage;
        vi.stubGlobal('localStorage', { getItem: () => { throw new Error('차단됨'); } });
        await ensureCleanbotDefault();
        vi.stubGlobal('localStorage', real);
        expect(await saved()).toBeUndefined();
        localStorage.setItem('cleanbot', 'false');
        await ensureCleanbotDefault();
        expect(await saved()).toBe('show');
    });

    it('background의 기본값 채우기가 먼저 저장하지 않는다', () => {
        expect(readFileSync('src/entrypoints/background.ts', 'utf8')).not.toMatch(/chzzkCleanbot\s*:/);
    });
});
