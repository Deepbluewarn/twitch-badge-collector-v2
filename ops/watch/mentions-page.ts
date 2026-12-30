/** 현황판의 방송 언급 앞뒤 채팅(/mentions). 자료는 mention-clips.ts */
import type { ServerResponse } from 'http';
import { KEEP_DAYS, readClips, type Clip } from './mention-clips.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const kst = (at: number) => new Date(at).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' });

function clipHtml(c: Clip, i: number): string {
    const hits = new Set(c.mentions.map((m) => `${m.at} ${m.text}`));
    const rows = c.chats.map((x) => `<li${hits.has(`${x.at} ${x.text}`) ? ' class="hit"' : ''}><time>${kst(x.at).slice(11)}</time> ${x.role === '시청자' ? '' : `<b>${esc(x.role)}</b> `}${esc(x.text)}</li>`);
    // 끝날 시각이 지났는데 닫히지 않았으면 도중에 서비스가 다시 뜬 것
    const state = c.done ? '' : c.until + 60_000 > Date.now() ? ', 수집 중' : ', 도중에 끊김';
    return `<details${i ? '' : ' open'}><summary><b>${esc(c.channelName)}</b> ${kst(c.mentions[0].at).slice(5, 16)} <small>시청 ${c.viewers.toLocaleString('ko-KR')}명, 언급 ${c.mentions.length}건, 채팅 ${c.chats.length}건${state}</small></summary>
<p><a href="https://chzzk.naver.com/${esc(c.channelId)}">채널</a></p><ul>${rows.join('')}</ul></details>`;
}

export function mentionsHtml(clips: Clip[]): string {
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>언급 앞뒤 채팅</title><style>
body{font:14px/1.6 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;background:#fff;color:#111}
details{border-top:1px solid #ddd;padding:12px 0}summary{cursor:pointer}ul{list-style:none;padding:0;margin:0}li{word-break:break-word;padding:0 4px}small,time{color:#666}.hit{background:#ffef9e;color:#111}
@media(prefers-color-scheme:dark){body{background:#111;color:#eee}details{border-color:#333}small,time{color:#999}.hit time{color:#666}a{color:#8ab4f8}}
</style></head><body><p><a href="/">현황판</a></p><h1>언급 앞뒤 채팅 (최근 ${KEEP_DAYS}일 ${clips.length}건)</h1>${clips.map(clipHtml).join('') || '<p>없음</p>'}</body></html>`;
}

/** 이 주소를 맡았으면 true */
export function handleMentions(url: string | undefined, res: ServerResponse): boolean {
    if (url?.split('?')[0] !== '/mentions') return false;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(mentionsHtml(readClips()));
    return true;
}
