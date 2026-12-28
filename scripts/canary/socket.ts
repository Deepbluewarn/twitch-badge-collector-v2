/**
 * Chzzk 채팅 소켓 canary — 인기 라이브 몇 개에 읽기 전용으로 잠깐 붙어, 응답이 확장의
 * 파서 가정과 맞는지 검사한다(판정은 socket-check.ts). 확장은 로드하지 않는다.
 *
 * 소켓 렌더 모드는 HTML 안전망 없이 소켓 우선으로 동작하므로, 프로토콜 변화는 사용자보다
 * 여기서 먼저 잡아야 한다 (docs/reports/2026-10-10-chzzk-socket-protocol.md "결정 사항").
 *
 * 결과:
 *  - error → Discord 알림 + canary-socket-alert.json (ovm의 ops/watch/canary.ts가 읽어 상황실 보고서로 남긴다)
 *  - warn  → Discord 알림만
 *
 * env:
 *  - SOCKET_CANARY_CHANNELS  동시 접속 채널 수 (기본 8)
 *  - SOCKET_CANARY_SECONDS   수집 시간 (기본 120)
 *  - DISCORD_CANARY_WEBHOOK
 *  - CANARY_STATE_DIR  알림 파일과 드문 메시지 모음(socket-rare.json)을 둘 곳. 없으면 리포 루트
 *
 * 드문 메시지(socket-check.ts rareKind)는 실행마다 socket-rare.json에 모은다. 처음 잡힌 종류는
 * `[socket-canary] RARE-NEW <종류>`로 찍고, ovm(ops/watch/canary.ts)이 이 줄을 보고 Discord로 알린다.
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { collectChat, discoverLives } from '../capture/socket-client.ts';
import { checkSocketCapture, mergeMirrorVerdicts, type ChannelCapture, type MirrorVerdict, type RareShape, type SocketCheckResult } from './socket-check.ts';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ALERT_FILE = join(process.env.CANARY_STATE_DIR || REPO_ROOT, 'canary-socket-alert.json');
const RARE_FILE = join(process.env.CANARY_STATE_DIR || REPO_ROOT, 'socket-rare.json');
/** 장식마다 마지막 판정 (socket-check.ts mergeMirrorVerdicts) */
const MIRROR_FILE = join(process.env.CANARY_STATE_DIR || REPO_ROOT, 'socket-mirror.json');
/** 렌더러가 모르는 종류를 치지직 화면에 넣어 볼 데이터 (rare.ts, ops/watch/card-check.ts) */
const PACKETS_FILE = join(process.env.CANARY_STATE_DIR || REPO_ROOT, 'rare-packets.json');
/** 종류마다 남기는 모양 수 */
const RARE_SAMPLES = 10;
const CHANNELS = Math.max(1, parseInt(process.env.SOCKET_CANARY_CHANNELS ?? '8', 10));
const SECONDS = Math.max(10, parseInt(process.env.SOCKET_CANARY_SECONDS ?? '120', 10));

async function notifyDiscord(content: string) {
    const url = process.env.DISCORD_CANARY_WEBHOOK;
    if (!url) {
        console.log('[socket-canary] DISCORD_CANARY_WEBHOOK 미설정 — 콘솔 알림만.');
        return;
    }
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: content.slice(0, 1900) }),
    });
    if (!res.ok) console.error(`[socket-canary] Discord fail: ${res.status}`);
}

function summary(r: SocketCheckResult) {
    const s = r.stats;
    return `채널 ${s.connected}/${s.channels} 접속 · 패킷 ${s.packets} · 채팅 ${s.chats} (배지 있음 ${s.withBadges}, 출처 ${JSON.stringify(s.badgeSources)}) · 메시지 종류 ${JSON.stringify(s.byMsgType)}`;
}

interface RareEntry {
    count: number;
    firstAt: string;
    lastAt: string;
    samples: RareShape[];
}

/** 이번 실행의 드문 메시지를 모음 파일에 더하고, 처음 잡힌 종류를 돌려준다. */
function saveRare(rare: SocketCheckResult['rare']): string[] {
    const all: Record<string, RareEntry> = existsSync(RARE_FILE) ? JSON.parse(readFileSync(RARE_FILE, 'utf8')) : {};
    const now = new Date().toISOString();
    const fresh: string[] = [];
    for (const [kind, { count, shapes }] of Object.entries(rare)) {
        const e = all[kind] ?? (fresh.push(kind), { count: 0, firstAt: now, lastAt: now, samples: [] });
        e.count += count;
        e.lastAt = now;
        for (const s of shapes) {
            if (e.samples.length < RARE_SAMPLES && !e.samples.some(x => JSON.stringify(x) === JSON.stringify(s))) e.samples.push(s);
        }
        all[kind] = e;
    }
    if (Object.keys(rare).length) writeFileSync(RARE_FILE, JSON.stringify(all, null, 2));
    return fresh;
}

/** blind: 채널을 못 찾는 등 소켓을 확인하지 못했다(깨진 게 아니다). errors: 깨짐 근거 한 줄씩 */
function writeAlert(title: string, lines: string[], extra: { blind?: boolean; errors?: string[] } = {}) {
    writeFileSync(ALERT_FILE, JSON.stringify({
        ...extra,
        label: 'canary-socket',
        labelDescription: 'chzzk 채팅 소켓 canary 자동 감지',
        title,
        body: lines.join('\n'),
        actions: [
            '`npx tsx scripts/capture/chzzk-socket.ts`로 원본을 수집하고 `scripts/capture/analyze-chzzk-socket.ts`로 필드 변화를 확인',
            '`src/platform/chzzk-socket.ts` 파서와 `scripts/canary/socket-check.ts`의 기대값을 함께 갱신',
            '고치기 전까지 사용자 영향이 크면 OTA `constants.socketRender: 0`으로 소켓 모드를 원격으로 끈다 (`docs/ota-selectors.md` 시나리오 D)',
        ],
        capturedAt: new Date().toISOString(),
    }, null, 2));
}

async function main() {
    let captures: ChannelCapture[];
    try {
        const targets = await discoverLives(CHANNELS);
        const until = Date.now() + SECONDS * 1000;
        captures = targets.map(t => ({ channel: `${t.channelName} (${t.chatChannelId})`, raws: [] as string[] }));
        console.log(`[socket-canary] ${targets.length}개 채널에 ${SECONDS}초 접속`);
        await Promise.all(targets.map((t, i) =>
            collectChat(t.chatChannelId!, until, raw => captures[i].raws.push(raw))
                .catch(err => console.error(`[socket-canary] ${t.channelName}: ${err.message}`))));
        await new Promise(r => setTimeout(r, Math.max(0, until - Date.now()) + 1500));
    } catch (err) {
        const msg = `라이브 목록/채팅 채널 조회 실패: ${(err as Error).message}`;
        console.error(`[socket-canary] ${msg}`);
        writeAlert('chzzk socket canary: 채널 조회 실패', [msg], { blind: true });
        await notifyDiscord(`🔴 **chzzk socket canary** — ${msg}`);
        process.exit(1);
    }

    const r = checkSocketCapture(captures);
    console.log(`[socket-canary] ${summary(r)}`);
    r.errors.forEach(e => console.error(`[socket-canary] ERROR ${e}`));
    r.warnings.forEach(w => console.warn(`[socket-canary] WARN ${w}`));
    // 수집 창 장식 판정 (src/render/chzzk-mirror.ts). canary.ts가 MIRROR 줄을 위험 사건 mirror:contract:<id>로 올린다
    if (Object.keys(r.mirror).length) console.log(`[socket-canary] 장식 ${JSON.stringify(Object.fromEntries(Object.entries(r.mirror).map(([k, v]) => [k, `${v.failed}/${v.seen}`])))}`);
    try {
        const prev: Record<string, MirrorVerdict> = existsSync(MIRROR_FILE) ? JSON.parse(readFileSync(MIRROR_FILE, 'utf8')) : {};
        const verdicts = mergeMirrorVerdicts(prev, r, new Date().toISOString());
        writeFileSync(MIRROR_FILE, JSON.stringify(verdicts, null, 2));
        for (const [id, v] of Object.entries(verdicts)) if (v.failure) console.warn(`[socket-canary] MIRROR ${id} ${v.failure} (판정 ${v.at})`);
    } catch (err) {
        console.error(`[socket-canary] socket-mirror.json 저장 실패: ${(err as Error).message}`);
    }
    if (Object.keys(r.rare).length) console.log(`[socket-canary] 드문 메시지 ${JSON.stringify(Object.fromEntries(Object.entries(r.rare).map(([k, v]) => [k, v.count])))}`);
    try {
        saveRare(r.rare).forEach(k => console.log(`[socket-canary] RARE-NEW ${k}`));
        const fresh = Object.entries(r.rarePackets);
        if (fresh.length) {
            const known = existsSync(PACKETS_FILE) ? JSON.parse(readFileSync(PACKETS_FILE, 'utf8')) : {};
            for (const [k, packet] of fresh) known[k] ??= { at: Date.now(), ...packet };
            writeFileSync(PACKETS_FILE, JSON.stringify(known, null, 2));
        }
    } catch (err) {
        console.error(`[socket-canary] socket-rare.json 저장 실패: ${(err as Error).message}`);
    }

    if (r.errors.length) {
        const lines = ['## 오류', ...r.errors.map(e => `- ${e}`)];
        if (r.warnings.length) lines.push('', '## 경고', ...r.warnings.map(w => `- ${w}`));
        lines.push('', `- ${summary(r)}`);
        // 채팅 채널을 하나도 못 찾았으면 확인을 못 한 것이다
        const blind = r.errors.length === 1 && r.errors[0].startsWith('채팅 채널을 하나도 찾지 못했');
        writeAlert(`chzzk socket canary: ${r.errors[0].slice(0, 80)}`, lines, { blind, errors: r.errors });
        await notifyDiscord(['🔴 **chzzk socket canary — 소켓 응답이 파서 가정과 다릅니다**', ...r.errors.map(e => `- ${e}`), ...r.warnings.map(w => `- ⚠ ${w}`), summary(r)].join('\n'));
        process.exit(1);
    }
    if (r.warnings.length) {
        await notifyDiscord(['🟡 **chzzk socket canary — 처음 보는 값**', ...r.warnings.map(w => `- ${w}`), summary(r)].join('\n'));
    }
    process.exit(0);
}

main();
