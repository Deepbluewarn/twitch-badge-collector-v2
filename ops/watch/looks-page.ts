/** 현황판의 원본 비교 화면(/looks). 종류마다 치지직 원본과 우리가 그린 것을 나란히 보인다. 자료는 look-check.ts */
import { existsSync, readFileSync } from 'fs';
import type { ServerResponse } from 'http';
import { homedir } from 'os';
import { join } from 'path';
import type { LookState } from './look-judge.ts';
import { readJson } from './state.ts';

export const LOOKS_DIR = join(homedir(), '.local/state/badge-collector/looks');
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const day = (at: number) => new Date(at).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);

export function looksHtml(state: LookState | undefined): string {
    const kinds = Object.entries(state?.kinds ?? {}).sort(([, a], [, b]) => Object.keys(b.diffs).length - Object.keys(a.diffs).length || a.name.localeCompare(b.name, 'ko'));
    const img = (f?: string) => (f ? `<img src="/looks/${esc(f)}?${state!.at}" alt="">` : '없음');
    const rows = kinds.map(([, k]) => `<tr><td><b>${esc(k.name)}</b><br><small>${day(k.at)}, ${k.pairs}건</small></td><td>${img(k.shots?.host)}</td><td>${img(k.shots?.ours)}</td><td>${Object.entries(k.diffs).map(([d, v]) => `<b>${esc(d)}</b> ${v.n}건<br><small>${esc(v.sample)}</small>`).join('<br>') || '같음'}</td></tr>`);
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>원본 비교</title><style>
body{font:14px/1.5 system-ui,sans-serif;max-width:1200px;margin:24px auto;padding:0 16px;background:#fff;color:#111}
table{border-collapse:collapse;width:100%}td,th{border-top:1px solid #ddd;padding:12px 8px;text-align:left;vertical-align:top}small{color:#666;word-break:break-all}img{max-width:353px;display:block}
@media(prefers-color-scheme:dark){body{background:#111;color:#eee}td,th{border-color:#333}small{color:#999}}
</style></head><body><p><a href="/">현황판</a></p><h1>원본 비교</h1><table><tr><th>종류</th><th>치지직 원본</th><th>수집 창</th><th>다른 점</th></tr>${rows.join('') || '<tr><td colspan="4">아직 비교한 채팅이 없음</td></tr>'}</table></body></html>`;
}

/** 이 주소를 맡았으면 true */
export function handleLooks(url: string | undefined, res: ServerResponse): boolean {
    const path = url?.split('?')[0];
    if (path === '/looks') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(looksHtml(readJson<LookState>('look')));
        return true;
    }
    // 파일 이름만 받는다. 폴더 밖을 가리킬 수 없다
    const file = /^\/looks\/([\w-]+\.png)$/.exec(path ?? '')?.[1];
    if (!file) return false;
    const full = join(LOOKS_DIR, file);
    if (existsSync(full)) res.writeHead(200, { 'Content-Type': 'image/png' }).end(readFileSync(full));
    else res.writeHead(404).end();
    return true;
}
