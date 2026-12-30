/**
 * 방송 화면 모으기: 스트리머가 확장을 쓰는지 보려고 치지직 인기 라이브의 화면을 한 장씩 받는다.
 * 매시 시청자 많은 순으로 PER_RUN개, 채널마다 하루 한 장. 사람이 현황판 /screens(screens-page.ts)에서 보고 표시한다.
 * 채팅창이 있는 화면인지는 Jev에 물어 먼저 볼 것을 고른다(screens-jev.ts). 못 물으면 다음 시각에 다시 묻는다. 알림은 보내지 않는다. 고르는 규칙과 채팅창 구분은 screens-judge.ts.
 *
 * ffmpeg가 있어야 한다(apt). 그림은 1600px WebP(한 장 90KB쯤)로 줄이고 30일 뒤 지운다(확장을 쓰는 화면은 남긴다).
 *
 * 남기는 것 (~/.local/state/badge-collector/screens/)
 *  - <시각>_<채널 ID>.webp
 *  - frames.json   화면 목록. 이 작업만 쓴다
 *  - labels.json   사람이 표시한 답. 현황판 서비스만 쓴다
 */
import { execFileSync } from 'child_process';
import { mkdirSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { hasPanel, keepFrame, PANEL_H, PANEL_W, pickTargets, type Frame } from './screens-judge.ts';
import { chatWindow, screensClient } from './screens-jev.ts';
import { readFrames, readLabels, SCREENS_DIR, writeFrames } from './screens-store.ts';
import { fetchJson, fetchText } from './state.ts';

const PER_RUN = 14;
const PAGES = 6;
/** 한 번에 Jev에 물을 수. 밀린 화면이 있어도 다음 시각까지 끝나게 */
const JEV_PER_RUN = 200;
const API = 'https://api.chzzk.naver.com/service';

interface Live { channelId: string; channelName: string; viewers: number; title: string }

async function lives(): Promise<Live[]> {
    const out = new Map<string, Live>();
    let next: Record<string, string> | undefined;
    for (let i = 0; i < PAGES; i++) {
        const query = new URLSearchParams({ size: '50', sortType: 'POPULAR', ...next });
        const { content } = await fetchJson<{ content: { data: any[]; page?: { next?: Record<string, string> } } }>(`${API}/v1/lives?${query}`);
        for (const d of content.data) {
            // 연령 제한 방송은 로그인 없이 영상을 받을 수 없다
            if (d.adult) continue;
            out.set(d.channel.channelId, { channelId: d.channel.channelId, channelName: d.channel.channelName, viewers: d.concurrentUserCount, title: d.liveTitle ?? '' });
        }
        next = content.page?.next;
        if (!next) break;
    }
    return [...out.values()];
}

/** 가장 높은 화질에서 한 장. 그림을 저장하고 채팅창이 보이는지 돌려준다 */
async function capture(channelId: string, file: string): Promise<boolean> {
    const { content } = await fetchJson<{ content: { livePlaybackJson?: string } }>(`${API}/v3/channels/${channelId}/live-detail`);
    const media = JSON.parse(content.livePlaybackJson ?? '{}').media as { mediaId: string; path: string }[] | undefined;
    const url = media?.find((m) => m.mediaId === 'HLS')?.path;
    if (!url) throw new Error('영상 주소가 없음');
    const heights = [...(await fetchText(url)).matchAll(/RESOLUTION=\d+x(\d+)/g)].map((m) => Number(m[1]));
    if (!heights.length) throw new Error('화질 목록이 없음');
    const best = heights.indexOf(Math.max(...heights));
    // 치지직 조각 파일은 확장자가 .m4v라 ffmpeg가 거절한다. extension_picky로 그 검사를 뺀다
    const rgb = execFileSync('ffmpeg', [
        '-v', 'error', '-y', '-threads', '1', '-extension_picky', '0', '-i', url,
        '-map', `0:v:${best}`, '-frames:v', '1', '-vf', 'scale=1600:-2', '-c:v', 'libwebp', '-quality', '75', '-update', '1', file,
        '-map', `0:v:${best}`, '-frames:v', '1', '-vf', `scale=${PANEL_W}:${PANEL_H}:flags=neighbor`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
    ], { timeout: 40_000, maxBuffer: 4 * PANEL_W * PANEL_H * 3 });
    if (rgb.length !== PANEL_W * PANEL_H * 3) throw new Error(`화면 크기가 다름 (${rgb.length})`);
    return hasPanel(rgb);
}

mkdirSync(SCREENS_DIR, { recursive: true });
const now = Date.now();
const labels = readLabels();
const frames: Frame[] = readFrames().filter((f) => keepFrame(f, labels, now));
const targets = pickTargets(await lives(), frames, labels, now, PER_RUN);
let failed = 0;
for (const t of targets) {
    const at = Date.now();
    const id = `${at}_${t.channelId}`;
    const file = join(SCREENS_DIR, `${id}.webp`);
    try {
        const panel = await capture(t.channelId, file);
        frames.push({ id, at, ...t, panel });
        console.log(`${t.channelName} ${panel ? '채팅창 있음' : '-'}`);
    } catch (e) {
        failed++;
        rmSync(file, { force: true });
        console.error(`${t.channelName} 실패: ${String((e as Error).message).slice(-200)}`);
    }
}
// 답하지 않은 화면 가운데 묻지 못한 것. 최근 것부터
const ask = frames.filter((f) => f.jev === undefined && !labels[f.id]).sort((a, b) => b.at - a.at).slice(0, JEV_PER_RUN);
if (ask.length && process.env.TYPESAFE_API_KEY) {
    const client = screensClient();
    let next = 0, missed = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
        while (next < ask.length) {
            const f = ask[next++];
            try {
                f.jev = await chatWindow(client, join(SCREENS_DIR, `${f.id}.webp`));
            } catch (e) {
                if (!missed++) console.error(`Jev 실패 ${f.channelName}: ${String((e as Error).message).slice(-200)}`);
            }
        }
    }));
    console.log(`[screens] Jev ${ask.length - missed}/${ask.length}장`);
} else if (ask.length) console.warn('[screens] TYPESAFE_API_KEY 없음. 배경색 규칙만 쓴다');
writeFrames(frames);
// 목록에 없는 그림은 버린다(30일이 지났거나 도중에 멈춘 것)
const known = new Set(frames.map((f) => `${f.id}.webp`));
for (const f of readdirSync(SCREENS_DIR)) if (f.endsWith('.webp') && !known.has(f)) rmSync(join(SCREENS_DIR, f));
console.log(`[screens] ${targets.length - failed}/${targets.length}장, 보관 ${frames.length}장`);
// 하나도 못 받았으면 실패로 남겨 heartbeat가 알리게 한다
if (targets.length && failed === targets.length) process.exit(1);
