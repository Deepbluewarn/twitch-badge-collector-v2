// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_ATTR } from '@/interfaces/chat-attributes';
import { ChzzkAdapter } from '@/platform/chzzk';
import { ALIAS_ATTR, HIDE_ATTR, SCRAMBLE_ATTR, scrambleRow, setupScramble } from './scramble';
import { ADJECTIVES, ANIMALS, createAliasBook } from './scramble-alias';

const stored: Record<string, unknown> = {};
const listeners = new Set<(c: Record<string, { newValue?: unknown }>) => void>();
vi.stubGlobal('browser', {
    storage: { local: {
        get: async (k: string) => ({ [k]: stored[k] }),
        onChanged: { addListener: (f: never) => listeners.add(f), removeListener: (f: never) => listeners.delete(f) },
    } },
});
const setSetting = (v: 'on' | 'off') => { stored.chzzkScramble = v; for (const f of [...listeners]) f({ chzzkScramble: { newValue: v } }); };
const flush = () => new Promise(r => setTimeout(r, 0));

const A = 'a'.repeat(32), B = 'b'.repeat(32), CHANNEL = 'c'.repeat(32);
const FAN = 'https://ssl.pstatic.net/static/nng/glive/badge/fan_01.png';
const SUB = 'https://nng-phinf.pstatic.net/glive/subscription/badge/x/1/18.png';

/** 2026-12-24 라이브에서 본 구조 */
function row(uid: string, nick: string, { badges = [FAN, SUB], kinds = [] as string[], attrs = true } = {}) {
    const el = document.createElement('div');
    el.className = '_item_1li40_7';
    el.innerHTML = `<div class="_container_jbnq0_1"><div class="_chatting_message_jbnq0_21"><button type="button" class="_nickname_jbnq0_33" aria-haspopup="true"><span class="_container_a6uv5_2"><span class="_wrapper_a6uv5_31">${
        badges.map(b => `<span class="_icon_a6uv5_15"><span class="_container_14814_2"><img src="${b}"></span></span>`).join('')
    }</span><span class="_nickname_a6uv5_43"><span class="_ellipsis_1rqx1_6"><span class="_text_1rqx1_2">${nick}</span></span></span></span></button><span class="_text_jbnq0_1">안녕</span></div></div>`;
    if (attrs) mark(el, uid, badges, kinds);
    return el;
}
function mark(el: Element, uid: string, badges: string[] = [FAN, SUB], kinds: string[] = []) {
    el.setAttribute(CHAT_ATTR.KEY, `${uid}_1700000000000_x`);
    el.setAttribute(CHAT_ATTR.BADGES, JSON.stringify(badges));
    el.setAttribute(CHAT_ATTR.KINDS, JSON.stringify(kinds));
}
const aliasIn = (el: Element) => el.querySelector(`[${ALIAS_ATTR}]`)?.getAttribute(ALIAS_ATTR) ?? null;
const untouched = (el: Element) => !el.querySelector(`[${ALIAS_ATTR}], [${HIDE_ATTR}]`);

describe('가명', () => {
    it('단어는 200개씩이고 겹치지 않는다', () => {
        expect(new Set(ADJECTIVES).size).toBe(200);
        expect(new Set(ANIMALS).size).toBe(200);
        expect([ADJECTIVES.length, ANIMALS.length]).toEqual([200, 200]);
    });
    it('목록이 바뀌면 모두의 가명이 바뀐다. 출시 뒤에는 이 값이 달라지면 안 된다', () => {
        expect([A, B, CHANNEL].map(id => createAliasBook()(id).name)).toMatchInlineSnapshot(`
          [
            "신중한 올빼미",
            "말랑한 임팔라",
            "소심한 주머니쥐",
          ]
        `);
    });
    it('1,000명 중 겹쳐서 다음 후보를 받는 사람은 3% 아래', () => {
        const ids = Array.from({ length: 1000 }, (_, i) => (i * 7919).toString(16).padStart(32, '0'));
        const book = createAliasBook();
        const moved = ids.filter(id => book(id).name !== createAliasBook()(id).name).length;
        expect(moved).toBeLessThan(30);
    });
    it('같은 사람은 페이지가 달라도 같은 가명, 같은 색', () => {
        expect(createAliasBook()(A)).toEqual(createAliasBook()(A));
    });
    it('한 페이지에서 두 사람의 가명이 겹치지 않는다', () => {
        const aliasOf = createAliasBook();
        const names = Array.from({ length: 5000 }, (_, i) => aliasOf(i.toString(16).padStart(32, '0')).name);
        expect(new Set(names).size).toBe(5000);
    });
});

describe('scrambleRow', () => {
    it('닉네임이 바뀌어도 ID가 같으면 같은 가명이고, 배지는 모두 숨긴다', () => {
        const aliasOf = createAliasBook();
        const first = row(A, '첫이름'), renamed = row(A, '새이름'), other = row(B, '첫이름');
        for (const r of [first, renamed, other]) expect(scrambleRow(r, aliasOf, CHANNEL)).toBe(true);
        expect(aliasIn(first)).toBe(aliasIn(renamed));
        expect(aliasIn(first)).not.toBe(aliasIn(other));
        for (const img of first.querySelectorAll('img')) expect(img.closest(`[${HIDE_ATTR}]`)).not.toBeNull();
        expect(first.querySelector(`[${HIDE_ATTR}]`)!.textContent).toBe('');
        // 배지가 여럿이어도 빈 상자의 여백이 남지 않게 상자째 숨긴다
        expect(first.querySelector('._wrapper_a6uv5_31')!.hasAttribute(HIDE_ATTR)).toBe(true);
    });

    it('필터는 실제 닉네임과 배지를 그대로 읽는다', () => {
        const r = row(A, '실제이름');
        scrambleRow(r, createAliasBook(), CHANNEL);
        const wrapper = document.createElement('div');
        wrapper.id = 'tbc-chzzk-chat-list-wrapper';
        wrapper.append(r);
        const chat = new ChzzkAdapter().extract(r)!;
        expect(chat.nickName).toBe('실제이름');
        expect(chat.badges).toEqual(expect.arrayContaining([FAN, SUB]));
    });

    it('인증 마크도 숨긴다', () => {
        const r = row(A, '파트너', { badges: [] });
        r.querySelector('._nickname_a6uv5_43')!.insertAdjacentHTML('beforeend', '<i class="mark is_partner"><span class="blind">인증 마크</span></i>');
        expect(scrambleRow(r, createAliasBook(), CHANNEL)).toBe(true);
        expect(r.querySelector('i')!.hasAttribute(HIDE_ATTR)).toBe(true);
    });

    it.each([
        ['닉네임 선택자가 안 맞음', () => { const r = row(A, 'x'); r.querySelector('._text_1rqx1_2')!.className = 'zz'; return r; }],
        ['배지가 있다는데 못 찾음', () => { const r = row(A, 'x'); r.querySelectorAll('img').forEach(i => i.remove()); return r; }],
        ['작성자 ID가 없음', () => { const r = row(A, 'x'); r.setAttribute(CHAT_ATTR.KEY, 'anonymous_1_x'); return r; }],
        ['스트리머 (채널 ID)', () => row(CHANNEL, 'x')],
        ['스트리머 (배지)', () => row(A, 'x', { badges: ['https://ssl.pstatic.net/static/nng/glive/icon/streamer.png'] })],
        ['후원 카드', () => row(A, 'x', { kinds: ['donation'] })],
        ['구독 카드', () => row(A, 'x', { kinds: ['subscription'] })],
    ])('원본 그대로 둔다: %s', (_, make) => {
        const r = make(), before = r.outerHTML;
        expect(scrambleRow(r, createAliasBook(), CHANNEL)).toBe(false);
        expect(r.outerHTML).toBe(before);
    });
});

describe('setupScramble', () => {
    let stop: ((d: boolean) => void) | undefined;
    beforeEach(() => { delete stored.chzzkScramble; document.body.innerHTML = '<div id="list"></div><div id="tbc-clone__chzzkui"></div>'; });
    afterEach(() => { stop?.(true); stop = undefined; listeners.clear(); });
    const list = () => document.getElementById('list')!;

    it('켜지 않으면 아무것도 바꾸지 않는다', async () => {
        list().append(row(A, 'x'));
        stop = setupScramble(() => CHANNEL);
        await flush();
        expect(untouched(document.body)).toBe(true);
        expect(document.documentElement.hasAttribute(SCRAMBLE_ATTR)).toBe(false);
    });

    it('켜면 있던 채팅과 새 채팅에 달고, 끄면 흔적 없이 되돌린다', async () => {
        const old = row(A, 'x');
        const before = old.outerHTML;
        list().append(old);
        stop = setupScramble(() => CHANNEL);
        await flush();
        setSetting('on');
        expect(aliasIn(old)).not.toBeNull();

        const fresh = row(A, 'x', { attrs: false });
        list().append(fresh);
        mark(fresh, A);
        await flush();
        expect(aliasIn(fresh)).toBe(aliasIn(old));

        setSetting('off');
        expect(untouched(document.body)).toBe(true);
        expect(document.documentElement.hasAttribute(SCRAMBLE_ATTR)).toBe(false);
        expect(old.outerHTML.replace(' style=""', '')).toBe(before);
    });

    it('수집 창의 채팅은 건드리지 않는다', async () => {
        const copy = row(A, 'x');
        document.getElementById('tbc-clone__chzzkui')!.append(copy);
        stored.chzzkScramble = 'on';
        stop = setupScramble(() => CHANNEL);
        await flush();
        expect(untouched(copy)).toBe(true);
    });

    it('확장과 끊기면 원본으로 되돌리고, 새 스크립트에 넘길 때는 그대로 둔다', async () => {
        const r = row(A, 'x');
        list().append(r);
        stored.chzzkScramble = 'on';
        setupScramble(() => CHANNEL)(false);
        stop = setupScramble(() => CHANNEL);
        await flush();
        expect(aliasIn(r)).not.toBeNull();
        stop(false);
        expect(aliasIn(r)).not.toBeNull();
        const again = setupScramble(() => CHANNEL);
        await flush();
        again(true);
        expect(untouched(r)).toBe(true);
    });
});
