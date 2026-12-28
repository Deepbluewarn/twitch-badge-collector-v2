/** 치지직 방송 페이지 안에서 도는 코드 (ops/watch/look-check.ts가 esbuild로 묶어 넣는다). 같은 채팅의 원본과 우리가 그린 것을 재서 돌려준다 */
import type { ChzzkSocketChat } from '../../src/platform/chzzk-socket';
import { toChzzkChatView } from '../../src/render/chzzk-chat-view';
import { renderChzzkChat } from '../../src/render/chzzk-render';
import type { Look, Pair } from '../../ops/watch/look-judge.ts';

const clear = (c: string) => c === 'transparent' || /, 0\)$/.test(c);
const seen = (e: Element) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.opacity !== '0' && !e.closest('.blind'); };
const file = (u: string) => decodeURIComponent(u.split(/[?#]/)[0].split('/').pop() ?? '');

/** 카드 뒤에 보이는 색. 카드가 이 색을 칠한 것은 칠하지 않은 것과 같다 */
function behind(e: Element): string {
    for (let p = e.parentElement; p; p = p.parentElement) { const c = getComputedStyle(p).backgroundColor; if (!clear(c)) return c; }
    return '';
}

function look(root: HTMLElement): Look {
    const all = [root, ...root.querySelectorAll<HTMLElement>('*')].filter(seen);
    const area = root.getBoundingClientRect();
    // 장식은 ::before, ::after로도 그린다
    const styles = all.flatMap(e => [getComputedStyle(e), ...['::before', '::after'].map(p => getComputedStyle(e, p)).filter(s => s.content !== 'none' && s.content !== 'normal' && s.display !== 'none')]);
    const images = [
        ...all.flatMap(e => e instanceof HTMLImageElement ? [file(e.currentSrc || e.src)] : []),
        ...styles.flatMap(s => [s.backgroundImage, s.maskImage].flatMap(v => [...v.matchAll(/url\("?([^")]+)"?\)/g)].map(m => m[1].startsWith('data:') ? 'data' : file(m[1])))),
    ].filter(f => f !== 'data');
    const texts: Look['texts'] = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const text = n.textContent!.replace(/\s+/g, ' ').trim(), p = n.parentElement!;
        if (!text || !seen(p)) continue;
        const s = getComputedStyle(p);
        texts.push({ text, color: s.color, size: s.fontSize, weight: s.fontWeight, font: s.fontFamily.split(',')[0].replace(/"/g, '').trim() });
    }
    // 카드의 배경: 넓이가 카드의 3할을 넘는 칠. 테두리 장식(가상 요소)의 그라데이션도 넣는다
    const wide = all.filter(e => { const r = e.getBoundingClientRect(); return r.width * r.height > area.width * area.height * 0.3; });
    const fills = [
        ...wide.map(e => getComputedStyle(e).backgroundColor).filter(c => !clear(c) && c !== behind(root)),
        ...styles.flatMap(s => s.backgroundImage.match(/linear-gradient\((?:[^()]|\([^()]*\))*\)/g) ?? []),
    ];
    return { images, texts, fills, width: Math.round(area.width), height: Math.round(area.height) };
}

/** 채팅 줄의 React props에서 키(작성자_시각_...)를 읽는다 */
function keyOf(row: Element): string | undefined {
    for (const e of [row, ...row.querySelectorAll('*')].slice(0, 6)) {
        const k = Object.keys(e).find(x => x.startsWith('__reactProps$'));
        const key = k && (e as any)[k]?.children?.props?.chatMessage?.key;
        if (key) return String(key).split('_').slice(0, 2).join('_');
    }
    return undefined;
}

/** 모양이 달라지는 갈래. 치지직이 새로 만든 메시지 번호는 번호 그대로 한 종류가 된다 */
function kindOfChat(chat: ChzzkSocketChat): { kind: string; name: string } {
    const v = toChzzkChatView(chat), d = v.donation, g = v.gift;
    const of = (kind: string, name: string) => ({ kind, name });
    if (![1, 10, 11, 12].includes(chat.type)) return of(`type-${chat.type}`, `메시지 종류 ${chat.type}`);
    if (d?.party) return of('donation-party', '파티 후원');
    if (d?.participation) return of('donation-participation', '미션 참여 후원');
    if (d?.mission) return of('donation-mission', '미션 후원');
    if (d?.eventSkinUrl) return of('donation-event', '이벤트 후원');
    if (d?.streakDays) return of('donation-streak', '연속 후원');
    if (d) return of(`donation-level${d.level ?? 'x'}`, `후원 ${(d.level ?? 0) + 1}단계`);
    if (v.subscription) return of(`subscription-tier${v.subscription.tier}`, `구독 ${v.subscription.tier}단계`);
    if (g) return g.toChannel ? of(`gift-channel-tier${g.tier}`, `채널 구독 선물 ${g.tier}단계`) : of('gift-viewer', '받은 구독 선물');
    if (v.cheering) return of('chat-cheering', '응원 배경 채팅');
    if (v.nickEffect) return of(`chat-nick-${v.nickEffect}`, '닉네임을 꾸민 채팅');
    if (v.verified) return of('chat-verified', '인증 사용자 채팅');
    if (chat.titleColor) return of('chat-titled', '칭호가 있는 채팅');
    return of('chat', '일반 채팅');
}

const BOX = 'tbc-look-box';
const listOf = (selector: string) => document.querySelector<HTMLElement>(selector);
const rowOf = (list: HTMLElement, id: string) => [...list.children].find(r => keyOf(r) === id)?.firstElementChild as HTMLElement | null | undefined;

/** 원본과 같은 조상 아래, 같은 너비로 그린다. 치지직의 색 변수와 글꼴을 그대로 물려받는다 */
async function draw(list: HTMLElement, chat: ChzzkSocketChat, width: number, css: string): Promise<HTMLElement> {
    document.getElementById(BOX)?.remove();
    const box = document.createElement('div');
    box.id = BOX;
    box.style.cssText = `position:absolute;left:0;top:0;pointer-events:none;width:${width}px;${css}`;
    const ours = renderChzzkChat(chat);
    // 시각은 원본에 없는 우리 표시다. 설정을 켤 때만 보인다
    ours.querySelectorAll('.tbcv2-chat-time').forEach(e => e.remove());
    box.append(ours);
    list.parentElement!.append(box);
    await Promise.all([...ours.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
    return ours;
}

/** 넣기 전에 있던 줄 */
let before = new Set<Element>();
const fresh = (list: HTMLElement) => [...list.children].find(r => !before.has(r) && r.firstElementChild && r.getBoundingClientRect().height > 1);

/** 그 카드에 걸리는 규칙과, 규칙이 쓰는 색 변수의 테마별 값 */
function rulesOf(card: Element, sheets: string[]): string {
    const all = [card, ...card.querySelectorAll('*')], out: string[] = [], vars = new Map<string, Set<string>>();
    const rules = sheets.flatMap(t => {
        const sheet = new CSSStyleSheet();
        try { sheet.replaceSync(t); } catch { return []; }
        const flat = (rs: CSSRuleList): CSSStyleRule[] => [...rs].flatMap(r => r instanceof CSSStyleRule ? [r] : r instanceof CSSMediaRule || r instanceof CSSSupportsRule || r instanceof CSSLayerBlockRule ? flat(r.cssRules) : []);
        return flat(sheet.cssRules);
    });
    const hits = (sel: string) => { try { return all.some(e => e.matches(sel)); } catch { return false; } };
    for (const r of rules) {
        // CSS 모듈 class가 든 규칙만. 초기화 규칙은 뺀다
        const on = r.selectorText.split(',').map(x => x.trim()).filter(x => /\._?[\w-]+_[\w]+_\d+/.test(x) && hits(x.replace(/::[\w-]+(\([^)]*\))?/g, '') || '*'));
        if (on.length) out.push(`${on.join(', ')} { ${r.style.cssText} }`);
    }
    const read = (text: string) => [...text.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]);
    for (let names = read(out.join(' ')), depth = 0; names.length && depth < 4; depth++) {
        const next: string[] = [];
        for (const n of new Set(names)) {
            if (vars.has(n)) continue;
            vars.set(n, new Set());
            for (const r of rules) {
                const v = /^(:root|html|\[data-theme=)/.test(r.selectorText) && r.style.getPropertyValue(n).trim();
                if (v) { vars.get(n)!.add(`${r.selectorText.slice(0, 40)} ${v}`); next.push(...read(v)); }
            }
        }
        names = next;
    }
    return [...new Set(out), '', ...[...vars].filter(([, v]) => v.size).map(([k, v]) => `${k}: ${[...v].join(' | ')}`)].join('\n');
}

Object.assign(window, {
    tbcMark(selector: string) { before = new Set(listOf(selector)?.children ?? []); },
    tbcNew(selector: string): boolean { const list = listOf(selector); return !!list && !!fresh(list); },
    /** 새로 생긴 카드의 HTML, CSS, 자리 */
    tbcAnswer(selector: string, sheets: string[]) {
        const list = listOf(selector), card = list && fresh(list)?.firstElementChild;
        if (!list || !card) return null;
        const r = card.getBoundingClientRect(), v = list.getBoundingClientRect();
        return { html: card.outerHTML, css: rulesOf(card, sheets), spot: r.bottom > v.top && r.top < v.bottom ? { x: r.x, y: Math.max(r.y, v.y), width: r.width, height: Math.min(r.bottom, v.bottom) - Math.max(r.y, v.y) } : null };
    },
    /** 지금 화면에 있는 줄 가운데 chats에 든 채팅의 짝을 잰다 */
    async tbcLook(selector: string, chats: ChzzkSocketChat[]): Promise<{ list: boolean; rows: number; keyed: number; pairs: Pair[] }> {
        const list = listOf(selector);
        if (!list) return { list: false, rows: 0, keyed: 0, pairs: [] };
        const keyed = [...list.children].filter(r => keyOf(r)).length;
        const pairs: Pair[] = [];
        for (const chat of chats) {
            // 가려진 채팅은 원본이 나중에 바뀐다
            if (chat.status !== 'NORMAL') continue;
            const card = rowOf(list, chat.id);
            if (!card) continue;
            await Promise.all([...card.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
            const ours = await draw(list, chat, card.getBoundingClientRect().width, 'z-index:-1');
            if (!card.isConnected) continue;
            pairs.push({ id: chat.id, ...kindOfChat(chat), host: look(card), ours: look(ours) });
        }
        document.getElementById(BOX)?.remove();
        return { list: true, rows: list.children.length, keyed, pairs };
    },
    kindOfTbcChat: (chats: ChzzkSocketChat[]) => chats.map(c => kindOfChat(c).kind),
    /** 우리가 그린 것을 찍을 수 있게 맨 위에 놓는다 */
    async tbcLookShow(selector: string, chat: ChzzkSocketChat): Promise<boolean> {
        const list = listOf(selector), card = list && rowOf(list, chat.id);
        if (!list || !card) return false;
        const back = ['#aside-chatting', '#root', 'body'].map(s => document.querySelector(s)).filter(e => !!e).map(e => getComputedStyle(e as Element).backgroundColor).find(c => !clear(c)) ?? '#141517';
        await draw(list, chat, card.getBoundingClientRect().width, `z-index:2147483647;background:${back}`);
        return true;
    },
    /** 원본의 자리. 제자리에서 찍어야 원래 스타일이 남는다 */
    tbcLookSpot(selector: string, id: string) {
        document.getElementById(BOX)?.remove();
        const list = listOf(selector), card = list && rowOf(list, id);
        if (!list || !card) return null;
        const r = card.getBoundingClientRect(), v = list.getBoundingClientRect();
        return r.top >= v.top && r.bottom <= v.bottom ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    },
});
