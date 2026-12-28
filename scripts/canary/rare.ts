/**
 * 못 보던 채팅을 치지직 화면에 넣어 볼 수 있게, 사람을 가리키는 값을 지운 데이터로 바꾼다.
 * socket.ts가 rare-packets.json에 남기고 ops/watch/card-check.ts가 쓴다. 이슈에도 실리므로 모르는 글자 값은 모두 바꾼다.
 */
type Json = Record<string, unknown>;

/** 렌더러가 이미 그리거나 그릴 것이 없다고 정한 종류 (socket-check.ts rareKind). 새 카드를 구현하면 여기 한 줄을 더한다. 그러면 이슈가 닫힌다 */
export const HANDLED_RARE = new Set([
    'donation:PARTY', 'donation:MISSION_PARTICIPATION', 'gift:sender',
    // 치지직이 채팅창에 그리지 않는다. 수집 창은 따로 표시한다
    'donation:VIDEO',
]);
/** mirror:는 이미 따라 그리는 장식이다 */
export const needsCard = (kind: string) => !kind.startsWith('mirror:') && !HANDLED_RARE.has(kind);

/** cmd: 이 채팅이 실려 온 소켓 신호. item: bdy에 넣을 값 */
export interface RarePacket { cmd: number; item: Json }

const PERSON = /nick|name|id$|hash|token|tid$|text|msg|message|content|title|url$|profile|user/i;
const ENUM = /(^type|Type|Code|[sS]tatus|[mM]ode|Method)$/;
const UPPER = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;
const DATE = /^\d{4}-\d\d-\d\d([T ][\d:.]+(Z|[+-]\d\d:?\d\d)?)?$/;
const IMAGE = 'https://ssl.pstatic.net/static/nng/glive/icon/streamer.png';

function text(key: string, v: string): string {
    if (!v) return v;
    if (/^[[{]/.test(v)) {
        try { return JSON.stringify(scrub(key, JSON.parse(v))); } catch { /* JSON이 아니다 */ }
    }
    if (/^https?:/.test(v)) return /^https:\/\/ssl\.pstatic\.net\/static\//.test(v) ? v : IMAGE;
    if (ENUM.test(key) && (UPPER.test(v) || /^[a-z]+(_[a-z]+)*$/.test(v))) return v;
    if (/^#[0-9a-f]{3,8}$/i.test(v) || DATE.test(v)) return v;
    if (/nick/i.test(key)) return '홍길동';
    if (/(id|hash|token|tid)$/i.test(key)) return v.replace(/\d/g, '1').replace(/[^\W\d_]/g, 'a').replace(/[^\x20-\x7e]/g, 'a');
    // 이름표처럼 보이는 값만 남긴다. 사람이 적은 글이 들어가는 자리는 대문자여도 바꾼다
    if (UPPER.test(v) && v.includes('_') && !PERSON.test(key)) return v;
    if (/^(true|false|\d{1,7})$/.test(v) && !PERSON.test(key)) return v;
    return `시험 ${/name$/i.test(key) ? '이름' : '글'}`;
}

function scrub(key: string, v: unknown): unknown {
    if (typeof v === 'string') return text(key, v);
    // 번호로 된 id. 금액, 개월, 단계는 카드 모양을 정하므로 남긴다
    if (typeof v === 'number') return /(id|seq)$/i.test(key) ? 1 : v;
    if (Array.isArray(v)) return v.slice(0, 5).map((x) => scrub(key, x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [/^[A-Za-z_]\w{0,39}$/.test(k) ? k : '시험', scrub(k, x)]));
    return v;
}

export function rarePacket(cmd: number, raw: Json): RarePacket {
    // 접속할 때 받는 지난 채팅(15101)은 필드 이름이 다르다. 실시간 채팅의 이름으로 맞춘다
    const { messageTypeCode, messageStatusType, content, userId, messageTime, createTime, updateTime, channelId, cid, svcid, ...rest } = raw;
    void [messageTime, createTime, updateTime, channelId, cid, svcid];
    const live = messageTypeCode === undefined ? raw : { ...rest, msgTypeCode: messageTypeCode, msgStatusType: messageStatusType, msg: content, uid: userId };
    const item = scrub('', live) as Json;
    delete item.cid;
    item.uid = live.uid === 'anonymous' ? 'anonymous' : 'e'.repeat(32);
    return { cmd: cmd === 93101 || cmd === 93102 ? cmd : [10, 11, 12].includes(Number(live.msgTypeCode)) ? 93102 : 93101, item };
}

/** 한 번에 그려 볼 변형 수 */
const MAX_VARIANTS = 20;

/** 카드 모양이 갈릴 만한 값을 하나씩 바꾼 데이터. 모양이 정말 달라졌는지는 치지직이 그린 것으로 가린다 (card-check.ts) */
export function variantsOf(item: Json): { label: string; item: Json }[] {
    const extras = parse(item.extras), profile = parse(item.profile);
    const out: { label: string; item: Json }[] = [];
    const add = (label: string, over: Json) => out.push({ label, item: { ...item, ...over } });
    const withExtra = (k: string, v: unknown) => add(`${k} = ${JSON.stringify(v)}`, { extras: JSON.stringify({ ...extras, [k]: v }) });
    if (typeof item.msg === 'string') add(item.msg.trim() ? '메시지 없음' : '메시지 있음', { msg: item.msg.trim() ? '' : '시험 글' });
    if (profile) add('익명', { uid: 'anonymous', profile: null, extras: JSON.stringify({ ...extras, isAnonymous: true, ...(extras && 'nickname' in extras ? { nickname: null } : {}) }) });
    for (const [k, v] of Object.entries(extras ?? {})) {
        if (k === 'isAnonymous') continue;
        if (typeof v === 'boolean') { withExtra(k, !v); continue; }
        if (typeof v !== 'number' || /(id|seq)$/i.test(k)) continue;
        // 후원 금액은 다섯 단계, 구독과 선물은 등급마다 색이 다르다
        const tries = /amount/i.test(k) ? [1000, 10_000, 100_000, 500_000, 1_000_000] : /tier|level|grade|rank|step/i.test(k) ? [1, 2, 3] : [0, 10];
        for (const n of tries) if (n !== v) withExtra(k, n);
    }
    return out.slice(0, MAX_VARIANTS);
}

function parse(v: unknown): Json | null {
    if (typeof v !== 'string') return (v as Json) ?? null;
    try { return JSON.parse(v) as Json; } catch { return null; }
}

/** 글자를 뺀 카드의 뼈대. 금액 숫자만 다른 카드는 같은 모양이다 */
export const skeleton = (html: string) => html.replace(/>[^<]*</g, '><').replace(/ (alt|title|aria-label)="[^"]*"/g, '');
