import { CHAT_ATTR } from '@/interfaces/chat-attributes';
import { userIdFromHostKey } from '@/platform/chzzk';
import { getPlatformConfig } from '@/platform/host-selectors';
import { createAliasBook, type Alias } from './scramble-alias';

/**
 * 채팅 스크램블: 치지직 원래 채팅의 닉네임을 가명으로 보이고 배지를 숨긴다. 일반 설정에서 켠 사람만(chzzkScramble).
 *
 * 치지직이 그린 글자와 이미지는 지우거나 고치지 않는다. 속성만 달고 style.css가 가명을 덮어 보인다.
 * 그래서 필터, 수집 창, 보관함은 실제 닉네임과 배지를 그대로 읽고, <html>의 스위치를 떼면 바로 원본으로 돌아온다.
 *
 * 한 채팅은 전부 바꾸거나 전혀 바꾸지 않는다. 작성자 ID, 닉네임, 배지 중 하나라도 못 찾으면 원본 그대로 둔다.
 * 스트리머 채팅과 후원, 구독 카드도 원본 그대로 둔다. 본문의 @닉네임과 프로필 창에는 실제 닉네임이 보인다.
 */
const SETTING = 'chzzkScramble';
/** style.css의 규칙을 켜는 <html> 속성 */
export const SCRAMBLE_ATTR = 'data-tbc-scramble';
export const ALIAS_ATTR = 'data-tbc-alias';
export const HIDE_ATTR = 'data-tbc-scramble-hide';
const COLOR_LIGHT = '--tbc-alias-light';
const COLOR_DARK = '--tbc-alias-dark';
const STREAMER_BADGE = '/icon/streamer.';

function jsonArray(v: string | null): string[] {
    try { const a = JSON.parse(v ?? '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}

/** 채팅 한 줄에 가명을 단다. 원본으로 둬야 하면 아무것도 건드리지 않고 false. */
export function scrambleRow(row: Element, aliasOf: (userId: string) => Alias, channelId: string | null): boolean {
    const userId = userIdFromHostKey(row.getAttribute(CHAT_ATTR.KEY) ?? '');
    if (!userId || userId === channelId) return false;
    if (jsonArray(row.getAttribute(CHAT_ATTR.KINDS)).some(k => k === 'donation' || k === 'subscription')) return false;
    const badges = jsonArray(row.getAttribute(CHAT_ATTR.BADGES));
    // 다시보기는 주소에 채널 ID가 없어 배지로 가린다
    if (badges.some(b => typeof b === 'string' && b.includes(STREAMER_BADGE))) return false;

    const sel = getPlatformConfig('chzzk').selectors;
    let text: Element | null;
    try { text = row.querySelector(sel.displayName); } catch { return false; }
    const button = text?.closest('button');
    const nick = text?.parentElement;
    if (!text?.textContent?.trim() || !button || !nick || nick === button || !row.contains(button)) return false;

    const images = [...button.querySelectorAll('img')];
    // 배지가 있다는데 그만큼 안 보이면 구조가 바뀐 것이다. 닉네임만 바꾸지 않고 통째로 원본으로 둔다
    if (images.length < badges.length || images.some(i => nick.contains(i))) return false;

    const marks = [...button.querySelectorAll(sel.blindText ?? '.blind')]
        .filter(b => b.textContent === '인증 마크' && b.parentElement && !b.parentElement.contains(text))
        .map(b => b.parentElement!);
    for (const img of images) {
        // 배지 전체를 감싼 상자까지 숨긴다. 상자가 남으면 여백 때문에 배지가 많은 사람만 몇 px 밀려 티가 난다
        let el: Element = img;
        while (el.parentElement && el.parentElement !== button && !el.parentElement.contains(text)) el = el.parentElement;
        el.setAttribute(HIDE_ATTR, '');
    }
    marks.forEach(m => m.setAttribute(HIDE_ATTR, ''));

    const alias = aliasOf(userId);
    nick.setAttribute(ALIAS_ATTR, alias.name);
    (nick as HTMLElement).style.setProperty(COLOR_LIGHT, alias.light);
    (nick as HTMLElement).style.setProperty(COLOR_DARK, alias.dark);
    return true;
}

function clearMarks() {
    document.querySelectorAll(`[${HIDE_ATTR}]`).forEach(el => el.removeAttribute(HIDE_ATTR));
    document.querySelectorAll<HTMLElement>(`[${ALIAS_ATTR}]`).forEach(el => {
        el.removeAttribute(ALIAS_ATTR);
        el.style.removeProperty(COLOR_LIGHT);
        el.style.removeProperty(COLOR_DARK);
    });
}

/**
 * 켜져 있는 동안 원래 채팅에 가명을 단다. 채팅마다 inject(MAIN)가 key를 다는 순간을 보므로 화면에 그려지기 전에
 * 바뀐다. 돌려준 함수는 감시를 멈춘다. disconnected면 원본으로 되돌리고, 새 스크립트에 넘기는 중이면 그대로 둔다.
 */
export function setupScramble(channelId: () => string | null): (disconnected: boolean) => void {
    const aliasOf = createAliasBook();
    const root = document.documentElement;
    let observer: MutationObserver | null = null;

    const apply = (el: Element) => {
        // 수집 창의 복제본도 key를 달고 있다
        if (el.getAttribute(CHAT_ATTR.KEY) && !el.closest('#tbc-clone__chzzkui')) scrambleRow(el, aliasOf, channelId());
    };
    const setOn = (on: boolean) => {
        if (on === !!observer) return;
        if (!on) {
            observer?.disconnect();
            observer = null;
            root.removeAttribute(SCRAMBLE_ATTR);
            clearMarks();
            return;
        }
        root.setAttribute(SCRAMBLE_ATTR, '');
        document.querySelectorAll(`[${CHAT_ATTR.KEY}]`).forEach(apply);
        observer = new MutationObserver(records => records.forEach(r => apply(r.target as Element)));
        observer.observe(root, { subtree: true, attributes: true, attributeFilter: [CHAT_ATTR.KEY] });
    };

    let stopped = false;
    let changed = false;
    const onSetting = (changes: Record<string, { newValue?: unknown }>) => {
        if (!(SETTING in changes)) return;
        changed = true;
        setOn(changes[SETTING].newValue === 'on');
    };
    browser.storage.local.onChanged.addListener(onSetting);
    browser.storage.local.get(SETTING).then(r => { if (!stopped && !changed) setOn(r[SETTING] === 'on'); });

    return disconnected => {
        stopped = true;
        if (disconnected) setOn(false);
        observer?.disconnect();
        try { browser.storage.local.onChanged.removeListener(onSetting); } catch { /* 이미 끊김 */ }
    };
}
