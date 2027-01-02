/** 가짜 트위치. 다시보기의 줄과 props는 실제 페이지의 구조를 따른다(2027-01-02 확인). 선택자는 src/platform/bundled-selectors.prod.json, 구조는 src/content-scripts/twitch/slim-chat.ts와 맞춘다. */
const CSS = `* { box-sizing: border-box; } body { margin: 0; font: 13px sans-serif; background: #18181b; color: #fff; }
.page { display: flex; height: 860px; } .player { flex: 1; } .chat-room__content, .video-chat { width: 340px; height: 860px; display: flex; flex-direction: column; position: relative; }
.chat-list--default { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; } .scrollable-area, .video-chat__message-list-wrapper { flex: 1; min-height: 0; overflow-y: auto; height: 100%; }
.chat-line__message { padding: 5px 10px; line-height: 20px; } .community-highlight { height: 50px; } .chat-input { height: 100px; }`;

function client() {
    const w = window as any;
    const vod = location.pathname.startsWith('/videos/');
    const login = location.pathname.split('/')[1];
    let seq = 0;
    const esc = (s: string) => s.replace(/[&<]/g, c => c === '&' ? '&amp;' : '&lt;');
    w.fake = {
        ready: true,
        /** badges: { 'moderator': '1' } 같은 세트, badgeIds: 배지 이미지 UUID */
        chat(o: any = {}) {
            const c = { login: 'viewer', nick: '시청자', text: 'hello', badges: {}, badgeIds: [], type: 0, bits: 0, emoteOnly: false, id: `msg-${++seq}-${Date.now()}`, ...o };
            const el = document.createElement(vod ? 'li' : 'div');
            el.className = vod ? '' : 'chat-line__message';
            el.innerHTML = `<div class="chat-line__no-background">${c.badgeIds.map((b: string) => `<img class="chat-badge" src="https://static-cdn.jtvnw.net/badges/v1/${b}/1">`).join('')
                }<span class="chat-line__username"><span class="chat-author__display-name" data-a-user="${c.login}">${esc(c.nick)}</span></span>: <span class="text-fragment">${esc(c.text)}</span></div>`;
            const props = vod
                // message.id는 트위치 화면이 채팅을 받을 때마다 지어내는 값이고, 서버의 번호는 comment.id다
                ? { messageContext: { comment: { id: `server-${c.id}`, message: { id: c.id }, channelId: '1234', userBadges: c.badges } } }
                : { channelLogin: c.from ?? login, message: { id: c.id, type: c.type, bits: c.bits, badges: c.badges, badgeDynamicData: c.dynamic ?? {}, messageParts: [c.emoteOnly ? { type: 6, content: {} } : { type: 0, content: c.text }] } };
            (el as any)['__reactProps$e2e'] = { children: { props } };
            // 채팅창 컴포넌트가 들고 있는 영상 정보. 영상 1로 시작하면 streamer, 나머지는 other의 것으로 한다
            const video = vod && location.pathname.split('/')[2];
            if (video) (el as any)['__reactFiber$e2e'] = { return: { memoizedProps: {}, return: { memoizedProps: { data: { video: { id: video, owner: { id: '1234', login: video.startsWith('1') ? 'streamer' : 'other' } } } } } } };
            const box = document.querySelector(vod ? '.video-chat__message-list-wrapper ul' : '.scrollable-area')!;
            // 라이브는 스크롤 영역과 채팅 줄 사이에 상자가 하나 더 있다 (2026-12-25 실제 페이지)
            (box.querySelector('.chat-scrollable-area__message-container') ?? box).append(el);
            box.scrollTop = box.scrollHeight;
            return c.id;
        },
        power() {
            const b = document.createElement('button');
            b.className = 'bCfhNy'; b.textContent = '받기';
            b.onclick = () => { w.powerClicks = (w.powerClicks ?? 0) + 1; b.remove(); };
            document.querySelector('.community-points-summary')!.append(b);
        },
    };
}

export function twitchPage(path: string): string {
    const shell = path.startsWith('/videos/')
        ? '<div class="video-chat"><div class="video-chat__message-list-wrapper"><div><ul></ul></div></div></div>'
        : `<div class="chat-room__content"><div><div data-testid="leaderboard-1">순위표</div></div><div><div class="community-highlight-stack__card"><div class="community-highlight">예측</div></div></div><div class="chat-list--default"><div class="scrollable-area"><div class="chat-scrollable-area__message-container" role="log"></div></div></div>
           <div class="chat-input"><textarea></textarea><div class="community-points-summary"></div></div></div>`;
    return `<!doctype html><html class="tw-root--theme-dark"><meta charset="utf-8"><title>Twitch</title><style>${CSS}</style><body><div class="page"><div class="player"><div class="Layout-sc-1xcs6mc-0 video-ref"><video></video></div></div>${shell}</div>
<script>window.__name=f=>f;(${client.toString()})()</script></body></html>`;
}
