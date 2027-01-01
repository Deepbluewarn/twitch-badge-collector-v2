// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { CHAT_SIDE_ATTR } from './chat-side';
import { CHAT_RESIZE_KEY, CHAT_WIDTH_ATTR, CHAT_WIDTH_KEY, CHAT_WIDTH_VAR, HANDLE_ID, applyChatWidth, clampChatWidth, setupChatWidth } from './chat-width';

vi.stubGlobal('browser', fakeBrowser);

const root = document.documentElement;
const shown = () => root.style.getPropertyValue(CHAT_WIDTH_VAR);
const stored = async () => (await fakeBrowser.storage.local.get(CHAT_WIDTH_KEY))[CHAT_WIDTH_KEY];
const handle = () => document.getElementById(HANDLE_ID)!;
const flush = () => new Promise(r => setTimeout(r, 0));
const fire = (type: string, clientX = 0) => {
    const e = new MouseEvent(type, { bubbles: true, button: 0, clientX });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    handle().dispatchEvent(e);
};
function addAside(id = 'aside-chatting', width = 353) {
    const el = document.createElement('aside');
    el.id = id;
    el.getBoundingClientRect = () => ({ width }) as DOMRect;
    document.body.append(el);
    return el;
}

describe('clampChatWidth', () => {
    it('기본 폭 이하이거나 가까우면 기본 폭(null)', () => {
        expect(clampChatWidth(200, 1600)).toBeNull();
        expect(clampChatWidth(360, 1600)).toBeNull();
        expect(clampChatWidth(NaN, 1600)).toBeNull();
    });
    it('창의 절반을 넘지 않는다', () => {
        expect(clampChatWidth(500, 1600)).toBe(500);
        expect(clampChatWidth(1200, 1600)).toBe(800);
        expect(clampChatWidth(600, 700)).toBeNull();
    });
});

describe('applyChatWidth', () => {
    it.each([undefined, null, '500', NaN, Infinity, 0, -10, {}])('읽을 수 없는 값(%o)이면 흔적을 남기지 않는다', raw => {
        applyChatWidth(500);
        applyChatWidth(raw);
        expect(shown()).toBe('');
        expect(root.hasAttribute(CHAT_WIDTH_ATTR)).toBe(false);
    });
});

describe('setupChatWidth', () => {
    let stop: ((d: boolean) => void) | undefined;
    /** 설정을 켠 사용자의 페이지. 설정을 읽은 뒤까지 기다린다 */
    const start = async () => { stop = setupChatWidth(); await flush(); };
    beforeEach(async () => {
        fakeBrowser.reset();
        await fakeBrowser.storage.local.set({ [CHAT_RESIZE_KEY]: 'on' });
        document.body.innerHTML = '';
        root.removeAttribute(CHAT_SIDE_ATTR);
        applyChatWidth(null);
        Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true });
    });
    afterEach(() => { stop?.(true); stop = undefined; vi.useRealTimers(); });

    it('왼쪽으로 끌면 넓어지고, 놓을 때 저장한다', async () => {
        addAside();
        await start();
        fire('pointerdown', 1247);
        fire('pointermove', 1100);
        expect(shown()).toBe('500px');
        expect(await stored()).toBeUndefined();
        fire('pointerup', 1100);
        await flush();
        expect(await stored()).toBe(500);
        fire('pointermove', 900);
        expect(shown()).toBe('500px');
    });
    it('채팅창이 왼쪽이면 오른쪽으로 끌 때 넓어진다', async () => {
        addAside();
        root.setAttribute(CHAT_SIDE_ATTR, 'left');
        await start();
        fire('pointerdown', 353);
        fire('pointermove', 453);
        expect(shown()).toBe('453px');
    });
    it('누르기만 하면 저장하지 않는다', async () => {
        addAside();
        await start();
        fire('pointerdown', 1247);
        fire('pointermove', 1247);
        fire('pointerup', 1247);
        await flush();
        expect(await stored()).toBeUndefined();
    });
    it('두 번 누르면 기본 폭으로 돌아가고 저장한 값도 지운다', async () => {
        await fakeBrowser.storage.local.set({ [CHAT_WIDTH_KEY]: 600 });
        addAside();
        await start();
        expect(shown()).toBe('600px');
        fire('dblclick');
        await flush();
        expect(shown()).toBe('');
        expect(await stored()).toBeUndefined();
    });
    it('다른 탭에서 바꾼 폭을 따라간다', async () => {
        addAside();
        await start();
        await fakeBrowser.storage.local.set({ [CHAT_WIDTH_KEY]: 450 });
        await flush();
        expect(shown()).toBe('450px');
    });
    it('채팅창이 새로 만들어지면 옮겨 붙고, 끄던 폭은 저장한다', async () => {
        vi.useFakeTimers();
        const old = addAside();
        stop = setupChatWidth();
        await vi.advanceTimersByTimeAsync(0);
        fire('pointerdown', 1247);
        fire('pointermove', 1100);
        old.remove();
        const next = addAside('vod-aside');
        await vi.advanceTimersByTimeAsync(1000);
        expect(handle().parentElement).toBe(next);
        expect(document.querySelectorAll(`#${HANDLE_ID}`)).toHaveLength(1);
        expect(await stored()).toBe(500);
    });
    it('기본은 비활성화다. 손잡이도 없고 저장한 폭도 적용하지 않는다', async () => {
        fakeBrowser.reset();
        await fakeBrowser.storage.local.set({ [CHAT_WIDTH_KEY]: 600 });
        addAside();
        await start();
        expect(handle()).toBeNull();
        expect(shown()).toBe('');
    });
    it('보는 중에 비활성화하면 기본 폭으로 돌아가고, 다시 활성화하면 저장한 폭이 돌아온다', async () => {
        addAside();
        await start();
        fire('pointerdown', 1247);
        fire('pointermove', 1100);
        fire('pointerup', 1100);
        await fakeBrowser.storage.local.set({ [CHAT_RESIZE_KEY]: 'off' });
        await flush();
        expect(handle()).toBeNull();
        expect(shown()).toBe('');
        expect(await stored()).toBe(500);
        await fakeBrowser.storage.local.set({ [CHAT_RESIZE_KEY]: 'on' });
        await flush();
        expect(handle()).not.toBeNull();
        expect(shown()).toBe('500px');
    });
    it('끄는 도중에 비활성화하면 그때까지의 폭을 저장한다', async () => {
        addAside();
        await start();
        fire('pointerdown', 1247);
        fire('pointermove', 1100);
        await fakeBrowser.storage.local.set({ [CHAT_RESIZE_KEY]: 'off' });
        await flush();
        expect(shown()).toBe('');
        expect(await stored()).toBe(500);
    });
    it('새 스크립트에 넘길 때는 폭을 두고, 연결이 끊기면 되돌린다. 손잡이는 둘 다 걷는다', () => {
        addAside();
        applyChatWidth(500);
        setupChatWidth()(false);
        expect(shown()).toBe('500px');
        expect(handle()).toBeNull();
        setupChatWidth()(true);
        expect(shown()).toBe('');
    });
});
