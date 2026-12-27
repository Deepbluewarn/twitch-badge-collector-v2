import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from '@webext-core/fake-browser';
import { DEFAULT_STYLE } from '../chzzk-style';
import { STYLE_EXAMPLES, localAction } from './message';
import type { AskStyle } from './run';

vi.stubGlobal('browser', fakeBrowser);
const { runStyleAsk, runStyleExample, undoStyleAsk } = await import('./run');

const size = (part: string, go = 'up'): AskStyle => async (_r, _c, details) => details
    ? { c0size_go: { choice: go } } : { [`c0part_${part}`]: { noul: 0.9 }, c0prop_size: { noul: 0.9 } };
const get = async (k: string) => (await fakeBrowser.storage.local.get(k))[k];
const style = async () => await get('chzzkTemplateStyle') as typeof DEFAULT_STYLE;
const history = async () => (await get('styleJevHistory') as unknown[] | undefined)?.length ?? 0;

describe('AI로 스타일 변경 한 번', () => {
    beforeEach(() => { fakeBrowser.reset(); vi.unstubAllGlobals(); vi.stubGlobal('browser', fakeBrowser); });

    it('저장하고, 되돌리면 켜짐 여부까지 처음으로 돌아간다', async () => {
        expect(await runStyleAsk('닉네임 크게', size('nick'))).toEqual({ ok: true });
        expect([(await style()).nick.size, await get('chzzkCustomTemplate')]).toEqual([120, 'on']);
        expect(await undoStyleAsk()).toEqual({ ok: true });
        expect([(await style()).nick.size, await get('chzzkCustomTemplate')]).toEqual([100, 'off']);
        expect(await undoStyleAsk()).toEqual({ ok: false });
    });
    it('차례로 되돌리고 최근 10번만 남긴다', async () => {
        for (let i = 0; i < 12; i++) await runStyleAsk('배지 크게', size('badge', i % 2 ? 'down' : 'up'));
        expect(await history()).toBe(10);
        await runStyleAsk('닉네임 크게', size('nick'));
        await runStyleAsk('이모티콘 크게', size('emoji'));
        // 거의 동시에 두 번 눌러도 두 번 되돌린다
        expect(await Promise.all([undoStyleAsk(), undoStyleAsk()])).toEqual([{ ok: true }, { ok: true }]);
        expect([(await style()).nick.size, (await style()).emoji.size, await history()]).toEqual([100, 24, 8]);
    });
    it('이후에 직접 다 바꾼 변경은 건너뛰고 그 앞의 변경을 되돌린다', async () => {
        await runStyleAsk('배지 크게', size('badge'));
        await runStyleAsk('닉네임 크게', size('nick'));
        const now = await style();
        await fakeBrowser.storage.local.set({ chzzkTemplateStyle: { ...now, nick: { ...now.nick, size: 150 } } });
        expect(await undoStyleAsk()).toEqual({ ok: true });
        expect([(await style()).nick.size, (await style()).badge.size]).toEqual([150, 18]);
    });
    it('"더 크게"는 직전에 바꾼 부분에 잇는다', async () => {
        await runStyleAsk('닉네임 크게', size('nick'));
        await runStyleAsk('더 크게', size('window'));
        expect([(await style()).nick.size, (await style()).window.size]).toEqual([145, 14]);
    });
    it('되돌리기와 전부 초기화는 묻지 않고 한다', async () => {
        const ask = vi.fn();
        await runStyleAsk('닉네임 크게', size('nick'));
        expect(await runStyleAsk('전부 초기화해줘', ask)).toEqual({ ok: true });
        expect((await style()).nick.size).toBe(100);
        expect(await runStyleAsk('원래대로', ask)).toEqual({ ok: true, undone: true });
        expect((await style()).nick.size).toBe(120);
        expect(ask).not.toHaveBeenCalled();
    });
    it('예시는 모두 무언가를 바꾸고, 차례로 되돌아가고, 이어 말할 수 있다', async () => {
        for (const id of STYLE_EXAMPLES) expect(await runStyleExample(id), id).toEqual({ ok: true });
        const s = await style();
        expect([s.nick.size, s.badge.hide, s.window.bg]).toEqual([120, true, '#111111']);
        expect(await runStyleExample('badge')).toEqual({ ok: false, why: 'same' });
        for (const _ of STYLE_EXAMPLES) await undoStyleAsk();
        expect([await style(), await get('chzzkCustomTemplate')]).toEqual([DEFAULT_STYLE, 'off']);
        await runStyleExample('nick');
        await runStyleAsk('더 크게', size('window'));
        expect((await style()).nick.size).toBe(145);
    });
    it('편집 중인 HTML이 있으면(keepTemplate) 배치는 바꾸지 않고, 색과 크기는 바꾼다', async () => {
        expect(await runStyleExample('bubble', true)).toEqual({ ok: false, why: 'html' });
        expect((await get('chzzkTemplates')) ?? {}).toEqual({});
        expect(await runStyleExample('dark', true)).toEqual({ ok: true });
        expect((await style()).window.bg).toBe('#111111');
    });
    it('항목을 말하지 않았으면 2차를 묻지 않는다', async () => {
        const ask = vi.fn(async () => ({ preset: { choice: 'big' } }));
        expect(await runStyleAsk('큼직하게', ask)).toEqual({ ok: true });
        expect(ask).toHaveBeenCalledOnce();
    });
    it('답을 기다리는 동안 설정에서 바꾼 값을 지우지 않는다', async () => {
        await runStyleAsk('닉네임 크게', async (r, c, d) => {
            await fakeBrowser.storage.local.set({ chzzkTemplateStyle: { ...DEFAULT_STYLE, badge: { ...DEFAULT_STYLE.badge, size: 30 } } });
            return size('nick')(r, c, d);
        });
        expect([(await style()).badge.size, (await style()).nick.size]).toEqual([30, 120]);
    });
    it('절이 많거나 없으면 묻지 않는다', async () => {
        const ask = vi.fn();
        expect(await runStyleAsk('가, 나, 다, 라, 마', ask)).toEqual({ ok: false, why: 'long' });
        expect(await runStyleAsk(' , ', ask)).toEqual({ ok: false, why: 'unclear' });
        expect(ask).not.toHaveBeenCalled();
    });
    it('1차는 step 1, 2차는 step 2로 정해 둔 것만 보낸다. 한도에 걸리면 저장한다', async () => {
        const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
        const fetch = vi.fn()
            .mockResolvedValueOnce(reply(200, { answers: await size('nick')('', []), remaining: 19, resetAt: Date.now() + 1000 }))
            .mockResolvedValueOnce(reply(200, { answers: await size('nick')('', [], []) }))
            .mockResolvedValueOnce(reply(429, { error: 'user_limit', resetAt: Date.now() + 1000 }));
        vi.stubGlobal('fetch', fetch);
        expect(await runStyleAsk('닉네임 크게')).toEqual({ ok: true });
        const sent = fetch.mock.calls.map(c => JSON.parse(c[1].body));
        expect(sent[0]).toEqual({ client: expect.any(String), step: 1, platform: 'chzzk', request: '닉네임 크게', style: ['닉네임 크게'] });
        expect(sent[1]).toEqual({ ...sent[0], step: 2, details: [[0, 'size']] });
        expect((await get('filterJev')).styleQuota.remaining).toBe(19);
        expect(await runStyleAsk('닉네임 크게')).toEqual({ ok: false, why: 'limit' });
        expect((await get('filterJev')).styleQuota.limit.kind).toBe('user');
    });
});

describe('묻지 않고 하는 말', () => {
    it.each(['원래대로', '되돌려줘', '방금 거 취소', '취소해줘', '다시 원래대로 돌려줘', '마지막 변경 되돌리기', '실행 취소.'])('%s: 되돌리기', t => expect(localAction(t)).toBe('undo'));
    it.each(['전부 초기화', '다 원래대로 해줘', '모두 처음으로', '초기화'])('%s: 전부 초기화', t => expect(localAction(t)).toBe('reset'));
    it.each(['닉네임 원래대로', '닉네임 초기화', '구분선 취소하고 크게', '글자 원래 크기로'])('%s: Jev에 묻는다', t => expect(localAction(t)).toBeUndefined());
});
