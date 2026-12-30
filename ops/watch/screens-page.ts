/**
 * 현황판 /screens: 모아 둔 방송 화면을 한 줄에 하나씩 크게 보고 확장을 쓰는지 표시한다.
 *  GET  /screens             채팅창이 보이는 화면 (?view=rest 나머지, ?view=users 쓰는 채널)
 *  GET  /screens/<id>.webp   그림
 *  POST /screens/label       { answers: { <id>: "yes" | "no" | null } }. null은 되돌리기
 */
import { createReadStream, existsSync } from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import { join } from 'path';
import { pending, users, type Answer, type Frame } from './screens-judge.ts';
import { readFrames, readLabels, SCREENS_DIR, writeLabels } from './screens-store.ts';

const PER_PAGE = 10;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const kst = (at: number) => new Date(at).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);
const channel = (id: string, name: string) => `<a href="https://chzzk.naver.com/${esc(id)}" target="_blank" rel="noreferrer">${esc(name)}</a>`;
const image = (id: string, alt: string) => `<a class="shot" href="/screens/${esc(id)}.webp" target="_blank"><img src="/screens/${esc(id)}.webp" alt="${esc(alt)}" width="1600" height="900" loading="lazy"></a>`;

const CSS = `
:root{color-scheme:light dark;--page:#f5f5f4;--card:#fff;--ink:#171717;--muted:#737373;--line:rgba(23,23,23,.12);--accent:#f2c200}
@media(prefers-color-scheme:dark){:root{--page:#141415;--card:#19191b;--ink:#ededed;--muted:#85858b;--line:rgba(237,237,237,.14)}}
*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--ink);font:15px/1.6 "Pretendard Variable",Pretendard,system-ui,sans-serif}
main{max-width:1440px;margin:0 auto;padding:24px 32px 64px}
a{color:inherit}h1{font-size:24px;font-weight:500;margin:0 0 16px}
nav{display:flex;flex-wrap:wrap;gap:24px;margin-bottom:32px;border-bottom:1px solid var(--line)}
nav a{padding:8px 0;text-decoration:none;color:var(--muted)}nav a[aria-current]{color:var(--ink);box-shadow:inset 0 -2px var(--accent)}
article{margin-bottom:56px}.shot{display:block}
img{display:block;width:100%;height:auto;border-radius:12px;background:var(--card)}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:12px}
.name{font-size:18px;font-weight:600}.meta{color:var(--muted);font-size:13px}.grow{flex:1;min-width:0}
button{font:inherit;height:40px;padding:0 20px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);cursor:pointer}
button[aria-pressed=true],button.main{background:var(--accent);border-color:transparent;color:#171717}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.end{display:flex;align-items:center;gap:16px}
@media(max-width:760px){main{padding:16px}}`;

const SCRIPT = `
const save=async a=>{const r=await fetch('/screens/label',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({answers:a})});if(!r.ok)throw new Error(r.status)};
const fail=()=>{document.getElementById('error').textContent='저장하지 못했습니다. 다시 눌러 주십시오.'};
document.querySelectorAll('[data-yes]').forEach(b=>b.addEventListener('click',async()=>{const on=b.getAttribute('aria-pressed')!=='true';b.disabled=true;
 try{await save({[b.dataset.yes]:on?'yes':null});if('gone' in b.dataset)location.reload();else b.setAttribute('aria-pressed',on)}catch{fail()}b.disabled=false}));
document.getElementById('rest')?.addEventListener('click',async e=>{const a={};document.querySelectorAll('[data-yes][aria-pressed=false]').forEach(b=>a[b.dataset.yes]='no');e.target.disabled=true;
 try{await save(a);location.reload()}catch{fail();e.target.disabled=false}});
history.scrollRestoration='manual';`;

export function screensPage(view: string): string {
    const frames = readFrames(), labels = readLabels();
    const main = pending(frames, labels, true), rest = pending(frames, labels, false), using = users(labels);
    const tab = (v: string, name: string, n: number) => `<a href="/screens${v && `?view=${v}`}"${v === view ? ' aria-current="page"' : ''}>${name} ${n}</a>`;
    const shot = (f: Frame) => `<article>${image(f.id, `${f.channelName} 방송 화면`)}<div class="row"><div class="grow"><div class="name">${channel(f.channelId, f.channelName)}</div>
<div class="meta">${kst(f.at)}, 시청자 ${f.viewers.toLocaleString('ko-KR')}명, 채팅창 ${f.jev === undefined ? '판정 전' : `확률 ${f.jev.toFixed(2)}`}, ${esc(f.title)}</div></div><button data-yes="${esc(f.id)}" aria-pressed="false">확장 사용</button></div></article>`;
    const list = view === 'rest' ? rest : main;
    const body = view === 'users'
        ? using.map((u) => `<article>${image(u.id, `${u.channelName} 방송 화면`)}<div class="row"><div class="grow"><div class="name">${channel(u.channelId, u.channelName)}</div><div class="meta">처음 본 때 ${kst(u.first)}</div></div>
<button data-yes="${esc(u.id)}" data-gone aria-pressed="true">확장 사용</button></div></article>`).join('') || '<p class="meta">아직 없음</p>'
        : list.length
            ? `${list.slice(0, PER_PAGE).map(shot).join('')}<div class="end"><button class="main" id="rest">나머지는 사용 안 함, 다음</button><span class="meta">남은 화면 ${Math.max(0, list.length - PER_PAGE)}장</span></div>`
            : '<p class="meta">확인할 화면 없음</p>';
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>방송 화면 확인</title><style>${CSS}</style></head><body><main>
<p class="meta"><a href="/">현황판</a></p><h1>방송 화면 확인</h1>
<nav>${tab('', '채팅창이 보이는 화면', main.length)}${tab('rest', '나머지 화면', rest.length)}${tab('users', '확장을 쓰는 방송', using.length)}</nav>
${body}<p id="error" role="alert"></p></main><script>${SCRIPT}</script></body></html>`;
}

/** 답을 적는다. 모르는 화면이나 값은 버린다 */
export function applyAnswers(answers: Record<string, unknown>, now = Date.now()): void {
    const labels = readLabels();
    const frames = new Map(readFrames().map((f) => [f.id, f]));
    for (const [id, answer] of Object.entries(answers)) {
        const f = frames.get(id);
        if (answer === null) delete labels[id];
        else if (f && (answer === 'yes' || answer === 'no')) labels[id] = { answer: answer as Answer, at: now, frameAt: f.at, channelId: f.channelId, channelName: f.channelName };
    }
    writeLabels(labels);
}

async function readBody(req: IncomingMessage): Promise<string> {
    let body = '';
    for await (const chunk of req) {
        body += chunk;
        if (body.length > 100_000) throw new Error('too large');
    }
    return body;
}

/** /screens로 시작하는 요청을 맡는다. 맡았으면 true */
export async function handleScreens(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/screens' && !url.pathname.startsWith('/screens/')) return false;
    const img = /^\/screens\/(\d+_[0-9a-f]+)\.webp$/.exec(url.pathname);
    if (req.method === 'GET' && url.pathname === '/screens') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(screensPage(url.searchParams.get('view') ?? ''));
    } else if (req.method === 'GET' && img && existsSync(join(SCREENS_DIR, `${img[1]}.webp`))) {
        res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=604800, immutable' });
        createReadStream(join(SCREENS_DIR, `${img[1]}.webp`)).on('error', () => res.destroy()).pipe(res);
    } else if (req.method === 'POST' && url.pathname === '/screens/label') {
        // 다른 사이트가 브라우저를 시켜 보낸 것은 받지 않는다
        if (req.headers.origin !== `http://${req.headers.host}` || !req.headers['content-type']?.startsWith('application/json')) { res.writeHead(403).end(); return true; }
        try {
            const { answers } = JSON.parse(await readBody(req)) as { answers?: Record<string, unknown> };
            if (!answers || typeof answers !== 'object') throw new Error('answers');
            applyAnswers(answers);
            res.writeHead(204).end();
        } catch {
            res.writeHead(400).end();
        }
    } else res.writeHead(404).end();
    return true;
}
