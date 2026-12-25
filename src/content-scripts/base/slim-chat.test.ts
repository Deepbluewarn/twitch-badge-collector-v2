// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHANNEL_OFF_CLASS } from './channel-off-flag';
import { CARDS_BAR_ID, INPUT_BAR_ID, STYLE_ID, setupSlimChat, type SlimChatHost } from './slim-chat';

const stored: Record<string, unknown> = {};
const listeners = new Set<(c: Record<string, { newValue?: unknown }>) => void>();
const NAMES: Record<string, string> = { slimChatInput: '채팅 입력', slimChatPrediction: '승부예측', slimChatMission: '미션', slimChatFever: '피버타임' };
vi.stubGlobal('browser', {
    i18n: { getMessage: (k: string) => NAMES[k] },
    storage: {
        local: {
            get: async (keys: string[]) => Object.fromEntries(keys.map(k => [k, stored[k]])),
            set: async (o: object) => { Object.assign(stored, o); },
            onChanged: { addListener: (f: never) => listeners.add(f), removeListener: (f: never) => listeners.delete(f) },
        },
    },
});
const change = (newValue: unknown) => listeners.forEach(f => f({ slimChat: { newValue } }));
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
const css = () => el(STYLE_ID)?.textContent ?? '';
// happy-dom의 :has 지원에 기대지 않게 단순한 선택자를 넘긴다. 기본 선택자는 실제 치지직에서 확인한다
const colors = { line: '--line', text: '--text', hoverText: '--hover-text', hoverBg: '--hover-bg', focus: '--focus' };
const HOST: SlimChatHost = {
    panel: '#aside-chatting', list: '#chat', inputArea: '#area', ranking: '#rank', colors,
    inputPopup: '[role="dialog"]',
    cards: {
        box: '#aside-chatting > * > [class*="_fixed_"]',
        entries: '#aside-chatting > * > [class*="_fixed_"] > *',
        items: [
            { label: 'slimChatPrediction', selector: '#aside-chatting > * > [class*="_fixed_"] > .vs' },
            { label: 'slimChatMission', selector: '#aside-chatting > * > [class*="_fixed_"] > .mission', count: 'button' },
            { label: 'slimChatFever', selector: '#aside-chatting > .fever' },
        ],
    },
};
const VS = '<div class="vs"></div>';
const MISSION = '<div class="mission"><button class="_mission_button_1">진행 중인 미션 2</button></div>';
const PINNED = '<div class="pinned"></div>';
const cards = (html: string) => { document.querySelector('._fixed_1')!.innerHTML = html; };

let stop: ((disconnected: boolean) => void) | undefined;
async function start(on = true, host = HOST) {
    if (on) stored.slimChat = 'on';
    stop = setupSlimChat(host);
    await vi.advanceTimersByTimeAsync(0);
}
beforeEach(() => {
    vi.useFakeTimers();
    for (const k of Object.keys(stored)) delete stored[k];
    document.documentElement.className = '';
    history.replaceState(null, '', '/live/a');
    document.body.innerHTML = `<aside id="aside-chatting"><div id="rank"></div><div id="chat" class="_container_1 _exist_fixed_message_1"><div class="_fixed_1"></div></div>
        <div id="area"><textarea></textarea><button id="power"></button></div></aside><input id="other">`;
});
afterEach(() => { stop?.(true); stop = undefined; vi.useRealTimers(); });

describe('채팅창 간소화', () => {
    it('기본은 화면을 그대로 둔다', async () => {
        await start(false);
        expect(el(STYLE_ID)).toBeNull();
        expect(el(INPUT_BAR_ID)).toBeNull();
    });

    it('켜면 입력창과 순위를 숨기고, 끄면 흔적 없이 돌아온다', async () => {
        await start(false);
        const before = document.body.innerHTML;
        change('on');
        expect(css()).toContain('#rank');
        expect(css()).toContain('opacity: 0');
        expect(el(INPUT_BAR_ID)!.textContent).toBe('채팅 입력');
        change('off');
        expect(document.body.innerHTML).toBe(before);
        expect(el(STYLE_ID)).toBeNull();
    });

    it('입력창은 자동 클릭 확장이 숨은 버튼으로 보지 않는 방식으로만 숨기고, 버튼은 눌린다', async () => {
        await start();
        const rules = css().split('\n').filter(l => l.includes('#area')).join('\n');
        expect(rules).not.toMatch(/display|visibility|clip|transform|height/);
        const clicked = vi.fn();
        el('power')!.addEventListener('click', clicked);
        el('power')!.click();
        expect(clicked).toHaveBeenCalledOnce();
    });

    it('아래 바로 입력창을 여닫고 상태를 기억한다', async () => {
        await start();
        el(INPUT_BAR_ID)!.click();
        expect(css()).not.toContain('opacity: 0');
        expect(el(INPUT_BAR_ID)!.getAttribute('aria-expanded')).toBe('true');
        stop!(true);
        await start();
        expect(css()).not.toContain('opacity: 0');
        el(INPUT_BAR_ID)!.click();
        expect(css()).toContain('opacity: 0');
    });

    it('카드가 있을 때만 위 바를 보이고 종류와 개수를 쓴다', async () => {
        await start();
        expect(el(CARDS_BAR_ID)).toBeNull();
        cards(VS + MISSION);
        vi.advanceTimersByTime(1000);
        expect(el(CARDS_BAR_ID)!.textContent).toBe('승부예측, 미션 2');
        cards(MISSION);
        vi.advanceTimersByTime(1000);
        expect(el(CARDS_BAR_ID)!.textContent).toBe('미션 2');
        cards('');
        vi.advanceTimersByTime(1000);
        expect(el(CARDS_BAR_ID)).toBeNull();
    });

    it('고정 메시지만 있으면 바가 없고, 카드와 함께 있어도 고정 영역은 숨기지 않는다', async () => {
        const wholeArea = /_fixed_"\]\) \{ display: none/;
        await start();
        cards(PINNED);
        vi.advanceTimersByTime(1000);
        expect(el(CARDS_BAR_ID)).toBeNull();
        expect(css()).not.toMatch(wholeArea);
        cards(PINNED + VS);
        vi.advanceTimersByTime(1000);
        expect(el(CARDS_BAR_ID)!.textContent).toBe('승부예측');
        // 접는 규칙이 카드만 집고 고정 메시지나 고정 영역은 집지 않는다
        const hidden = css().split('\n').filter(l => l.includes('.vs')).map(l => l.slice(l.indexOf(':is(') + 4, l.indexOf(') {')));
        expect(hidden.flatMap(s => [...document.querySelectorAll(s)]).map(e => e.className)).toEqual(['vs']);
        expect(css()).not.toMatch(wholeArea);
        cards(VS);
        vi.advanceTimersByTime(1000);
        expect(css()).toMatch(wholeArea);
    });

    const foldedVs = /\.vs\) \{ display: none/;
    it('카드는 펼칠 수 있고 다른 방송에 가면 다시 접힌다', async () => {
        cards(VS);
        await start();
        el(CARDS_BAR_ID)!.click();
        expect(css()).not.toMatch(foldedVs);
        vi.advanceTimersByTime(3000);
        expect(css()).not.toMatch(foldedVs);
        history.replaceState(null, '', '/live/b');
        vi.advanceTimersByTime(1000);
        expect(css()).toMatch(foldedVs);
        expect(el(CARDS_BAR_ID)!.getAttribute('aria-expanded')).toBe('false');
    });

    it('접힌 입력창에는 포커스가 머물지 않고, 펼치면 들어간다', async () => {
        await start();
        const input = document.querySelector('textarea')!;
        input.focus();
        expect(document.activeElement).not.toBe(input);
        el('other')!.focus();
        expect(document.activeElement).toBe(el('other'));
        el(INPUT_BAR_ID)!.click();
        input.focus();
        expect(document.activeElement).toBe(input);
    });

    it('치지직이 사이드바를 새로 그리면 바를 다시 붙인다', async () => {
        await start();
        document.querySelector('aside')!.outerHTML = '<aside id="aside-chatting"><div id="area"></div></aside>';
        expect(el(INPUT_BAR_ID)).toBeNull();
        vi.advanceTimersByTime(1000);
        expect(el(INPUT_BAR_ID)).not.toBeNull();
    });

    it('이 채널에서 끄면 원래대로 돌아온다', async () => {
        await start();
        document.documentElement.classList.add(CHANNEL_OFF_CLASS);
        expect(css()).toContain(`html:not(.${CHANNEL_OFF_CLASS})`);
        vi.advanceTimersByTime(1000);
        expect(el(INPUT_BAR_ID)).toBeNull();
        document.documentElement.classList.remove(CHANNEL_OFF_CLASS);
        vi.advanceTimersByTime(1000);
        expect(el(INPUT_BAR_ID)).not.toBeNull();
    });

    it('업데이트로 새 스크립트가 넘겨받으면 바가 하나이고 눌린다', async () => {
        await start();
        stop!(false);
        expect(el(INPUT_BAR_ID)).not.toBeNull();
        await start();
        expect(document.querySelectorAll(`#${INPUT_BAR_ID}`)).toHaveLength(1);
        el(INPUT_BAR_ID)!.click();
        expect(css()).not.toContain('opacity: 0');
        stop!(true);
        expect(el(INPUT_BAR_ID)).toBeNull();
        expect(el(STYLE_ID)).toBeNull();
        expect(listeners.size).toBe(0);
    });

    it('카드를 정하지 않은 플랫폼은 입력창과 순위만 접는다', async () => {
        cards(VS + MISSION);
        await start(true, { ...HOST, cards: undefined });
        expect(el(INPUT_BAR_ID)).not.toBeNull();
        expect(css()).toContain('#rank');
        expect(el(CARDS_BAR_ID)).toBeNull();
        expect(css()).not.toMatch(/undefined|\.vs|_fixed_/);
    });

    it('색은 호스트 변수로만 쓴다', async () => {
        await start();
        expect(css()).toContain('var(--line, transparent)');
        expect(css()).not.toMatch(/#[0-9a-f]{3,8}\b(?=[;, )])|rgba?\(/i);
    });

    it('고정 영역 밖의 카드(피버타임)도 같은 바로 접고 편다', async () => {
        document.getElementById('chat')!.insertAdjacentHTML('beforebegin', '<div class="fever"></div>');
        cards(PINNED);
        await start();
        expect(el(CARDS_BAR_ID)!.textContent).toBe('피버타임');
        expect(css()).toMatch(/\.fever\) \{ display: none/);
        el(CARDS_BAR_ID)!.click();
        expect(css()).toMatch(/\.fever\) \{ order: 1;/);
    });

    it('채팅 뒤에 있는 것은 채팅 위로 올라오지 않는다', async () => {
        await start();
        expect(css()).toMatch(/:is\(#chat\) ~ :not\(\.tbc-slim-bar\) \{ order: 1; \}/);
    });

    it('입력 영역에 창이 뜨면 접혀 있어도 보이고, 그 안에 포커스가 들어간다', async () => {
        await start();
        const rules = css().split('\n').filter(l => l.includes('opacity: 0') || l.includes('* { pointer-events'));
        expect(rules).toHaveLength(2);
        rules.forEach(l => expect(l).toContain(':not(:has([role="dialog"]))'));
    });

    it('따로 뜨는 카드가 여럿이면 수를 세고, 접었을 때만 추가 규칙을 건다(트위치)', async () => {
        cards('<div class="ev"></div><div class="ev"></div>' + PINNED);
        const box = '#aside-chatting > * > [class*="_fixed_"]';
        await start(true, { ...HOST, cards: {
            box, entries: `${box} > *`, items: [{ label: 'slimChatMission', selector: `${box} > .ev` }],
            folded: [['.pinned', 'display: flex !important;']],
        } });
        expect(el(CARDS_BAR_ID)!.textContent).toBe('미션 2');
        expect(css()).toContain(':is(.pinned) { display: flex !important; }');
        el(CARDS_BAR_ID)!.click();
        expect(css()).not.toContain('.pinned');
    });
});
