import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ClipRecorder, readClips } from './mention-clips.ts';
import type { Mention } from './mention-match.ts';
import { mentionsHtml } from './mentions-page.ts';

const MIN = 60_000;
const AT = 1_798_635_423_000;
const chat = (min: number, text = `채팅 ${min}`) => ({ at: AT + min * MIN, role: '시청자', text });
const mention = (min: number, over: Partial<Mention> = {}): Mention => ({
    at: AT + min * MIN, channelId: 'c1', channelName: '방송1', viewers: 106, category: 'talk', strength: 'weak', text: '채팅 확프', ...over,
});

describe('언급 앞뒤 채팅', () => {
    let dir: string;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'clips-')); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));
    const read = () => readClips(dir, AT + 60 * MIN);

    it('앞뒤 5분만 남긴다', () => {
        const r = new ClipRecorder(dir);
        // 약한 언급은 1분 늦게 온다. 그 사이의 채팅은 buffer에 있다
        r.mention(mention(0), [chat(-6), chat(-5), chat(-1), chat(1)]);
        for (const c of [chat(2), chat(5), chat(5.1)]) r.chat('c1', c);
        r.chat('c2', chat(3, '다른 방송'));
        r.tick(AT + 5.5 * MIN);
        const [clip] = read();
        expect(clip.done).toBe(true);
        expect(clip.chats.map((c) => c.text)).toEqual(['채팅 -5', '채팅 -1', '채팅 1', '채팅 2', '채팅 5']);
    });
    it('끝나기 전에도 앞 채팅을 볼 수 있다', () => {
        new ClipRecorder(dir).mention(mention(0), [chat(-1)]);
        expect(read()).toMatchObject([{ done: false, chats: [{ text: '채팅 -1' }] }]);
    });
    it('잇따른 언급은 한 묶음이고 마지막 언급에서 5분까지, 많아야 30분', () => {
        const r = new ClipRecorder(dir);
        r.mention(mention(0), []);
        for (let i = 4; i <= 28; i += 4) r.mention(mention(i), []);
        r.chat('c1', chat(29.9));
        r.chat('c1', chat(30.1));
        r.tick(AT + 31 * MIN);
        const clips = read();
        expect(clips).toHaveLength(1);
        expect(clips[0].mentions).toHaveLength(8);
        expect(clips[0].chats.map((c) => c.text)).toEqual(['채팅 29.9']);
    });
    it('끝난 뒤의 언급과 다른 방송은 새 묶음', () => {
        const r = new ClipRecorder(dir);
        r.mention(mention(0), []);
        r.mention(mention(6), []);
        r.mention(mention(6, { channelId: 'c2' }), []);
        r.tick(AT + 20 * MIN);
        expect(read()).toHaveLength(3);
        expect(read().every((c) => c.done)).toBe(true);
    });
    it('7일 지난 것만 지우고 모르는 파일은 두고 읽지 않는다', () => {
        const r = new ClipRecorder(dir);
        r.mention(mention(0), []);
        r.mention(mention(2 * 24 * 60, { channelId: 'c2' }), []);
        writeFileSync(join(dir, 'memo.txt'), '');
        r.tick(AT + 7 * 24 * 60 * MIN + 1);
        expect(readdirSync(dir).sort()).toEqual([`${AT + 2 * 24 * 60 * MIN}-c2.json`, 'memo.txt']);
        expect(readClips(dir, AT + 8 * 24 * 60 * MIN)).toHaveLength(1);
    });
    it('화면은 언급을 강조하고 채팅의 HTML을 글자로 보인다', () => {
        const r = new ClipRecorder(dir);
        r.mention(mention(0), [chat(0, '채팅 확프'), chat(1, '<img src=x>')]);
        const html = mentionsHtml(read());
        expect(html.match(/class="hit"/g)).toHaveLength(1);
        expect(html).toContain('&lt;img src=x&gt;');
        expect(html).not.toContain('<img');
    });
});
