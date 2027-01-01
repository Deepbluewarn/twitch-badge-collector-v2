import type { ChzzkBlindEvent } from '@/platform/chzzk-socket';
import { getPlatformConfig } from '@/platform/host-selectors';
import { DEFAULT_LABELS, messageToHtml } from './chzzk-chat-view';

/**
 * 이미 수집한 채팅의 본문을 HTML에서 가린다. 새로고침 전에 수집한 채팅은 저장된 HTML만 있고 소켓 원본이 없어,
 * 상태만 바꿔 다시 그릴 수 없다.
 *
 * 저장된 HTML은 치지직 원본 줄, 기본 템플릿, 사용자 템플릿 중 하나다. 본문 자리를 찾지 못하면(치지직 후원 카드,
 * 사용자 템플릿) 줄 전체를 닉네임과 안내 문구로 바꾼다. 원문이 남는 것보다 모양이 달라지는 편이 낫다.
 */

/** 차단한 사용자라 접은 본문. 매니저가 가린 채팅과 달리 저장하지 않고 그릴 때만 접는다 */
const BLOCKED_ATTR = 'data-tbc-blocked';
const BLOCKED_LABEL = '차단한 사용자의 채팅입니다';
/** 팝오버 막대에서 본문 대신 보이는 글. 가린 까닭은 나누지 않는다. 치지직에만 있어 번역하지 않는다 */
export const COVERED_LABEL = '가려진 채팅입니다';

function edit(html: string, fn: (root: HTMLElement) => void): string {
    const tmpl = document.createElement('template');
    tmpl.innerHTML = html;
    const root = tmpl.content.firstElementChild as HTMLElement | null;
    if (!root) return html;
    fn(root);
    return root.outerHTML;
}

/** 본문 자리. 겹치면 바깥 것만 */
function bodiesOf(root: HTMLElement): Element[] {
    const sel = `.tbc-chat-text, .tbc-chat-bubble, ${getPlatformConfig('chzzk').selectors.messageText}`;
    try {
        return [...root.querySelectorAll(sel)].filter(el => !el.parentElement?.closest(sel));
    } catch { return []; /* 원격으로 받은 선택자가 잘못됨. 줄 전체를 가린다 */ }
}

/** 본문마다 fn을 부른다. 본문 자리가 없으면 줄 전체를 `닉네임: 본문`으로 바꾼 뒤 그 본문에 부른다 */
function eachBody(root: HTMLElement, nickname: string, fn: (body: Element) => void) {
    const bodies = bodiesOf(root);
    if (bodies.length > 0) { bodies.forEach(fn); return; }
    const body = document.createElement('span');
    body.className = 'tbc-chat-text';
    body.append(...root.childNodes);
    if (nickname) {
        const nick = document.createElement('b');
        nick.className = 'tbc-chat-nick';
        nick.textContent = nickname;
        root.append(nick, ': ');
    }
    root.append(body);
    fn(body);
}

/** 본문을 접는다. 누르면 원문이 보인다(클린봇과 같은 모양, chzzk-chat.css) */
function fold(body: Element, label: string): HTMLElement {
    const details = document.createElement('details');
    details.className = 'tbc-chat-cleanbot';
    const summary = document.createElement('summary');
    summary.textContent = label;
    const original = document.createElement('i');
    original.append(...body.childNodes);
    details.append(summary, original);
    body.append(details);
    return details;
}

function unfold(root: HTMLElement, selector: string) {
    root.querySelectorAll(selector).forEach(d => d.replaceWith(...d.querySelector(':scope > i')?.childNodes ?? []));
}

/** 운영자가 가려 원문을 볼 수 없는 채팅인지 */
const isBlinded = (html: string) => html.includes('class="tbc-chat-blinded"');
/** 운영자나 클린봇이 가린 채팅인지 */
export const isCovered = (html: string) => isBlinded(html) || html.includes('class="tbc-chat-cleanbot"');

/** 나중에 가려지거나 풀린 채팅(94008)을 저장된 HTML에 적용한다. 규칙은 직접 그릴 때(chzzk-chat-view)와 같다 */
export function applyBlindToHtml(html: string, nickname: string, ev: Pick<ChzzkBlindEvent, 'blindType' | 'message'>): string {
    return edit(html, root => {
        if (ev.blindType === 'CANCEL') {
            unfold(root, `.tbc-chat-cleanbot:not([${BLOCKED_ATTR}])`);
            const { message } = ev;
            if (message) root.querySelectorAll('.tbc-chat-blinded').forEach(el => {
                const t = document.createElement('template');
                t.innerHTML = messageToHtml(message.content, message.emojis);
                el.replaceWith(t.content);
            });
            return;
        }
        if (root.querySelector('.tbc-chat-blinded')) return;
        if (ev.blindType === 'CBOTBLIND') {
            if (!root.querySelector('.tbc-chat-cleanbot')) eachBody(root, nickname, body => fold(body, DEFAULT_LABELS.cleanbot));
            return;
        }
        eachBody(root, nickname, body => {
            const el = document.createElement('span');
            el.className = 'tbc-chat-blinded';
            el.textContent = DEFAULT_LABELS.blinded;
            body.replaceChildren(el);
        });
    });
}

/** 차단한 사용자의 채팅이면 접고, 아니면 접었던 것을 편다. 매니저가 가린 채팅은 그대로 둔다 */
export function coverBlocked(html: string, nickname: string, blocked: boolean): string {
    if (html.includes(`${BLOCKED_ATTR}=""`) === blocked || (blocked && isBlinded(html))) return html;
    return edit(html, root => {
        if (!blocked) { unfold(root, `[${BLOCKED_ATTR}]`); return; }
        eachBody(root, nickname, body => fold(body, BLOCKED_LABEL).setAttribute(BLOCKED_ATTR, ''));
    });
}
