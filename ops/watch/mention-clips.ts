/**
 * 방송 언급의 앞뒤 채팅. 언급 한 줄만으로는 어느 확장 얘기인지 알 수 없어서(2026-12-30 유니코 방송) 앞뒤 5분을 남긴다.
 * 치지직은 지난 채팅을 3분 남짓만 돌려줘 나중에 찾을 수 없다.
 *
 * 관련 있는 언급(mention-match.ts의 relevant)만 받는다. 시각, 역할, 본문만 있고 닉네임과 사용자 ID는 없다.
 * 여는 순간 앞 채팅을 먼저 쓰고 끝나면 다시 쓴다. 도중에 서비스가 다시 뜨면 그때까지 쓴 것만 남고 done이 false다.
 * KEEP_DAYS가 지난 파일은 지운다. 쓰는 곳은 mentions.ts, 보는 곳은 mentions-page.ts.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import type { ContextChat } from './mention-context.ts';
import type { Mention } from './mention-match.ts';

export const CLIPS_DIR = join(homedir(), '.local/state/badge-collector/mention-clips');
export const CLIP_BEFORE = 5 * 60_000;
export const CLIP_AFTER = 5 * 60_000;
/** 언급이 이어지면 끝을 늦추되 첫 언급에서 이만큼까지 */
const CLIP_MAX = 30 * 60_000;
export const KEEP_DAYS = 7;
const KEEP = KEEP_DAYS * 86_400_000;

export interface Clip {
    channelId: string;
    channelName: string;
    viewers: number;
    /** 첫 언급에서 CLIP_BEFORE 앞. 서비스가 막 떴거나 방송에 막 붙었으면 채팅은 더 늦게 시작한다 */
    from: number;
    until: number;
    done: boolean;
    mentions: { at: number; text: string }[];
    chats: ContextChat[];
}

const fileOf = (c: Clip) => `${c.mentions[0].at}-${c.channelId}.json`;
/** 파일 이름 앞의 첫 언급 시각. 우리가 쓴 파일이 아니면 undefined */
const atOf = (file: string) => {
    const m = /^(\d+)-\w+\.json$/.exec(file);
    return m ? Number(m[1]) : undefined;
};

export class ClipRecorder {
    private open = new Map<string, Clip>();
    private dir: string;

    constructor(dir = CLIPS_DIR) {
        this.dir = dir;
        mkdirSync(dir, { recursive: true });
    }

    /** buffer는 그 채널의 최근 채팅. 약한 언급은 1분 늦게 오므로 언급 뒤의 채팅도 들어 있다 */
    mention(m: Mention, buffer: ContextChat[]): void {
        const now = this.open.get(m.channelId);
        if (now && m.at <= now.until) {
            now.mentions.push({ at: m.at, text: m.text });
            now.until = Math.min(Math.max(now.until, m.at + CLIP_AFTER), now.mentions[0].at + CLIP_MAX);
            return;
        }
        if (now) this.finish(now);
        const from = m.at - CLIP_BEFORE;
        const until = m.at + CLIP_AFTER;
        const clip: Clip = {
            channelId: m.channelId, channelName: m.channelName, viewers: m.viewers, from, until, done: false,
            mentions: [{ at: m.at, text: m.text }],
            chats: buffer.filter((c) => c.at >= from && c.at <= until),
        };
        this.open.set(m.channelId, clip);
        this.write(clip);
    }

    chat(channelId: string, c: ContextChat): void {
        const clip = this.open.get(channelId);
        if (clip && c.at >= clip.from && c.at <= clip.until) clip.chats.push(c);
    }

    /** 끝난 것을 닫고 오래된 파일을 지운다. 채팅이 멎은 방송도 닫히게 시계로 부른다 */
    tick(now: number): void {
        for (const clip of [...this.open.values()]) if (clip.until < now) this.finish(clip);
        for (const f of readdirSync(this.dir)) {
            const at = atOf(f);
            if (at !== undefined && at < now - KEEP) rmSync(join(this.dir, f), { force: true });
        }
    }

    private finish(clip: Clip): void {
        clip.done = true;
        this.open.delete(clip.channelId);
        this.write(clip);
    }

    private write(clip: Clip): void {
        const file = join(this.dir, fileOf(clip));
        const byTime = (a: { at: number }, b: { at: number }) => a.at - b.at;
        writeFileSync(`${file}.tmp`, JSON.stringify({ ...clip, mentions: [...clip.mentions].sort(byTime), chats: [...clip.chats].sort(byTime) }));
        renameSync(`${file}.tmp`, file);
    }
}

/** 최근 것부터. 서비스가 멈춰 지우지 못한 오래된 파일은 뺀다 */
export function readClips(dir = CLIPS_DIR, now = Date.now()): Clip[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
        .filter((f) => (atOf(f) ?? 0) >= now - KEEP)
        .sort((a, b) => atOf(b)! - atOf(a)!)
        .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Clip);
}
