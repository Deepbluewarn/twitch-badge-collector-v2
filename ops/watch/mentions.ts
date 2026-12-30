/**
 * 방송 언급 감시. 시청자 많은 치지직 라이브 채팅을 계속 듣다가 확장 이름이 나오면 기록하고 상황실이 알리게 한다.
 * 스토어 방문이 새벽에 한꺼번에 몰리는데(2026-11-15, 11-18, 11-21) 경로가 구글과 direct로 섞여 있어
 * 어느 방송에서 소개됐는지 알 수 없었다. 그걸 그 시각에 잡으려고 만들었다.
 *
 * 상주 서비스(ops/systemd/badge-mentions.service). CYCLE마다 시청자 MIN_VIEWERS명 이상 라이브를 (많아야 MAX개) 다시 골라 붙는다.
 * 처음엔 상위 40개만 봤는데 2026-11-25 15시 몰림(전국에서 3분 안에 구글 검색 유입)을 못 잡아 넓혔다.
 * 채팅 본문은 언급으로 판정된 것만, 닉네임과 사용자 ID 없이 남긴다. 판정 규칙은 mention-match.ts.
 * 약한 언급은 AFTER만큼 기다렸다가 앞뒤 채팅을 Jev에 넣어 채팅 수집 확장 얘기인지 확률을 같이 남긴다(mention-context.ts).
 * 그래서 약한 언급은 1분 늦게 기록된다. 관련 있는 언급은 앞뒤 5분 채팅도 닉네임 없이 7일 동안 남긴다(mention-clips.ts).
 *
 * 남기는 것 (~/.local/state/badge-collector/)
 *  - mentions.jsonl            언급마다 한 줄 (추가만)
 *  - mention-clips/           관련 있는 언급의 앞뒤 채팅
 *  - watch/checks/mention.json 최근 KEEP 안의 언급 묶음 (참고 사건 mention:<채널>:<한국 시각 시>)
 *  - runs/mentions.json        CYCLE마다 성공 기록. heartbeat가 멈춤을 잡는다
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { collectChat, discoverLives, type LiveTarget } from '../../scripts/capture/socket-client.ts';
import { AFTER, BEFORE, jevClient, judgeMention, type ContextChat } from './mention-context.ts';
import { CLIP_BEFORE, ClipRecorder } from './mention-clips.ts';
import { matchMention, mentionFindings, relevant, type Mention } from './mention-match.ts';
import { writeCheck } from './state.ts';

const MIN_VIEWERS = 100;
const MAX = 500;
const CYCLE = 20 * 60_000;
/** 이만큼 지난 언급은 보고서에서 뺀다(참고 사건이라 사라져도 알리지 않는다) */
const KEEP = 6 * 3_600_000;
const CHAT = 93101;

const STATE = join(homedir(), '.local/state/badge-collector');
const LOG = join(STATE, 'mentions.jsonl');
const RUN = join(STATE, 'runs/mentions.json');

let recent: Mention[] = loadRecent();
let chats = 0;

/** 채널마다 최근 채팅 (앞뒤 문맥용) */
const buffers = new Map<string, ContextChat[]>();
const KEEP_CHATS = Math.max(BEFORE, CLIP_BEFORE) + AFTER + 30_000;
const clips = new ClipRecorder();
/** 같은 방송에서 잇따른 약한 언급은 문맥이 거의 같아 한 번 본 확률을 이만큼 다시 쓴다(2026-11-25 토아 방송은 30초에 26건) */
const REUSE = 2 * 60_000;
const judged = new Map<string, { at: number; p: Promise<number | undefined> }>();
const jev = process.env.TYPESAFE_API_KEY ? jevClient() : null;
if (!jev) console.warn('[mentions] TYPESAFE_API_KEY 없음. 약한 언급을 Jev 없이 남긴다');

const role = (profile: unknown) => {
    const code = typeof profile === 'string' ? profile.match(/"userRoleCode":"(\w+)"/)?.[1] : undefined;
    return code === 'streamer' ? '스트리머' : code === 'streaming_chat_manager' ? '매니저' : '시청자';
};

function remember(channelId: string, c: ContextChat): void {
    const buf = buffers.get(channelId) ?? [];
    buf.push(c);
    let drop = 0;
    while (drop < buf.length && buf[drop].at < c.at - KEEP_CHATS) drop++;
    if (drop) buf.splice(0, drop);
    buffers.set(channelId, buf);
}

function judge(m: Mention): Promise<number | undefined> {
    const last = judged.get(m.channelId);
    if (last && m.at - last.at < REUSE) return last.p;
    const buf = buffers.get(m.channelId) ?? [];
    const before = buf.filter((c) => c.at >= m.at - BEFORE && c.at < m.at);
    const after = buf.filter((c) => c.at > m.at && c.at <= m.at + AFTER);
    const p = judgeMention(jev!, m.text, m.category, before, after).catch((e) => {
        console.error(`[mentions] Jev 실패 ${m.channelName}`, e);
        return undefined;
    });
    judged.set(m.channelId, { at: m.at, p });
    return p;
}

function record(m: Mention): void {
    appendFileSync(LOG, JSON.stringify(m) + '\n');
    recent.push(m);
    // 앞뒤 채팅을 못 써도 언급 기록과 알림은 이어 간다
    if (relevant(m)) try {
        clips.mention(m, buffers.get(m.channelId) ?? []);
    } catch (e) {
        console.error(`[mentions] 앞뒤 채팅을 못 씀 ${m.channelName}`, e);
    }
    console.log(`[mention] ${m.strength}${m.jev === undefined ? '' : ` jev ${m.jev.toFixed(2)}`} ${m.channelName}: ${m.text}`);
    if (m.strength === 'strong') report();
}

function loadRecent(): Mention[] {
    if (!existsSync(LOG)) return [];
    const since = Date.now() - KEEP;
    return readFileSync(LOG, 'utf8').trim().split('\n').slice(-500).flatMap((line) => {
        try {
            const m = JSON.parse(line) as Mention;
            return m.at >= since ? [m] : [];
        } catch {
            return [];
        }
    });
}

function report(): void {
    recent = recent.filter((m) => m.at >= Date.now() - KEEP);
    const findings = mentionFindings(recent);
    writeCheck({ check: 'mention', at: Date.now(), status: findings.length ? 'issue' : 'ok', findings });
}

function onRaw(live: LiveTarget, raw: string): void {
    let p: { cmd?: number; bdy?: unknown };
    try {
        p = JSON.parse(raw);
    } catch {
        return;
    }
    if (p.cmd !== CHAT || !Array.isArray(p.bdy)) return;
    for (const r of p.bdy as { msg?: unknown; msgTime?: unknown }[]) {
        chats++;
        if (typeof r.msg !== 'string') continue;
        const at = typeof r.msgTime === 'number' ? r.msgTime : Date.now();
        const chat: ContextChat = { at, role: role((r as { profile?: unknown }).profile), text: r.msg.replace(/\s+/g, ' ').slice(0, 200) };
        remember(live.channelId, chat);
        clips.chat(live.channelId, chat);
        const strength = matchMention(r.msg);
        if (!strength) continue;
        const m: Mention = {
            at,
            channelId: live.channelId,
            channelName: live.channelName,
            viewers: live.viewers,
            category: live.category,
            strength,
            text: r.msg.replace(/\s+/g, ' ').slice(0, 200),
        };
        if (strength === 'strong' || !jev) {
            record(m);
            continue;
        }
        setTimeout(() => void judge(m).then((p) => record(p === undefined ? m : { ...m, jev: Math.round(p * 100) / 100 })), AFTER + 5_000);
    }
}

async function cycle(): Promise<void> {
    const start = Date.now();
    const until = start + CYCLE;
    // 더 이상 듣지 않는 방송의 채팅은 버린다
    for (const [id, buf] of buffers) if (!buf.length || buf.at(-1)!.at < start - KEEP_CHATS) buffers.delete(id);
    for (const [id, j] of judged) if (j.at < start - REUSE) judged.delete(id);
    const lives = await discoverLives(MAX, MIN_VIEWERS);
    chats = 0;
    const joined = await Promise.allSettled(lives.map((l) => collectChat(l.chatChannelId!, until, (raw) => onRaw(l, raw))));
    const ok = joined.filter((r) => r.status === 'fulfilled').length;
    console.log(`[mentions] 방송 ${ok}/${lives.length}개에 붙음 (시청 ${lives.at(-1)?.viewers ?? 0}명 이상)`);
    report();
    await new Promise((r) => setTimeout(r, Math.max(0, until - Date.now()) + 2000));
    const found = recent.filter((m) => m.at >= start).length;
    console.log(`[mentions] ${new Date().toISOString()} 채팅 ${chats}건, 언급 ${found}건`);
    if (ok === 0) throw new Error('붙은 방송이 없다');
    writeFileSync(RUN, JSON.stringify({ job: 'mentions', start: Math.floor(start / 1000), end: Math.floor(Date.now() / 1000), code: 0, lastOk: Math.floor(Date.now() / 1000) }) + '\n');
}

async function main(): Promise<void> {
    mkdirSync(join(STATE, 'runs'), { recursive: true });
    report();
    setInterval(() => {
        try {
            clips.tick(Date.now());
        } catch (e) {
            console.error('[mentions] 앞뒤 채팅 정리 실패', e);
        }
    }, 30_000);
    for (;;) {
        try {
            await cycle();
        } catch (e) {
            // 목록, 토큰을 못 받았다. 잠깐 쉬고 다시. 계속되면 runs 기록이 낡아 heartbeat가 알린다
            console.error(`[mentions] ${new Date().toISOString()}`, e);
            await new Promise((r) => setTimeout(r, 60_000));
        }
    }
}

main();
