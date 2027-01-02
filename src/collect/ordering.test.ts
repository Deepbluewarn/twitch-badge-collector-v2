// @vitest-environment happy-dom
// @vitest-environment-options { "url": "https://chzzk.naver.com/" }
/**
 * 일이 일어나는 순서와 간격을 무작위로 섞어 수집을 돌려 본다. 순서를 하나씩 정해 쓴 시험은 떠올리지 못한 순서를 놓친다
 * (2026-12-30과 2027-01-01에 고친 것 대부분이 그랬다).
 *
 * 치지직 페이지만 흉내 내고 소켓 탭, REST 탭, 줄 읽기(inject), 수집 한 벌은 실제 코드를 그대로 잇는다. 번호(seed) 하나가
 * 순서 하나다. 실패하면 번호가 나온다. 다시 보기: `ORDER_SEED=번호 npx vitest run src/collect/ordering.test.ts`
 * 많이 돌리기: `ORDER_RUNS=5000`.
 *
 * 보지 않는 것: 브라우저가 탭을 늦추거나 얼리는 것, 확장 업데이트, 수집 창 그리기, 트위치.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';

import { TBC_SOCKET_REPLAY_ACTION, TBC_SOCKET_REPLAY_REQUEST } from '@/interfaces/chat-attributes';

const teardowns = vi.hoisted(() => [] as (() => void)[]);
vi.mock('@/content-scripts/base/lifecycle', () => ({ onTeardown: (fn: () => void) => { teardowns.push(fn); } }));
// 비교 로그(개발 빌드에서만 켜진다)
vi.mock('@/content-scripts/chzzk/socket-shadow', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/content-scripts/chzzk/socket-shadow')>()),
    isSocketShadowEnabled: () => false,
}));
vi.mock('@/telemetry/usage-mark', () => ({ markUsage: () => {} }));

vi.stubGlobal('browser', fakeBrowser);

const RUNS = Number(process.env.ORDER_RUNS ?? 100);
const ONLY = process.env.ORDER_SEED;

function random(seed: number) {
    let a = seed * 0x9E3779B1 | 0;
    const next = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    return { int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)), chance: (p: number) => next() < p, pick: <T>(xs: T[]) => xs[Math.floor(next() * xs.length)] };
}

/** 치지직이 여는 소켓. 확장의 탭이 이 생성자를 감싼다 */
class HostSocket extends EventTarget {
    constructor(public url: string) { super(); }
    receive(data: object) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) })); }
}
const responses = new Map<string, object>();

/**
 * 화면 경로는 이만큼 화면에 있던 줄을 놓치지 않아야 한다. 채팅창이 바뀐 것을 1초마다 보고(observer.ts) 0.1초마다 찾으므로,
 * 그 전에 사라진 줄은 읽지 못할 수 있다(알려진 한계. 소켓 경로에는 없다)
 */
const ON_SCREEN_MS = 1200;
type Path = 'socket' | 'unreadable' | 'screen';
interface Chat { uid: string; time: number; room: string }
const idOf = (c: Chat) => `${c.uid}_${c.time}`;

describe('순서를 섞어도 수집이 맞다', () => {
    let tap: typeof import('@/content-scripts/chzzk/ws-tap');
    let createSession: typeof import('./session').createSession;
    let ChzzkAdapter: typeof import('@/platform/chzzk').ChzzkAdapter;

    beforeAll(async () => {
        vi.useFakeTimers();
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'debug').mockImplementation(() => {});
        // 실제처럼 메시지는 보낸 뒤에 도착하고, 내용은 복사된다
        window.postMessage = ((data: unknown) => {
            const copy = structuredClone(data);
            setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data: copy, source: window })), 0);
        }) as typeof window.postMessage;
        window.fetch = (async (url: string) => new Response(JSON.stringify(responses.get(url) ?? {}))) as typeof fetch;
        const ws = await import('@/content-scripts/chzzk/ws-tap'), rest = await import('@/content-scripts/chzzk/rest-tap');
        tap = ws;
        rest.installChzzkRestTap();
        rest.installChzzkPageStateReplay();
        await import('@/content-scripts/chzzk/inject');
        ({ createSession } = await import('./session'));
        ({ ChzzkAdapter } = await import('@/platform/chzzk'));
        await vi.advanceTimersByTimeAsync(0);
    });
    afterAll(() => { vi.useRealTimers(); });

    async function run(seed: number, path: Path) {
        /** 소켓 채팅으로 수집한다. 아니면 화면의 줄로 수집한다 */
        const socket = path === 'socket';
        const r = random(seed), trace: string[] = [];
        // 새로 연 페이지처럼 소켓 탭과 그 기억을 새로 만든다 (ws-tap.ts의 defaultPost, installChzzkSocketReplay와 같은 일)
        const log = tap.createReplayLog();
        window.WebSocket = class extends HostSocket {} as unknown as typeof WebSocket;
        tap.installChzzkSocketTap(window, msg => { window.postMessage(msg, '*'); log.remember(msg); });
        const replay = (e: MessageEvent) => { if (e.data?.action === TBC_SOCKET_REPLAY_REQUEST) for (const m of log.messages()) window.postMessage({ ...m, action: TBC_SOCKET_REPLAY_ACTION }, '*'); };
        window.addEventListener('message', replay);
        // 줄 읽기는 이 페이지에서 본 채널을 기억하므로 채널은 순서마다 다르게
        const channel = (c: string) => c + (seed * 3 + ['socket', 'unreadable', 'screen'].indexOf(path)).toString(16).padStart(31, '0');
        const A = channel('a'), B = channel('b');
        const t0 = Date.now(), note = (s: string) => trace.push(`${Date.now() - t0}ms ${s}`);
        const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
        const later = (ms: number, f: () => void) => { setTimeout(f, ms); };

        document.body.innerHTML = '';
        fakeBrowser.reset();
        localStorage.clear();
        localStorage.setItem('tbc:socket-render', path === 'screen' ? '0' : '1');
        const persist = r.chance(0.5);
        await fakeBrowser.storage.local.set({
            filter: [{ id: 'f', platform: 'chzzk', filterType: 'include', filterNote: '', filters: [{ id: '1', category: 'name', type: 'exclude', value: '아무도아님' }] }],
            chatPersistence: persist ? 'on' : 'off', maximumNumberChats: 10_000,
        });
        // 저장소를 읽는 데 걸리는 시간
        const get = fakeBrowser.storage.local.get.bind(fakeBrowser.storage.local);
        const slow = vi.spyOn(fakeBrowser.storage.local, 'get').mockImplementation((async (k: any) => {
            await new Promise(f => setTimeout(f, r.int(0, 300)));
            return get(k);
        }) as any);

        // ---- 치지직 페이지 ----
        let n = 0, visit = 0, here: string | null = null;
        const history_: Record<string, Chat[]> = { [A]: [], [B]: [] };
        /** 이 방문에서 수집 목록에 있어야 하는 채팅. 소켓 경로는 소켓으로 온 때, 화면 경로는 그려진 때 정해진다 */
        let due = new Set<string>();
        const kept: Record<string, Set<string>> = { [A]: new Set(), [B]: new Set() };
        const newChat = (room: string): Chat => { const c = { uid: A.slice(1, 29) + (++n).toString(16).padStart(4, '0'), time: Date.now() + r.int(-1500, 1500), room }; history_[room].push(c); return c; };
        // 치지직이 형식을 바꿔 소켓 채팅을 읽지 못하면 빈 것으로 읽힌다
        const body = (c: Chat) => path === 'unreadable' ? {} : ({ uid: c.uid, msgTime: c.time, msg: `m${c.uid.slice(-4)}`, msgTypeCode: 1, msgStatusType: 'NORMAL', profile: JSON.stringify({ userIdHash: c.uid, nickname: `n${c.uid.slice(-4)}` }), extras: JSON.stringify({ emojis: {}, streamingChannelId: c.room }) });
        const draw = (list: Element, c: Chat) => {
            if (!list.isConnected) return;
            const row = document.createElement('div');
            row.className = '_item_1';
            row.innerHTML = `<div class="_chatting_message_1"><button aria-haspopup="true" class="_nickname_1"><span class="_container_1"><span class="_text_1">n${c.uid.slice(-4)}</span></span></button><span class="_text_2">m${c.uid.slice(-4)}</span></div>`;
            (row as any).__reactProps$t = { children: { props: { isReplayChat: false, chatMessage: { key: `${idOf(c)}_r`, time: c.time, type: 1, originalContent: 'm', extras: { emojis: {}, streamingChannelId: c.room }, profile: {}, displayBadgeList: [] } } } };
            list.querySelector('[class*="_list_bottom_"]')!.after(row);
            const v = visit;
            if (!socket && here === c.room) later(ON_SCREEN_MS, () => { if (row.isConnected && v === visit) due.add(idOf(c)); });
        };
        const mount = () => {
            document.body.innerHTML = '<aside id="aside-chatting"><div class="_wrapper_1"><div class="_list_bottom_1"></div></div></aside>';
            return document.querySelector('._wrapper_1')!;
        };
        /** 소켓으로 온 실시간 채팅. 온 순서. 수집을 시작하기 전에 온 것도 넘겨받는다 */
        const arrived: { id: string; visit: number }[] = [];
        let lastRoom: string | null = null, movedAt = 0, startedAt = 0, before = new Set<string>(), session: import('./session').Session | null = null;
        const bare = (key: string) => key.split('_').slice(0, 2).join('_');
        let live: { ws: HostSocket; list: Element; room: string } | null = null;

        const moveTo = (room: string | null) => {
            note(`이동 ${room?.[0] ?? '홈'}`);
            const old = live, my = ++visit;
            live = null;
            // 수집을 막 시작해 설정을 읽는 중에 떠나면 아직 아무것도 넣지 못했다
            if (here && startedAt && Date.now() - startedAt > 1000) kept[here] = new Set([...kept[here], ...due]);
            // 홈을 거쳐 같은 방송으로 오면 목록이 남는다. 다른 방송이면 채팅 유지를 켰을 때만
            if (room && room !== lastRoom) due = new Set(persist ? kept[room] : []);
            if (room) lastRoom = room;
            here = room;
            movedAt = Date.now();
            before = new Set(session?.list.chats().map(c => bare(c.key)));
            history.pushState({}, '', room ? `/live/${room}` : '/');
            later(r.int(0, 50), () => window.postMessage({ type: 'TBC_ON_HISTORY_STATE_UPDATED' }, '*'));
            // 앞 방송의 소켓은 바로 닫히지 않고, 줄도 잠시 남는다
            const until = Date.now() + r.int(0, 400);
            if (old) for (let i = r.int(0, 3); i > 0; i--) later(r.int(0, 400), () => { if (Date.now() <= until) say(old); });
            if (!room) { later(r.int(0, 300), () => { if (my === visit) document.body.innerHTML = '<main></main>'; }); return; }
            const cid = `ROOM_${room}`, url = `https://api.chzzk.naver.com/polling/v3.1/channels/${room}/live-status?x=1`;
            responses.set(url, { code: 200, content: { status: 'OPEN', chatChannelId: cid } });
            later(r.int(0, 200), async () => {
                await window.fetch(url);
                if (my !== visit && r.chance(0.5)) return; // 이미 떠났어도 소켓을 열기도 한다
                later(r.int(0, 100), () => {
                    const ws = new window.WebSocket('wss://kr-ss1.chat.naver.com/chat') as unknown as HostSocket;
                    later(r.int(10, 400), () => {
                        ws.receive({ cmd: 10100, cid, bdy: {} });
                        note(`연결 ${room[0]}${my === visit ? '' : ' (떠난 뒤)'}`);
                        const list = my === visit ? mount() : document.createElement('div');
                        const conn = { ws, list, room };
                        if (my === visit) live = conn;
                        later(r.int(0, 100), () => {
                            const recent = history_[room].slice(-5);
                            note(`최근 채팅 ${recent.length} ${room[0]}`);
                            ws.receive({ cmd: 15101, bdy: { messageList: recent.map(body) } });
                            if (my === visit && socket) recent.forEach(c => due.add(idOf(c)));
                            later(r.int(0, 600), () => recent.forEach(c => draw(list, c)));
                        });
                    });
                });
            });
        };
        const say = (to: NonNullable<typeof live>) => {
            const c = newChat(to.room);
            to.ws.receive({ cmd: 93101, bdy: [body(c)] });
            note(`채팅 ${c.uid.slice(-4)} ${to.room[0]}`);
            if (socket && here === to.room) { due.add(idOf(c)); arrived.push({ id: idOf(c), visit }); }
            // 줄은 늦게 그려지고, 가끔 아예 그려지지 않는다
            if (!r.chance(0.1)) later(r.int(0, 2500), () => draw(to.list, c));
        };

        // ---- 진행 ----
        for (const room of [A, B]) for (let i = 0; i < 3; i++) { newChat(room); await wait(1); }
        moveTo(A);
        await wait(r.int(0, 1500)); // 콘텐츠 스크립트가 뜨는 때
        // 확장 업데이트나 다시 켜기처럼, 한참 보던 페이지에서 수집이 시작되기도 한다
        if (r.chance(0.4)) for (const room of r.pick([[null], [B], [B, null], [null, B], [B, A], [B, A, null]])) {
            if (live) say(live);
            await wait(r.int(0, 1500));
            moveTo(room);
            await wait(r.int(0, 1500));
        }
        // 수집이 시작되기 전에 온 실시간 채팅
        for (let i = r.pick([0, 0, 2, 6]); i > 0 && live; i--) { say(live); await wait(r.int(0, 200)); }
        note('수집 시작');
        session = createSession(new ChzzkAdapter(), 'video');
        session.start();
        startedAt = Date.now();
        // 수집이 시작되기 전에 떠난 방송의 채팅은 있을 수 없다
        if (!here) due.clear();
        const problems: string[] = [];
        const check = () => {
            const ids = session!.list.chats().map(c => bare(c.key));
            // 옮긴 것을 아는 데 1초까지 걸린다. 그동안은 옮기기 전 목록이 그대로다
            const settled = Date.now() - movedAt > 1000;
            const room = new Map(Object.values(history_).flat().map(c => [idOf(c), c.room]));
            if (here) for (const id of ids) if (room.get(id) !== here && (settled || !before.has(id))) problems.push(`섞임 ${id.slice(28, 32)}`);
            if (new Set(ids).size !== ids.length) problems.push('두 번');
            const live = arrived.filter(a => a.visit === visit && ids.includes(a.id)).map(a => a.id).reverse();
            if (ids.filter(id => live.includes(id)).join() !== live.join()) problems.push('순서');
            return ids;
        };
        for (let i = r.int(8, 25); i > 0 && !problems.length; i--) {
            if (r.chance(0.15)) moveTo(here ? r.pick([here === A ? B : A, here === A ? B : A, null]) : r.pick([A, B]));
            else if (live && r.chance(0.8)) for (let k = r.pick([1, 1, 1, 3, 9]); k > 0; k--) say(live);
            await wait(r.pick([0, 1, 20, 100, 300, 900, 2500]));
            check();
        }
        if (!here) moveTo(r.pick([A, B]));
        await wait(20_000);
        const have = new Set(check());
        // 확장이 뜨기 전에 떠난 줄처럼 받을 수 없던 것은 due에 넣지 않았다
        for (const id of due) if (!have.has(id)) problems.push(`빠짐 ${id.slice(28, 32)}`);
        teardowns.splice(0).forEach(f => f());
        slow.mockRestore();
        window.removeEventListener('message', replay);
        await wait(3000);
        return { problems: [...new Set(problems)], trace };
    }

    for (const [name, path] of [['소켓 경로', 'socket'], ['소켓이 연결됐지만 채팅을 읽지 못할 때', 'unreadable'], ['화면 경로', 'screen']] as const) {
        it(`${name}: 다른 방송의 채팅이 없고, 빠지지 않고, 두 번 들어가지 않고, 온 순서대로다`, async () => {
            const failed: string[] = [];
            let count = 0;
            for (const seed of ONLY ? [Number(ONLY)] : Array.from({ length: RUNS }, (_, i) => i + 1)) {
                const { problems, trace } = await run(seed, path);
                if (!problems.length) continue;
                count++;
                if (failed.length < 3) failed.push(`번호 ${seed}: ${problems.slice(0, 6).join(', ')}${ONLY || failed.length === 0 ? `\n  ${trace.join('\n  ')}` : ''}`);
            }
            expect(failed, `${count}개 순서에서 어긋남`).toEqual([]);
        }, 120_000);
    }
});
