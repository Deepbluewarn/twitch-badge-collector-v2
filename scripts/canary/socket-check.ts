/**
 * 치지직 채팅 소켓 canary 판정 — 받은 패킷이 확장의 파서(src/platform/chzzk-socket.ts)가
 * 가정하는 모양과 맞는지 본다. 확장 동작 자체(탭 설치, 렌더)는 보지 않는다.
 *
 *  - error: 확장이 지금 깨졌거나 곧 깨질 변화. 접속 불가, 채팅 0건, 파싱 실패, 의존 필드 소실.
 *  - warn:  처음 보는 값. 당장 깨지진 않지만 새 기능·종류가 생겼다는 신호(cmd, 메시지 종류 등).
 *
 * 비율 기준을 둔 이유: 한두 건의 이상한 패킷(테스트 계정, 특수 이벤트)으로 알림이 뜨면
 * 아무도 안 보게 된다. 대다수가 바뀌었을 때만 error로 올린다.
 * 순수 함수 — 네트워크 없이 테스트한다.
 */
import { normalizeChzzkMessage, parseChzzkBlindEvent } from '../../src/platform/chzzk-socket.ts';
import { toChzzkChatView } from '../../src/render/chzzk-chat-view.ts';
import { CHZZK_MIRROR } from '../../src/render/chzzk-mirror.ts';
import { needsCard, rarePacket, type RarePacket } from './rare.ts';

/** 번들(vendor)의 채팅 클라이언트가 처리하는 cmd + 우리가 보내는 요청의 응답. 2026-10 확인. */
export const KNOWN_CMDS = new Set([0, 10000, 10100, 15101, 93006, 93101, 93102, 94002, 94005, 94006, 94008, 94009, 94010, 94011, 94015]);
/** 번들 enum Bg 중 서버가 보내는 값. */
export const KNOWN_MSG_TYPES = new Set([1, 10, 11, 12, 13, 15, 30]);
/** 번들 enum ky (94008 blindType). */
export const KNOWN_BLIND_TYPES = new Set(['CANCEL', 'BLIND', 'HIDDEN', 'RECLAIM', 'FILTERED', 'CBOTBLIND']);
/**
 * 번들 enum Oy(NORMAL/BLIND/CBOTBLIND) + 94008로 가려진 채팅이 상태에 그 blindType을 달고 오는 값.
 * 2026-10-21 canary에서 HIDDEN 확인. CANCEL은 NORMAL로 돌아가므로 상태로 남지 않는다.
 */
export const KNOWN_STATUSES = new Set(['NORMAL', ...[...KNOWN_BLIND_TYPES].filter(t => t !== 'CANCEL')]);

/** 이 비율을 넘게 깨져야 error. */
export const BROKEN_RATIO = 0.05;
/**
 * 후원 금액은 비율에 더해 이만큼은 깨져야 error. 후원은 표본이 한 시간에 열 몇 건이라 한 건만으로 비율을 넘는다
 * (2026-12-27, 내용도 extras도 빈 익명 후원 1건에 깨짐 알림). 형식이 정말 바뀌면 후원 전부가 깨져 이 수를 넘는다.
 */
export const MIN_BROKEN_DONATIONS = 3;
/** 처음 보는 cmd 알림에 붙이는 원본 길이. Discord 한 메시지(2000자)에 여러 개가 들어가야 한다. */
export const UNKNOWN_SAMPLE_CHARS = 300;
/** 배지가 하나도 안 나오는 걸 "깨짐"으로 보려면 이만큼은 채팅이 있어야 한다. */
export const MIN_CHATS_FOR_BADGE_CHECK = 200;

/** 드문 메시지 모양에서 값을 그대로 남기는 extras 키. 나머지 글자 값은 길이만 남긴다(닉네임, 상품명 등). */
const ENUM_KEYS = /(^type|Type|Code|[sS]tatus)$/;

/** 드문 메시지의 모양. 값은 기록하지 않는다 — 숫자, 참거짓, 종류 값만. */
export interface RareShape {
    uid: 'anonymous' | 'user';
    message: 'empty' | 'text';
    /** profile 키 목록. profile이 없으면 null. */
    profile: string[] | null;
    extras: Record<string, string>;
    /** 응원 배경 같은 profile 안쪽 효과의 모양 (값 대신 종류). 효과가 없으면 없다 */
    chatEffect?: unknown;
}

/**
 * 렌더러에 템플릿이 없거나 실제로 본 적이 없는 메시지 종류(2026-11-07). 잡히면 모양을 모아 템플릿을 만들 근거로 쓴다.
 *  - party:<extras.type>  type 13 파티 알림
 *  - shop                 type 15 상점 구매
 *  - donation:<종류>       CHAT, MISSION 말고 다른 후원 (PARTY, MISSION_PARTICIPATION, VIDEO 등)
 *  - gift:sender          보낸 사람 profile이 실린 받은 사람 알림 (받는 사람을 고른 선물)
 *  - type:<코드>           처음 보는 msgTypeCode. 원본이 안 남아 무슨 메시지인지 모르던 문제(2026-11-17, 121)
 */
export function rareKind(type: number, extras: Json | null, hasProfile: boolean): string | null {
    if (!KNOWN_MSG_TYPES.has(type)) return `type:${type}`;
    if (type === 13) return `party:${extras?.type ?? '?'}`;
    if (type === 15) return 'shop';
    if (type === 10 && extras?.donationType !== 'CHAT' && extras?.donationType !== 'MISSION') return `donation:${extras?.donationType ?? '?'}`;
    if (type === 12 && extras?.giftType === 'SUBSCRIPTION_GIFT_RECEIVER' && hasProfile) return 'gift:sender';
    return null;
}

function describeValue(key: string, v: unknown): string {
    if (v === null) return 'null';
    if (Array.isArray(v)) return `array(${v.length})`;
    if (typeof v === 'string') return ENUM_KEYS.test(key) ? `"${v.slice(0, 40)}"` : `string(${v.length})`;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    return typeof v;
}

/** 값 대신 종류만 남긴 모양 (깊이 3까지) */
function typeShape(v: unknown, depth = 0): unknown {
    if (v === null || typeof v !== 'object') return v === null ? 'null' : typeof v;
    if (Array.isArray(v)) return `array(${v.length})`;
    if (depth >= 3) return 'object';
    return Object.fromEntries(Object.keys(v).sort().map(k => [k, typeShape((v as Json)[k], depth + 1)]));
}

export function rareShape(it: Json, profile: Json | null, extras: Json | null): RareShape {
    const effect = profile?.streamingProperty?.chatEffect;
    return {
        ...(effect != null ? { chatEffect: typeShape(effect) } : {}),
        uid: (it.uid ?? it.userId) === 'anonymous' ? 'anonymous' : 'user',
        message: typeof (it.msg ?? it.content) === 'string' && (it.msg ?? it.content).trim() ? 'text' : 'empty',
        profile: profile ? Object.keys(profile).sort() : null,
        extras: Object.fromEntries(Object.keys(extras ?? {}).sort().map(k => [k, describeValue(k, extras![k])])),
    };
}

export interface ChannelCapture {
    channel: string;
    raws: string[];
}

/** deriveDisplayBadges가 배지를 꺼내는 곳 */
export type BadgeSource = 'profileBadge' | 'donationRanking' | 'subscription' | 'fevertimeLeader' | 'viewerBadges';
/** 흔해서 채팅이 충분한데 한 번도 안 나오면 필드가 옮겨진 것으로 보는 출처. 나머지는 원래 드물어 횟수만 센다 */
const COMMON_BADGE_SOURCES: { source: BadgeSource; field: string }[] = [
    { source: 'subscription', field: 'streamingProperty.subscription' },
    { source: 'viewerBadges', field: 'viewerBadges' },
];

export interface SocketCheckResult {
    errors: string[];
    warnings: string[];
    stats: {
        channels: number;
        connected: number;
        packets: number;
        chats: number;
        withBadges: number;
        /** 배지가 나오는 출처(deriveDisplayBadges)가 채팅에 실린 횟수 */
        badgeSources: Record<BadgeSource, number>;
        byCmd: Record<string, number>;
        byMsgType: Record<string, number>;
    };
    /** 드문 메시지 종류(rareKind)별 건수와 모양. 같은 모양은 한 번만. */
    rare: Record<string, { count: number; shapes: RareShape[] }>;
    /** 렌더러가 모르는 종류마다 하나. 치지직 화면에 넣어 볼 데이터 (rare.ts) */
    rarePackets: Record<string, RarePacket>;
    /**
     * 수집 창이 따라 그리는 장식(src/render/chzzk-mirror.ts)마다: 그 장식이 실린 패킷 수, 우리 뷰 모델이
     * 기대와 다르게 나온 수, 다른 이유(서로 다른 것 3개까지). 장식이 실린 패킷은 드문 메시지 mirror:<id>로도 모은다.
     */
    mirror: Record<string, { seen: number; failed: number; reasons: string[] }>;
    /** mirror 중 기대와 다른 비율이 BROKEN_RATIO를 넘은 장식. 한 줄씩 */
    mirrorFailures: { id: string; line: string }[];
}

type Json = Record<string, any>;

function parseJson(v: unknown): { ok: boolean; value: Json | null } {
    if (v === null || v === undefined) return { ok: true, value: null };
    if (typeof v === 'object') return { ok: true, value: v as Json };
    if (typeof v !== 'string') return { ok: false, value: null };
    try {
        const parsed = JSON.parse(v);
        return parsed && typeof parsed === 'object' ? { ok: true, value: parsed } : { ok: false, value: null };
    } catch {
        return { ok: false, value: null };
    }
}

const inc = (m: Record<string, number>, k: string | number) => { m[k] = (m[k] ?? 0) + 1; };
const pct = (n: number, d: number) => `${n}/${d} (${d ? Math.round((n / d) * 100) : 0}%)`;

export function checkSocketCapture(captures: ChannelCapture[]): SocketCheckResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    const byCmd: Record<string, number> = {};
    const byMsgType: Record<string, number> = {};
    /** cmd → 처음 본 원본 일부. 알림만 보고 무슨 패킷인지 알 수 있게 한다. */
    const unknownCmds = new Map<string, string>();
    const unknownTypes = new Set<string>();
    const unknownStatuses = new Set<string>();
    const unknownBlindTypes = new Set<string>();
    const rare: SocketCheckResult['rare'] = {};
    const rarePackets: SocketCheckResult['rarePackets'] = {};
    const mirror: SocketCheckResult['mirror'] = {};

    let packets = 0, badJson = 0, connected = 0;
    let items = 0, parseFailed = 0, chats = 0, withBadges = 0;
    let profiles = 0, profileBroken = 0, nicknameMissing = 0, badgeFieldsMissing = 0;
    let extrasBroken = 0, nonHttpsBadges = 0;
    const badgeSources: Record<BadgeSource, number> = { profileBadge: 0, donationRanking: 0, subscription: 0, fevertimeLeader: 0, viewerBadges: 0 };
    let donations = 0, donationAmountBroken = 0;
    let blinds = 0, blindParseFailed = 0;

    for (const { raws } of captures) {
        let sawConnected = false;
        for (const raw of raws) {
            packets++;
            let p: Json;
            try { p = JSON.parse(raw); } catch { badJson++; continue; }
            inc(byCmd, p.cmd);
            if (!KNOWN_CMDS.has(p.cmd) && !unknownCmds.has(String(p.cmd))) unknownCmds.set(String(p.cmd), raw.slice(0, UNKNOWN_SAMPLE_CHARS));
            if (p.cmd === 10100) sawConnected = true;

            if (p.cmd === 94008) {
                blinds++;
                const ev = parseChzzkBlindEvent(p);
                if (!ev) blindParseFailed++;
                else if (!KNOWN_BLIND_TYPES.has(ev.blindType)) unknownBlindTypes.add(ev.blindType);
                continue;
            }

            const list: unknown[] = p.cmd === 15101 ? (p.bdy?.messageList ?? []) : (p.cmd === 93101 || p.cmd === 93102) ? (Array.isArray(p.bdy) ? p.bdy : []) : [];
            for (const it of list as Json[]) {
                items++;
                const chat = normalizeChzzkMessage(it);
                if (!chat) { parseFailed++; continue; }
                inc(byMsgType, chat.type);
                if (!KNOWN_MSG_TYPES.has(chat.type)) unknownTypes.add(String(chat.type));
                if (!KNOWN_STATUSES.has(chat.status)) unknownStatuses.add(chat.status);

                const ex = parseJson(it.extras);
                if (!ex.ok) extrasBroken++;

                const pr = parseJson(it.profile);
                const kind = rareKind(chat.type, ex.value, !!pr.value);
                if (kind) {
                    const shape = rareShape(it, pr.value, ex.value);
                    const r = (rare[kind] ??= { count: 0, shapes: [] });
                    r.count++;
                    if (needsCard(kind)) rarePackets[kind] ??= rarePacket(p.cmd, it);
                    if (!r.shapes.some(s => JSON.stringify(s) === JSON.stringify(shape))) r.shapes.push(shape);
                }

                const packet = { type: chat.type, profile: pr.value, extras: ex.value ?? {} };
                let view: ReturnType<typeof toChzzkChatView> | undefined;
                for (const m of CHZZK_MIRROR) {
                    if (!m.present(packet)) continue;
                    const r = (mirror[m.id] ??= { seen: 0, failed: 0, reasons: [] });
                    r.seen++;
                    view ??= toChzzkChatView(chat);
                    const reason = m.expect(packet, chat, view);
                    if (reason) {
                        r.failed++;
                        if (r.reasons.length < 3 && !r.reasons.includes(reason)) r.reasons.push(reason);
                    }
                    const shape = rareShape(it, pr.value, ex.value);
                    const rr = (rare[`mirror:${m.id}`] ??= { count: 0, shapes: [] });
                    rr.count++;
                    if (rr.shapes.length < 10 && !rr.shapes.some(x => JSON.stringify(x) === JSON.stringify(shape))) rr.shapes.push(shape);
                }

                if (chat.type === 10) {
                    donations++;
                    if (typeof ex.value?.payAmount !== 'number') donationAmountBroken++;
                }

                // 프로필 없는 건 익명 후원 등 정상 케이스 — 프로필이 있을 때만 필드를 본다.
                if (!pr.ok) { profileBroken++; continue; }
                if (!pr.value || chat.anonymous) continue;
                profiles++;
                if (typeof pr.value.nickname !== 'string' || !pr.value.nickname) nicknameMissing++;
                if (!Array.isArray(pr.value.viewerBadges) && !Array.isArray(pr.value.activityBadges)) badgeFieldsMissing++;

                if (chat.type === 30) continue; // 시스템 알림은 채팅 수집 대상이 아니다
                chats++;
                if (chat.badges.length) withBadges++;
                const sp = pr.value.streamingProperty;
                if (pr.value.badge) badgeSources.profileBadge++;
                if (sp?.realTimeDonationRanking) badgeSources.donationRanking++;
                if (sp?.subscription) badgeSources.subscription++;
                if (sp?.fevertimeLeaderBadges?.length) badgeSources.fevertimeLeader++;
                if (Array.isArray(pr.value.viewerBadges) && pr.value.viewerBadges.length) badgeSources.viewerBadges++;
                nonHttpsBadges += chat.badges.filter(b => !b.startsWith('https://')).length;
            }
        }
        if (sawConnected) connected++;
    }

    // ---- error ----
    if (captures.length === 0) errors.push('채팅 채널을 하나도 찾지 못했습니다 (라이브 목록/live-status API 확인)');
    else if (connected === 0) errors.push(`접속 완료(10100)를 받은 채널이 없습니다 — 0/${captures.length}. 접속 절차(토큰, CONNECT 형식, 서버 주소)가 바뀌었을 수 있습니다`);
    if (connected > 0 && chats === 0) errors.push('접속은 됐지만 채팅을 하나도 읽지 못했습니다 — 채팅 패킷 모양이 바뀌었을 수 있습니다');
    if (badJson > 0 && badJson / Math.max(packets, 1) > BROKEN_RATIO) errors.push(`JSON이 아닌 패킷 ${pct(badJson, packets)} — 전송 형식(압축, 바이너리)이 바뀌었을 수 있습니다`);
    if (parseFailed / Math.max(items, 1) > BROKEN_RATIO) errors.push(`채팅 정규화 실패 ${pct(parseFailed, items)} — 작성자/시각 필드(uid·msgTime 또는 userId·messageTime) 확인`);
    if (profileBroken / Math.max(items, 1) > BROKEN_RATIO) errors.push(`profile JSON 해석 실패 ${pct(profileBroken, items)}`);
    if (extrasBroken / Math.max(items, 1) > BROKEN_RATIO) errors.push(`extras JSON 해석 실패 ${pct(extrasBroken, items)}`);
    if (nicknameMissing / Math.max(profiles, 1) > BROKEN_RATIO) errors.push(`profile.nickname 없음 ${pct(nicknameMissing, profiles)} — 닉네임 필터가 깨집니다`);
    if (badgeFieldsMissing / Math.max(profiles, 1) > BROKEN_RATIO) errors.push(`profile.viewerBadges·activityBadges 둘 다 없음 ${pct(badgeFieldsMissing, profiles)} — 배지 필터가 깨집니다`);
    if (chats >= MIN_CHATS_FOR_BADGE_CHECK && withBadges === 0) errors.push(`채팅 ${chats}건 중 배지가 계산된 채팅이 0건 — deriveDisplayBadges가 가정하는 배지 필드가 바뀌었을 수 있습니다`);
    if (chats >= MIN_CHATS_FOR_BADGE_CHECK) {
        for (const { source, field } of COMMON_BADGE_SOURCES) {
            if (!badgeSources[source]) errors.push(`채팅 ${chats}건에서 배지 출처 profile.${field}가 한 번도 안 나옴. 필드가 옮겨졌으면 소켓 경로에서 이 배지가 전부 빠진다 (deriveDisplayBadges)`);
        }
    }
    if (donationAmountBroken >= MIN_BROKEN_DONATIONS && donationAmountBroken / donations > BROKEN_RATIO) errors.push(`후원 extras.payAmount가 숫자가 아님 ${pct(donationAmountBroken, donations)}`);
    if (blinds > 0 && blindParseFailed / blinds > BROKEN_RATIO) errors.push(`블라인드 이벤트(94008) 해석 실패 ${pct(blindParseFailed, blinds)} — userId·messageTime·blindType 확인`);

    // ---- warn ----
    if (captures.length > 0 && connected > 0 && connected < captures.length / 2) warnings.push(`접속 완료를 받은 채널이 절반 미만 — ${connected}/${captures.length}`);
    for (const [cmd, sample] of unknownCmds) warnings.push(`처음 보는 cmd: ${cmd} — ${sample}`);
    if (unknownTypes.size) warnings.push(`처음 보는 msgTypeCode: ${[...unknownTypes].join(', ')} — 새 메시지 종류. 렌더러에서 일반 채팅으로 그려진다`);
    if (unknownStatuses.size) warnings.push(`처음 보는 msgStatusType: ${[...unknownStatuses].join(', ')} — 렌더러는 블라인드로 처리한다`);
    if (unknownBlindTypes.size) warnings.push(`처음 보는 blindType: ${[...unknownBlindTypes].join(', ')}`);
    if (nonHttpsBadges > 0) warnings.push(`https가 아닌 배지 URL ${nonHttpsBadges}건`);

    // ---- 장식 ----
    const mirrorFailures = Object.entries(mirror)
        .filter(([, r]) => r.failed > 0 && r.failed / r.seen > BROKEN_RATIO)
        .map(([id, r]) => ({
            id,
            line: `${CHZZK_MIRROR.find(m => m.id === id)!.name}: 실제 패킷 ${pct(r.failed, r.seen)}에서 수집 창이 치지직과 다르게 그림 (${r.reasons.join('; ')})`,
        }));

    return {
        errors,
        warnings,
        stats: { channels: captures.length, connected, packets, chats, withBadges, badgeSources, byCmd, byMsgType },
        rare,
        rarePackets,
        mirror,
        mirrorFailures,
    };
}

/** 장식마다 마지막으로 실제 패킷을 본 판정. 드문 장식은 몇 시간에 한 번 보이므로 보인 실행에서만 바꾼다 */
export interface MirrorVerdict {
    at: string;
    seen: number;
    failed: number;
    /** 기대와 다르게 그린 줄 (판정 통과면 없음) */
    failure?: string;
}

/**
 * 이번 실행의 판정을 지난 판정에 덮는다. 이번에 안 보인 장식은 지난 판정을 그대로 둔다. 그래서 실패한 장식은
 * 다음에 실제 패킷으로 통과할 때까지 실패로 남는다 (사건이 저절로 "회복"으로 닫히지 않게).
 */
export function mergeMirrorVerdicts(prev: Record<string, MirrorVerdict>, run: SocketCheckResult, now: string): Record<string, MirrorVerdict> {
    const next = { ...prev };
    for (const [id, r] of Object.entries(run.mirror)) {
        const failure = run.mirrorFailures.find(f => f.id === id)?.line;
        next[id] = { at: now, seen: r.seen, failed: r.failed, ...(failure ? { failure } : {}) };
    }
    return next;
}

