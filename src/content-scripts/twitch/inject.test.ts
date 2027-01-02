// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { CHAT_ATTR, TBC_CHAT_PASSED_ACTION, TBC_SCREEN_CHATS_REQUEST, TBC_SOCKET_CHAT_ACTION, type TbcChatPassedMessage } from '@/interfaces/chat-attributes';
import { CHANNEL_OFF_CLASS } from '../base/channel-off-flag';
import { getPlatformConfig } from '@/platform/host-selectors';

vi.stubGlobal('browser', fakeBrowser);

// 트위치 페이지에서 원본 줄을 넘기는 순서와 채널. 채팅 줄의 React 값은 선택자 목록(bundled-selectors.json)의 경로대로 만든다
let sent: (TbcChatPassedMessage & { kind?: string; videoNo?: string })[] = [];
const chats = () => sent.filter(m => m.action === TBC_CHAT_PASSED_ACTION);
const flush = () => new Promise(r => setTimeout(r, 0));
const ask = (data: object) => window.dispatchEvent(new MessageEvent('message', { data, source: window, origin: location.origin }));
/** 주소를 옮기고, 배경이 보내는 이동 알림을 받은 것으로 한다. 채팅방을 다시 찾을 때(0.1초 간격)까지 기다린다 */
const go = async (path: string) => {
    history.pushState({}, '', path);
    ask({ action: 'tbc-historyUpdated' });
    await new Promise(r => setTimeout(r, 150));
};
const setPath = (o: Record<string, unknown>, path: string, v: unknown) => {
    const ks = path.split('.'), last = ks.pop()!;
    ks.reduce((a, k) => (a[k] ??= {}) as Record<string, unknown>, o)[last] = v;
};
const room = (vod = false) => document.querySelector(vod ? '#vod' : '#live')!;
function row(id: string, channel: string, { vod = false, video = '' } = {}) {
    const paths = getPlatformConfig('twitch').reactPropsPaths![vod ? 'vod' : 'live']! as unknown as Record<string, string>;
    const props: Record<string, unknown> = {};
    setPath(props, paths.messageId, id);
    setPath(props, vod ? paths.channelId : paths.channelLogin, channel);
    setPath(props, paths.badges, { subscriber: '12' });
    const el = document.createElement('div') as unknown as HTMLElement & Record<string, unknown>;
    el.innerHTML = `<span>${id}</span>`;
    el.__reactProps$t = props;
    el.__reactFiber$t = { memoizedProps: null, return: { memoizedProps: { data: { video: { id: video, owner: { login: 'Owner' } } } } } };
    return el;
}
describe('트위치 원본 줄 넘기기', () => {
    beforeAll(async () => {
        history.pushState({}, '', '/aaa');
        document.body.innerHTML = '<div class="chat-room__content"><div class="chat-list--default"><div class="scrollable-area"><div id="live"></div></div></div></div>'
            + '<div class="video-chat__message-list-wrapper"><div id="vod"></div></div>';
        room().append(row('old1', 'aaa'), row('old2', 'aaa'));
        window.postMessage = ((m: never) => { sent.push(m); }) as typeof window.postMessage;
        await import('./inject');
        await vi.waitFor(() => expect(chats()).toHaveLength(2));
    });
    beforeEach(async () => {
        document.documentElement.classList.remove(CHANNEL_OFF_CLASS);
        await flush();
    });

    it('이미 그려져 있던 줄은 처음부터 있던 것으로 적고, 순서와 채널을 함께 넘긴다', () => {
        expect(chats().map(m => [m.key, m.prevKey, m.channel, m.initial, m.time])).toEqual([['old1', null, 'aaa', true, 0], ['old2', 'old1', 'aaa', true, 0]]);
        expect(chats()[0].html).toContain(`${CHAT_ATTR.FROM}="aaa"`);
        expect(chats()[0].html).toContain(`${CHAT_ATTR.CHANNEL}="aaa"`);
        expect(chats()[0].html).toContain('subscriber/12');
    });
    it('새 줄은 앞줄에 이어 넘기고, 이미 넘긴 줄의 안쪽이 바뀌어도 다시 넘기지 않는다', async () => {
        sent = [];
        room().append(row('n1', 'aaa'));
        await flush();
        room().lastElementChild!.append(document.createElement('b'));
        await flush();
        expect(chats().map(m => [m.key, m.prevKey, m.initial])).toEqual([['n1', 'old2', undefined]]);
    });
    it('채팅이 아닌 요소에는 아무것도 붙이지 않는다', () => {
        for (let el: Element | null = room(); el && el !== document.body; el = el.parentElement)
            expect(el.getAttributeNames().filter(a => a.startsWith('data-tbc'))).toEqual([]);
    });
    it('옮긴 뒤 다시 달라고 하면 화면에 남은 앞 채널의 줄은 앞 채널로, 늦게 그려진 줄도 앞 채널로 넘긴다', async () => {
        await go('/bbb');
        sent = [];
        ask({ action: TBC_SCREEN_CHATS_REQUEST });
        expect(chats().map(m => [m.key, m.channel])).toEqual([['old1', 'aaa'], ['old2', 'aaa'], ['n1', 'aaa']]);
        sent = [];
        room().append(row('late', 'aaa'), row('b1', 'bbb'));
        await flush();
        expect(chats().map(m => [m.key, m.channel])).toContainEqual(['late', 'aaa']);
        expect(chats().map(m => [m.key, m.channel])).toContainEqual(['b1', 'bbb']);
    });
    it('꺼진 채널에서는 붙이지도 넘기지도 않는다', async () => {
        document.documentElement.classList.add(CHANNEL_OFF_CLASS);
        sent = [];
        const el = row('off', 'bbb');
        room().append(el);
        await flush();
        ask({ action: TBC_SCREEN_CHATS_REQUEST });
        expect(sent).toEqual([]);
        expect(el.hasAttribute(CHAT_ATTR.KEY)).toBe(false);
        el.remove();
    });
    it('주소만 다시보기로 바뀐 때 그려진 라이브 줄도 라이브로 읽는다', async () => {
        history.pushState({}, '', '/videos/11');
        sent = [];
        room().append(row('edge', 'bbb'));
        await flush();
        expect(chats().map(m => [m.key, m.channel])).toEqual([['edge', 'bbb']]);
    });
    it('다시보기의 영상 정보를 첫 채팅보다 먼저 알린다', async () => {
        room().replaceChildren();
        await go('/videos/11');
        sent = [];
        room(true).append(row('v1', '99', { vod: true, video: '11' }));
        await vi.waitFor(() => expect(chats().length).toBeGreaterThan(0));
        expect(sent[0]).toMatchObject({ action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-info', videoNo: 'videos/11', channelId: 'owner' });
        expect(chats()[0]).toMatchObject({ key: 'v1', channel: 'videos/11' });
        expect(chats()[0].html).toContain(`${CHAT_ATTR.CHANNEL_ID}="99"`);
    });
});
