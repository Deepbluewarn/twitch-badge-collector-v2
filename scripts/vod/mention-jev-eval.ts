/**
 * 지난 방송 언급에 다시보기 채팅으로 앞뒤 문맥을 붙여 Jev 판정(ops/watch/mention-context.ts)을 시험한다.
 * 2026-11-29 약한 언급 47건으로 Jev가 채팅 수집 확장 얘기와 다른 확장 얘기를 가르는지 볼 때 만들었다.
 *
 *   npx tsx scripts/vod/mention-jev-eval.ts <mentions.jsonl> <결과 파일>
 *
 * 결과 파일에는 언급마다 확률, 방송, 앞뒤 채팅(역할과 본문만)을 남긴다. 다시보기가 없으면 건너뛴다.
 * env: TYPESAFE_API_KEY (~/.config/badge-collector/community-watch.env)
 */
import { appendFileSync, readFileSync, writeFileSync } from 'fs';
import { AFTER, BEFORE, jevClient, judgeMention, type ContextChat } from '../../ops/watch/mention-context.ts';
import type { Mention } from '../../ops/watch/mention-match.ts';
import { eachChat, kst, recentReplays, replayStart, type Replay } from './vod-chat.ts';

const [file, out] = process.argv.slice(2);
if (!file || !out) {
    console.error('사용: mention-jev-eval.ts <mentions.jsonl> <결과 파일>');
    process.exit(2);
}
const mentions: Mention[] = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const role = (who: string) => (who.startsWith('스트리머') ? '스트리머' : who === '매니저' ? '매니저' : '시청자');

const replays = new Map<string, (Replay & { start: number | null })[]>();
async function replayAt(channelId: string, at: number): Promise<number | null> {
    if (!replays.has(channelId)) {
        const list = await recentReplays(channelId, 10);
        replays.set(channelId, await Promise.all(list.map(async (v) => ({ ...v, start: await replayStart(v.videoNo) }))));
    }
    const v = replays.get(channelId)!.find((r) => r.start && r.start <= at && at <= r.start + r.duration * 1000);
    return v?.videoNo ?? null;
}

writeFileSync(out, '');
const client = jevClient();
for (const m of mentions) {
    const videoNo = await replayAt(m.channelId, m.at);
    const head = `${kst(m.at)} ${m.channelName} (${m.category}, ${m.viewers}명) "${m.text}"`;
    if (!videoNo) {
        appendFileSync(out, `## -- ${head}\n다시보기 없음\n\n`);
        console.log(`--   ${head}`);
        continue;
    }
    const before: ContextChat[] = [];
    const after: ContextChat[] = [];
    const start = replays.get(m.channelId)!.find((r) => r.videoNo === videoNo)!.start!;
    let skipped = false;
    await eachChat(videoNo, (c) => {
        // 언급 그 채팅은 빼고 앞뒤로 나눈다
        if (!skipped && c.text.replace(/\s+/g, ' ').slice(0, 200) === m.text && Math.abs(c.at - m.at) < 5000) {
            skipped = true;
            return;
        }
        (c.at < m.at ? before : after).push({ at: c.at, role: role(c.who), text: c.text });
    }, { start, from: m.at - BEFORE, to: m.at + AFTER });
    const p = await judgeMention(client, m.text, m.category, before, after);
    appendFileSync(out, `## ${p.toFixed(2)} ${head}\n${before.slice(-25).map((c) => `  ${kst(c.at).slice(11)} ${c.role}: ${c.text}`).join('\n')}\n  >> ${m.text}\n${after.slice(0, 12).map((c) => `  ${kst(c.at).slice(11)} ${c.role}: ${c.text}`).join('\n')}\n\n`);
    console.log(`${p.toFixed(2)} ${head} (앞 ${before.length}, 뒤 ${after.length})`);
}
