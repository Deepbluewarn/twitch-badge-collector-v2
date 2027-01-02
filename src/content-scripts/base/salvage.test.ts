// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import { snapshotLeftoverChats, takeLeftoverChats } from './salvage';

const chat = (key: string, time: number, channel = 'ch1') =>
    `<div class="_item" data-tbc-chat-key="${key}" data-tbc-chat-time="${time}" data-tbc-chat-from="${channel}" title="채널"><span data-tbc-chat-key="inner">${key}</span></div>`;
const pane = (id: string, ...chats: string[]) =>
    `<div id="${id}"><div id="tbc-clone__chzzkui">${chats.join('')}</div></div>`;

describe('salvage — 업데이트 때 옛 창의 채팅 넘기기', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        snapshotLeftoverChats('chzzk', 'ch1');
        takeLeftoverChats('reset');
    });

    it('옛 창의 채팅을 최신 것부터 떠 두고, title은 빼서 내준다', () => {
        document.body.innerHTML = pane('chzzk-container', chat('b', 2), chat('a', 1));
        snapshotLeftoverChats('chzzk', 'ch1');
        const taken = takeLeftoverChats('ch1');
        expect(taken.map(c => [c.key, c.time])).toEqual([['b', 2], ['a', 1]]);
        expect(taken[0].html).not.toContain('title=');
    });

    it('오래된 것부터 담은 창(#31 이후)도 최신 것부터 내준다', () => {
        document.body.innerHTML = `<div id="chzzk-container"><div id="tbc-clone__chzzkui"><div data-tbc-oldest-first="">${chat('a', 1)}${chat('b', 2)}</div></div></div>`;
        snapshotLeftoverChats('chzzk', 'ch1');
        expect(takeLeftoverChats('ch1').map(c => c.key)).toEqual(['b', 'a']);
    });

    it('팝오버 창, 이미 숨긴(-stale) 2.23.0 창에서도 뜬다', () => {
        document.body.innerHTML = pane('tbc-floating-chzzk', chat('a', 1)) + pane('chzzk-container-stale', chat('b', 2));
        snapshotLeftoverChats('chzzk', 'ch1');
        expect(takeLeftoverChats('ch1').map(c => c.key)).toEqual(['a', 'b']);
    });

    it('원문으로 펴 둔 클린봇 채팅은 접힌 모양으로 넘긴다 (펴진 채로 남으면 설정을 바꿔도 접히지 않는다)', () => {
        document.body.innerHTML = pane('chzzk-container', `<div class="tbc-chat" data-tbc-chat-key="a" data-tbc-chat-time="1" data-tbc-chat-from="ch1"><span class="tbc-chat-text"><span data-tbc-cleanbot="">원문</span></span></div>`);
        snapshotLeftoverChats('chzzk', 'ch1');
        expect(takeLeftoverChats('ch1')[0].html).toMatch(/<details class="tbc-chat-cleanbot"><summary>.+<\/summary><i>원문<\/i><\/details>/);
    });

    it('걸린 수집 창 탭을 함께 넘기고 html에서는 뺀다', () => {
        document.body.innerHTML = pane('chzzk-container',
            chat('a', 1).replace('<div class="_item"', `<div class="_item" data-tbc-chat-tabs='["don"]'`), chat('b', 2));
        snapshotLeftoverChats('chzzk', 'ch1');
        const taken = takeLeftoverChats('ch1');
        expect(taken.map(c => c.tabs)).toEqual([['don'], undefined]);
        expect(taken[0].html).not.toContain('data-tbc-chat-tabs');
    });

    it('다른 탭이라 숨겨 그린 채팅도 넘기고, 숨김은 푼다', () => {
        document.body.innerHTML = pane('chzzk-container',
            chat('a', 1).replace('<div class="_item"', `<div class="_item" data-tbc-chat-tabs='["don"]' data-tbc-chat-tab-hidden=""`));
        snapshotLeftoverChats('chzzk', 'ch1');
        const [a] = takeLeftoverChats('ch1');
        expect(a.tabs).toEqual(['don']);
        expect(a.html).not.toContain('tab-hidden');
    });

    it('한 번만 내준다', () => {
        document.body.innerHTML = pane('chzzk-container', chat('a', 1));
        snapshotLeftoverChats('chzzk', 'ch1');
        expect(takeLeftoverChats('ch1')).toHaveLength(1);
        expect(takeLeftoverChats('ch1')).toHaveLength(0);
    });

    it('채널이 정해지기 전에는 남겨 두고, 다른 채널 채팅은 버린다', () => {
        document.body.innerHTML = pane('chzzk-container', chat('a', 1, 'other'), chat('b', 2));
        snapshotLeftoverChats('chzzk', 'ch1');
        expect(takeLeftoverChats(null)).toEqual([]);
        expect(takeLeftoverChats('ch1').map(c => c.key)).toEqual(['b']);
    });

    it('채널을 적지 않던 버전의 창에서 떠 온 채팅은 뜰 때 보던 채널 것으로 본다', () => {
        const old = chat('a', 1).replace(/ data-tbc-chat-from="[^"]*"/, '');
        for (const [now, keys] of [['ch1', ['a']], ['ch2', []]] as const) {
            document.body.innerHTML = pane('chzzk-container', old);
            snapshotLeftoverChats('chzzk', 'ch1');
            expect(takeLeftoverChats(now).map(c => c.key)).toEqual(keys);
            }
    });

    it('옛 창이 없으면 아무것도 없다', () => {
        snapshotLeftoverChats('chzzk', 'ch1');
        expect(takeLeftoverChats('ch1')).toEqual([]);
    });
});
