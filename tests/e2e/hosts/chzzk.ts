/**
 * 가짜 치지직. 2026-12-25 라이브 방송에서 본 구조와 class를 옮겼다. 선택자는 src/platform/bundled-selectors.prod.json과 맞아야 한다.
 * 실제 치지직이 이 구조에서 벗어났는지는 같은 시험을 실제 방송에서 돌려(LIVE) 확인한다.
 *
 * 채팅은 실제처럼 두 길로 들어온다: 채팅 소켓의 메시지 이벤트, 그리고 채팅 목록에 그려지는 줄(React props 포함).
 */
export const LIVE_CHANNEL = 'c'.repeat(32);
export const OTHER_CHANNEL = 'd'.repeat(32);

const CSS = `
* { box-sizing: border-box; } body { margin: 0; font: 14px sans-serif; background: #141517; color: #fff; } button { font: inherit; }
#layout-body { display: flex; height: 860px; } #sidebar { width: 200px; flex-shrink: 0; order: 0; }
._player_1 { flex: 1; min-width: 0; } ._aside_1 { width: 353px; height: 860px; display: flex; flex-direction: column; position: relative; flex-shrink: 0; }
._aside_1._is_folded_9 { display: none; }
._container_1li40_1 { flex: 1; min-height: 0; overflow: hidden; position: relative; display: flex; }
._wrapper_1li40_25, ._list_vod_1 { display: flex; flex-direction: column-reverse; overflow-y: auto; width: 100%; height: 100%; }
._list_bottom_1li40_52 { flex-shrink: 0; height: 1px; } ._item_1li40_7 { flex-shrink: 0; padding: 3px 8px; line-height: 20px; }
._fixed_1li40_60 { position: absolute; top: 0; left: 0; right: 0; z-index: 5; } ._pin_1 { height: 60px; background: #333; }
.blind { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }`;

/** 페이지 안에서 도는 코드. 문자열로 넣으므로 바깥 값을 쓰지 않는다 */
function client() {
    const w = window as any;
    const vod = location.pathname.startsWith('/video/');
    const PROPS = '__reactProps$e2e';
    let seq = 0, lastTime = Date.now() - 60000;
    const openSocket = () => vod ? null : new WebSocket('wss://kr-ss1.chat.naver.com/chat');
    /** 채널을 옮기면 실제처럼 소켓을 새로 연다. 앞 채널의 소켓(old)은 닫히기 전까지 채팅이 더 온다 */
    let ws = openSocket(), old: WebSocket | null = null;
    /** 채팅창이 속한 채널. 주소가 먼저 바뀌고 채팅창은 뒤에 바뀐다. 줄마다 적혀 있다(2026-12-30 실제 페이지) */
    let room = location.pathname.split('/')[2];
    const cid = () => `CID${location.pathname}`;
    const packet = (p: unknown, to = ws) => to?.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(p) }));
    const esc = (s: string) => s.replace(/[&<]/g, c => c === '&' ? '&amp;' : '&lt;');
    const list = () => document.querySelector('[class*="_list_bottom_"]')!.parentElement!;

    const chatOf = (o: any) => {
        const time = o.time ?? (lastTime = Math.max(lastTime + 1, Date.now()));
        return { uid: 'b'.repeat(32), nick: '시청자', text: '안녕', badges: [], emojis: {}, type: 1, amount: 0, ...o, time, key: `${o.uid ?? 'b'.repeat(32)}_${time}${vod ? '' : `_r${++seq}`}` };
    };
    /** months: 누적 구독 개월. 없으면 구독자가 아니다 */
    const subOf = (c: any) => ({ streamingProperty: c.months ? { subscription: { accumulativeMonth: c.months, tier: 1 } } : {} });
    const row = (c: any) => {
        const el = document.createElement('div');
        el.className = '_item_1li40_7';
        const name = `<span class="_container_a6uv5_2 _is_message_a6uv5_5"><span class="_wrapper_a6uv5_31">${
            c.badges.map((b: string) => `<span class="_icon_a6uv5_15"><span class="_container_14814_2"><img src="${b}" alt="" width="18" height="18"></span></span>`).join('')
        }</span><span class="_nickname_a6uv5_43" style="color: rgb(141, 122, 184)"><span class="_ellipsis_1rqx1_6"><span class="_text_1rqx1_2">${esc(c.nick)}</span></span></span></span>`;
        // 클린봇을 켠 시청자의 줄에는 안내 문구만 있고 원문은 props에 있다(2027-01-02)
        const text = c.status === 'CBOTBLIND' ? '클린봇이 부적절한 표현을 감지했습니다.' : esc(c.text).replace(/\{:(\w+):\}/g, (m, k) => c.emojis[k] ? `<img class="_emoticon_1" src="${c.emojis[k]}" alt="{:${k}:}">` : m);
        el.innerHTML = c.type === 10
            ? `<div class="_container_dn_1"><div class="_header_dn_2"><button type="button" class="_profile_button_dn_3" aria-haspopup="true">${name}</button></div><p class="_text_dn_4">${text}</p><strong class="_money_dn_5">${c.amount}</strong></div>`
            : `<div class="_container_jbnq0_1"><div class="_chatting_message_jbnq0_21"><button type="button" class="_nickname_jbnq0_33" aria-haspopup="true" aria-expanded="false">${name}</button><span class="_text_jbnq0_1">${text}</span></div></div>`;
        (el as any)[PROPS] = { children: { props: { isReplayChat: vod, chatMessage: {
            key: c.key, time: c.time, playerMessageTime: c.playerTime ?? 1000, type: c.type, status: c.status ?? 'NORMAL', originalContent: c.text, extras: { emojis: c.emojis, ...(vod ? {} : { streamingChannelId: c.from ?? room }), ...(c.type === 10 ? { payAmount: c.amount } : {}) }, profile: { nickname: c.nick, ...subOf(c) },
            displayBadgeList: c.badges.map((imageSource: string) => ({ imageSource })),
        } } } };
        // 닉네임을 누르면 그 채팅 안에 프로필 창이 열린다
        el.querySelector('button[aria-haspopup]')!.addEventListener('click', () => {
            document.querySelector('[role="alertdialog"]')?.remove();
            el.insertAdjacentHTML('beforeend', '<div role="alertdialog" class="_popup_1"><div class="_list_pp_1"><button type="button" class="_button_pp_1"><svg width="10" height="10"></svg>귓속말</button></div></div>');
        });
        return el;
    };
    // 라이브와 다시보기 모두 최신 줄이 앞이다(2027-01-01 실제 다시보기)
    const draw = (c: any) => list().querySelector('[class*="_list_bottom_"]')!.after(row(c));
    const body = (c: any) => ({
        uid: c.uid, msgTime: c.time, msg: c.text, msgTypeCode: c.type, msgStatusType: c.status ?? 'NORMAL', cid: cid(),
        profile: JSON.stringify({ userIdHash: c.uid, nickname: c.nick, userRoleCode: 'common_user', ...subOf(c), viewerBadges: c.badges.map((imageUrl: string, i: number) => ({ order: i, badge: { scope: 'COMMON', imageUrl } })) }),
        extras: JSON.stringify({ emojis: c.emojis, ...(c.type === 10 ? { payAmount: c.amount, donationType: 'CHAT', isAnonymous: false } : {}) }),
    });
    w.fake = {
        ready: false,
        /** native: 목록에 그린다. now: 기다리지 않고 바로 그린다. socket: 소켓으로 보낸다 */
        chat(o: any = {}) {
            const c = chatOf(o);
            if (o.socket !== false && !vod) packet({ cmd: c.type === 1 ? 93101 : 93102, bdy: [body(c)] }, o.old ? old : ws);
            if (o.now) draw(c);
            else if (o.native !== false) setTimeout(() => draw(c), 30);
            return c.key;
        },
        /** 실제처럼 줄은 그대로 두고 글자만 바꾼다. 줄에 붙은 props는 옛 값으로 남고 새 상태는 fiber에만 있다(2027-01-02) */
        blind(uid: string, messageTime: number, blindType = 'HIDDEN') {
            packet({ cmd: 94008, bdy: { userId: uid, messageTime, blindType, message: null } });
            for (const el of list().children as any) {
                const props = el[PROPS], m = props?.children.props.chatMessage;
                if (!m?.key.startsWith(`${uid}_${messageTime}`)) continue;
                el.__reactFiber$e2e = { memoizedProps: { children: { props: { ...props.children.props, chatMessage: { ...m, status: blindType } } } }, alternate: { memoizedProps: props } };
                el.querySelector('[class*="_text_jbnq0"], [class*="_text_dn"]').firstChild.nodeValue = blindType === 'CBOTBLIND' ? '클린봇이 부적절한 표현을 감지했습니다.' : '메시지가 블라인드 처리되었습니다.';
            }
        },
        connect() { packet({ cmd: 10100, cid: cid() }); w.fake.ready = true; },
        /** 로그인한 사람과 차단 목록. 치지직이 스스로 부르는 REST 응답을 확장이 엿본다 */
        me: () => fetch('https://comm-api.game.naver.com/nng_main/v1/user/getUserStatus').then(r => r.json()),
        blocks: () => fetch('https://comm-api.game.naver.com/nng_main/v1/privateUserBlocks/allUserIdHash').then(r => r.json()),
        /** 방송 페이지 안에서 다른 채널로 이동(SPA) */
        go(path: string) { history.pushState({}, '', path); room = location.pathname.split('/')[2]; w.fake.mount(); old = ws; ws = openSocket(); w.fake.connect(); info(); },
        mount() { document.getElementById('root')!.innerHTML = w.__shell; },
        power() {
            const b = document.createElement('button');
            b.className = 'live_chatting_power_button__Ov3eJ'; b.textContent = '받기';
            b.onclick = () => { w.powerClicks = (w.powerClicks ?? 0) + 1; b.remove(); };
            document.querySelector('._tools_19u4u_125')!.append(b);
        },
    };
    /** 다시보기를 열거나 옮기면 치지직이 스스로 부르는 영상 정보. 영상의 채널이 들어 있다 */
    const info = () => { if (vod) fetch(`https://api.chzzk.naver.com/service/v3.1/videos/${room}?dt=1`).catch(() => {}); };
    info();
    setTimeout(() => w.fake.connect(), 50);
}

/** 채팅 위에 뜨는 카드. ?cards=vs,mission처럼 고른다. 값이 없으면 승부예측. 고정 메시지는 늘 함께 있다 */
export const CARDS: Record<string, string> = {
    vs: '<i class="_icon_vs_1"></i>승부예측', mission: '<button class="_mission_button_1">진행 중인 미션 2</button>',
    party: '<i class="_icon_party_1"></i>파티', broadcast: '<i class="_icon_chart_1"></i>중계',
};
/** 채팅 목록보다 앞에 있는 배너 자리 */
export const SLOTS: Record<string, string> = { fever: '<div data-fever-card="1">피버타임</div>', board: '<div data-testid="donation-board-1">후원 보드</div>' };
const fixed = (keys: string[]) => `<div class="_fixed_1li40_60">${keys.filter(k => k in CARDS).map(k => `<div class="_card_1">${CARDS[k]}</div>`).join('')}<div class="_pin_1">고정 메시지</div></div>`;

const live = `<div class="_glive_duf89_1"><div id="layout-body" class="_body_duf89_11"><aside id="sidebar">메뉴</aside><section class="_container_wj4te_1" style="display:flex;flex:1"><div class="_player_1"><div class="webplayer-internal-source-wrapper"><video></video></div></div>
<aside id="aside-chatting" class="_container_nu1j9_2 _aside_1"><div class="_container_17o7b_2"><h2 class="_title_17o7b_12">채팅</h2></div>
<div class="_container_1jsxk_2"><strong class="_title_1jsxk_25">주간 후원 랭킹</strong><button type="button" class="_ranking_button_1jsxk_144">1등</button></div>
SLOT<div class="_container_1li40_1" role="log"><div class="_wrapper_1li40_25"><div class="_list_bottom_1li40_52"></div></div>CARDS</div>
<div class="_area_nu1j9_49"><div class="_container_19u4u_2"><textarea class="_input_19u4u_59"></textarea></div><div class="_tools_19u4u_125"><button type="button" id="send_chat_or_donate">채팅</button></div></div></aside></section></div></div>`;

const video = `<div class="_glive_duf89_1"><div id="layout-body"><aside id="sidebar">메뉴</aside><div class="_player_1"><div class="webplayer-internal-source-wrapper"><video></video></div></div>
<aside id="vod-aside" class="_aside_1"><h2>채팅</h2><div class="_container_1li40_1"><div class="_list_vod_1"><div class="_list_bottom_1li40_52"></div></div></div></aside></div></div>`;

export function chzzkPage(path: string): string {
    const url = new URL('https://x' + path);
    const picked = url.searchParams.has('cards') ? (url.searchParams.get('cards') || 'vs').split(',') : null;
    const slot = picked?.filter(k => k in SLOTS).map(k => `<div class="_area_slot_1 _card_1">${SLOTS[k]}</div>`).join('') ?? '';
    const shell = path.startsWith('/video/') ? video : path.startsWith('/live/') ? live.replace('CARDS', picked ? fixed(picked) : '').replace('SLOT', slot) : '<main>치지직</main>';
    const run = /^\/(live|video)\//.test(path) ? `<script>window.__shell=${JSON.stringify(shell)};window.__name=f=>f;(${client.toString()})()</script>` : '';
    return `<!doctype html><html lang="ko" class="theme_dark"><meta charset="utf-8"><title>치지직</title><style>${CSS}</style><body><div id="root">${shell}</div>${run}</body></html>`;
}
