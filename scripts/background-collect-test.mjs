#!/usr/bin/env node
/**
 * 방송 탭을 뒤로 숨겨 둔 채 오래 두어도 채팅이 빠짐없이 수집되는지 실제 치지직에서 본다. ovm이 하루 세 번 돌린다(ops/watch/background-check.ts).
 *
 *   node scripts/background-collect-test.mjs <확장 폴더> [옵션]
 *     --minutes 10,20,30   숨긴 지 몇 분에 확인할지. 기본 10,20,30 (마지막이 전체 시간)
 *     --out <파일>          결과를 JSON으로도 남긴다
 *     --no-sandbox         ovm처럼 Chrome 샌드박스를 못 쓰는 곳에서
 *     --headed             창을 띄운다
 *     --visible            화면 경로 탭을 숨기지 않는다. 숨긴 탓에 빠졌는지 견줄 때
 *
 * 탭 둘을 함께 본다: 소켓 경로 하나, 화면(HTML) 경로 하나. 서로 다른 방송이다.
 * 정답은 치지직 채팅 소켓이 그 탭에 보낸 채팅이다. 그 채팅이 수집 창과 보관함 DB에 있는지 센다.
 *
 * Playwright로 띄우지 않는 이유: 백그라운드 제한을 끄는 옵션을 넣고 탭이 늘 앞에 있는 것처럼 꾸며, 숨긴 탭이 되지 않는다.
 * 확장이 visibilityState를 위조하므로, 정말 숨겨졌는지는 requestAnimationFrame이 멈췄는지로 본다.
 * 보지 못하는 것: Chrome 메모리 절약으로 탭이 내려가는 경우, 절전, 트위치.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const extArg = args.find((a, i) => !a.startsWith('--') && !['--minutes', '--out'].includes(args[i - 1]));
if (!extArg) { console.error('usage: node scripts/background-collect-test.mjs <확장 폴더> [--minutes 10,20,30] [--out 파일] [--no-sandbox] [--headed]'); process.exit(2); }
const EXT = resolve(extArg);
const VISIBLE = args.includes('--visible');
const MARKS = opt('minutes', '10,20,30').split(',').map(Number);
/** 수집 창에 들어오기까지 기다려 주는 시간. 보관함은 2초마다 묶어 쓰고, 숨긴 탭의 타이머는 1분까지 늦어질 수 있다 */
const SETTLE_MS = 75_000;
const SAMPLE_MS = 15_000;
/** 이보다 많이 빠지면 실패 */
const MAX_LOSS = 0.001;
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);

/** 최소한의 CDP. 붙기만 해서는 탭의 숨김 상태가 바뀌지 않는다 */
class Cdp {
    #id = 0; #calls = new Map(); #on = [];
    static async open(url) {
        const c = new Cdp();
        c.ws = new WebSocket(url);
        await new Promise((ok, no) => { c.ws.onopen = ok; c.ws.onerror = () => no(new Error('CDP 연결 실패')); });
        c.ws.onmessage = e => {
            const m = JSON.parse(e.data);
            if (!m.id) return c.#on.forEach(f => f(m));
            const p = c.#calls.get(m.id);
            c.#calls.delete(m.id);
            m.error ? p?.no(new Error(m.error.message)) : p?.ok(m.result);
        };
        c.ws.onclose = () => { for (const p of c.#calls.values()) p.no(new Error('브라우저가 닫힘')); };
        return c;
    }
    on(f) { this.#on.push(f); }
    send(method, params = {}, sessionId) {
        const id = ++this.#id;
        this.ws.send(JSON.stringify({ id, method, params, sessionId }));
        return new Promise((ok, no) => this.#calls.set(id, { ok, no }));
    }
}

const { version } = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8'));
const profile = mkdtempSync(join(tmpdir(), 'tbc-bg-'));
const child = spawn(chromium.executablePath(), [
    ...(args.includes('--headed') ? [] : ['--headless=new']), ...(args.includes('--no-sandbox') ? ['--no-sandbox'] : []),
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', '--lang=ko',
    '--window-size=1280,860', '--disable-features=DisableLoadExtensionCommandLineSwitch', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
    '--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const closed = new Promise(r => child.once('exit', r));
const wsUrl = await new Promise((ok, no) => {
    let err = '';
    child.stderr.on('data', b => { err += b; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) ok(m[1]); });
    child.once('exit', () => no(new Error(`Chromium이 뜨지 않음: ${err.slice(-300)}`)));
});

let cdp, code = 1;
const session = async targetId => (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
const evaluate = async (s, fn, ...a) => {
    const r = await cdp.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true }, s);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
};

async function lives() {
    const res = await fetch('https://api.chzzk.naver.com/service/v1/lives?size=50&sortType=POPULAR', { headers: { 'User-Agent': 'Mozilla/5.0' } });
    return (await res.json()).content.data.filter(l => !l.adult).slice(8).map(l => ({ id: l.channel.channelId, name: l.channel.channelName }));
}

/** 수집 창에 있는 채팅의 작성자_시각 */
const paneKeys = () => [...document.querySelectorAll('#chzzk-container [data-tbc-chat-key]')].map(e => e.getAttribute('data-tbc-chat-key').split('_').slice(0, 2).join('_'));
const frames = () => new Promise(r => { let n = 0; const f = () => { n++; requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => r(n), 1500); });

async function openTab(name, socket, pool) {
    for (const live of pool.splice(0, 5)) {
        const { targetId } = await cdp.send('Target.createTarget', { url: 'https://chzzk.naver.com/robots.txt' });
        const s = await session(targetId);
        const tab = { name, live, targetId, s, sent: new Map(), pane: new Set(), closed: 0, lastFrame: Date.now(), silence: 0 };
        cdp.on(m => {
            if (m.sessionId !== s) return;
            if (m.method === 'Network.webSocketClosed') tab.closed++;
            if (m.method !== 'Network.webSocketFrameReceived') return;
            let p; try { p = JSON.parse(m.params.response.payloadData); } catch { return; }
            tab.silence = Math.max(tab.silence, Date.now() - tab.lastFrame);
            tab.lastFrame = Date.now();
            if ((p.cmd !== 93101 && p.cmd !== 93102) || !Array.isArray(p.bdy)) return;
            for (const c of p.bdy) if (c.msgStatusType === 'NORMAL' && c.uid && c.msgTime) tab.sent.set(`${c.uid}_${c.msgTime}`, { at: Date.now(), type: c.msgTypeCode });
        });
        await cdp.send('Network.enable', {}, s);
        await wait(1500);
        await evaluate(s, v => localStorage.setItem('tbc:socket-render', v), socket ? '1' : '0');
        await cdp.send('Page.navigate', { url: `https://chzzk.naver.com/live/${live.id}` }, s);
        for (let i = 0; i < 15; i++) {
            await wait(2000);
            if ((await evaluate(s, paneKeys).catch(() => [])).length >= 10 && tab.sent.size >= 5) return tab;
        }
        log(`${name}: ${live.name}은 채팅이 적어 다음 방송으로`);
        await cdp.send('Target.closeTarget', { targetId });
    }
    throw new Error('채팅이 충분한 방송을 찾지 못함');
}

async function main() {
    cdp = await Cdp.open(wsUrl);
    // 확장 설정 페이지를 앞에 두고 방송 탭을 뒤로 숨긴다. 보관함 DB도 여기서 읽는다
    let extId;
    for (let i = 0; i < 40 && !extId; i++) {
        await wait(250);
        extId = (await cdp.send('Target.getTargets')).targetInfos.map(t => /^chrome-extension:\/\/([a-p]{32})\/background/.exec(t.url)?.[1]).find(Boolean);
    }
    if (!extId) throw new Error('확장이 실행되지 않음');
    await wait(1500);
    const front = (await cdp.send('Target.createTarget', { url: `chrome-extension://${extId}/manifest.json` })).targetId;
    const fs = await session(front);
    await wait(1000);
    await evaluate(fs, () => chrome.storage.local.set({
        filter: [{ id: 'bg', platform: 'chzzk', filterType: 'include', filterNote: '', filters: [{ id: 'bg1', type: 'exclude', category: 'name', value: '아무도아님' }] }],
        maximumNumberChats: 1000, chatArchive: { enabled: true, days: 30 }, anonymousStats: 'off',
    }));
    /** 보관함에 있는 채팅의 작성자_시각 */
    const archived = channel => evaluate(fs, ch => new Promise((ok, no) => {
        const open = indexedDB.open('tbc-chat-archive');
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
            const q = open.result.transaction('chats').objectStore('chats').getAllKeys();
            q.onsuccess = () => { open.result.close(); ok(q.result.filter(k => k.includes(ch)).map(k => k.split('|').pop().split('_').slice(0, 2).join('_'))); };
        };
    }), channel);

    const pool = await lives();
    const tabs = [await openTab('소켓 경로', true, pool), await openTab('화면 경로', false, pool)];
    await cdp.send('Target.activateTarget', { targetId: VISIBLE ? tabs[1].targetId : front });
    await wait(3000);
    for (const t of tabs) {
        const n = await evaluate(t.s, frames);
        const shown = VISIBLE && t === tabs[1];
        if (shown ? n <= 1 : n > 1) throw new Error(`${t.name} 탭이 ${shown ? '앞에 있지 않음' : '숨겨지지 않음'} (1.5초에 화면 갱신 ${n}번)`);
        t.from = Date.now();
        t.silence = 0;
        log(`${t.name}: ${t.live.name}, ${shown ? '앞에 둠' : '숨김 확인'}`);
    }
    const start = Date.now();
    const sample = () => Promise.all(tabs.map(async t => { for (const k of await evaluate(t.s, paneKeys)) t.pane.add(k); }));

    const results = [];
    for (const min of MARKS) {
        while (Date.now() < start + min * 60_000) { await wait(Math.min(SAMPLE_MS, Math.max(1, start + min * 60_000 - Date.now()))); await sample(); }
        const until = Date.now();
        // 이 시각까지 온 채팅이 다 들어가기를 기다렸다가 센다
        for (const end = until + SETTLE_MS; Date.now() < end;) { await wait(SAMPLE_MS); await sample(); }
        for (const t of tabs) {
            const db = new Set(await archived(t.live.id));
            const sent = [...t.sent].filter(([, c]) => c.at >= t.from && c.at <= until);
            const lost = sent.filter(([k]) => !t.pane.has(k)), lostDb = sent.filter(([k]) => !db.has(k));
            const kinds = list => Object.entries(Object.groupBy(list, ([, c]) => c.type)).map(([k, v]) => `종류 ${k}: ${v.length}`).join(', ');
            const r = { minutes: min, tab: t.name, channel: t.live.name, sent: sent.length, lostPane: lost.length, lostArchive: lostDb.length, lostPaneKinds: kinds(lost), lostArchiveKinds: kinds(lostDb),
                socketClosed: t.closed, longestSilenceSec: Math.round(t.silence / 1000), hidden: await evaluate(t.s, frames) <= 1,
                lostAtSec: lost.slice(0, 20).map(([, c]) => Math.round((c.at - t.from) / 1000)) };
            results.push(r);
            log(`${min}분 ${t.name}: 받은 채팅 ${r.sent}, 수집 창에 없음 ${r.lostPane}${r.lostPaneKinds && ` (${r.lostPaneKinds})`}, 보관함에 없음 ${r.lostArchive}${r.lostArchiveKinds && ` (${r.lostArchiveKinds})`}, 소켓 끊김 ${r.socketClosed}, 가장 긴 침묵 ${r.longestSilenceSec}초, 숨김 ${r.hidden ? '유지' : '풀림'}${r.lostAtSec.length ? `, 빠진 때(초) ${r.lostAtSec.join(' ')}` : ''}`);
        }
    }
    // 다시 앞으로 가져왔을 때 창이 그대로이고 수집이 이어지는지
    for (const t of tabs) {
        await cdp.send('Target.activateTarget', { targetId: t.targetId });
        await wait(1000);
        const before = new Set(await evaluate(t.s, paneKeys));
        await wait(15_000);
        t.resumed = before.size > 0 && (await evaluate(t.s, paneKeys)).some(k => !before.has(k));
        log(`${t.name}: 앞으로 가져온 뒤 창의 채팅 ${before.size}, 수집 ${t.resumed ? '이어짐' : '멈춤'}`);
    }
    // 채팅이 거의 없었으면 통과로 적지 않는다
    const thin = results.filter(r => r.sent < r.minutes * 10 || (!r.hidden && !VISIBLE));
    const bad = results.filter(r => Math.max(r.lostPane, r.lostArchive) > r.sent * MAX_LOSS);
    const verdict = thin.length ? '확인 못 함 (채팅이 적거나 숨김이 풀림)' : bad.length || tabs.some(t => !t.resumed) ? '실패' : '통과';
    log(`v${version} ${verdict}`);
    if (opt('out')) writeFileSync(opt('out'), JSON.stringify({ at: start, version, verdict, results, resumed: Object.fromEntries(tabs.map(t => [t.name, t.resumed])) }, null, 1));
    code = verdict === '통과' ? 0 : thin.length ? 3 : 1;
}

process.once('SIGINT', () => child.kill());
try { await main(); } catch (e) { console.error(e); } finally {
    child.kill();
    await Promise.race([closed, wait(5000)]);
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exit(code);
