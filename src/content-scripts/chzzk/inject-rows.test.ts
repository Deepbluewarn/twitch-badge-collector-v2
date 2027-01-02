// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import { CHAT_ATTR, TBC_CHAT_PASSED_ACTION, TBC_SCREEN_CHATS_REQUEST, type TbcChatPassedMessage } from '@/interfaces/chat-attributes';

vi.stubGlobal('browser', fakeBrowser);

// 치지직 페이지에서 원본 줄을 넘기는 순서, 채널, 시각. 가려진 줄은 inject-status.test.ts
const A = 'a'.repeat(32), B = 'b'.repeat(32);
let sent: TbcChatPassedMessage[] = [];
const flush = () => new Promise(r => setTimeout(r, 0));
const ask = (data: object) => window.dispatchEvent(new MessageEvent('message', { data, source: window }));
const go = async (path: string) => {
    history.pushState({}, '', path);
    ask({ type: 'TBC_ON_HISTORY_STATE_UPDATED' });
    await new Promise(r => setTimeout(r, 150));
};
function row(key: string, channel = A, replay = false) {
    const el = document.createElement('div') as unknown as HTMLElement & Record<string, unknown>;
    el.innerHTML = '<span class="_text_1">글</span>';
    el.__reactProps$t = { children: { props: { isReplayChat: replay, chatMessage: {
        key, time: 1000, playerMessageTime: 77, type: 1, status: 'NORMAL', originalContent: '글', profile: {}, displayBadgeList: [{ imageSource: 'https://x/b.png' }],
        extras: { emojis: {}, streamingChannelId: channel },
    } } } };
    return el;
}
const list = () => document.querySelector('._wrapper_1')!;

describe('치지직 원본 줄 넘기기', () => {
    beforeAll(async () => {
        history.pushState({}, '', `/live/${A}`);
        document.body.innerHTML = '<aside id="aside-chatting"><div class="_wrapper_1"><div class="_list_bottom_1"></div></div></aside>';
        list().append(row('u1_1_r'), row('u2_2_r'));
        window.postMessage = ((m: TbcChatPassedMessage) => { if (m?.action === TBC_CHAT_PASSED_ACTION) sent.push(m); }) as typeof window.postMessage;
        await import('./inject');
        await vi.waitFor(() => expect(sent).toHaveLength(2));
    });
    beforeEach(flush);

    it('이미 그려져 있던 줄은 처음부터 있던 것으로 적고, 순서와 채널과 배지를 함께 넘긴다', () => {
        expect(sent.map(m => [m.key, m.prevKey, m.channel, m.initial, m.time])).toEqual([['u1_1_r', null, A, true, 1000], ['u2_2_r', 'u1_1_r', A, true, 1000]]);
        for (const part of [`${CHAT_ATTR.FROM}="${A}"`, `${CHAT_ATTR.TIME}="1000"`, 'https://x/b.png', CHAT_ATTR.KINDS]) expect(sent[0].html).toContain(part);
        expect(sent[0].html).not.toContain(CHAT_ATTR.REPLAY_CHAT);
        expect(list().getAttributeNames().filter(a => a.startsWith('data-tbc'))).toEqual([]);
    });
    it('옮긴 뒤 다시 달라고 하면 화면에 남은 앞 채널의 줄은 앞 채널로 넘긴다', async () => {
        await go(`/live/${B}`);
        sent = [];
        ask({ action: TBC_SCREEN_CHATS_REQUEST });
        list().append(row('u3_3_r', B));
        await flush();
        expect(sent.map(m => [m.key, m.channel, m.initial])).toEqual([['u1_1_r', A, true], ['u2_2_r', A, true], ['u3_3_r', B, undefined]]);
    });
    it('같은 요소에 다른 채팅이 그려지면 앞 채팅의 채널을 물려받지 않는다', async () => {
        const el = list().children[1] as unknown as Record<string, unknown>;
        el.__reactProps$t = row('u4_4_r', B).__reactProps$t;
        sent = [];
        ask({ action: TBC_SCREEN_CHATS_REQUEST });
        expect(sent[0]).toMatchObject({ key: 'u4_4_r', channel: B });
    });
    it('다시보기 줄은 영상 안의 시각과 다시보기 표시를 적는다. 방금 떠난 방송의 다시보기여도 채널은 영상 번호다', async () => {
        document.body.innerHTML = '<aside id="vod-aside"><div class="_list_1"><div class="_list_bottom_1"></div></div></aside>';
        await go('/video/123');
        sent = [];
        document.querySelector('._list_1')!.append(row('u5_5', B, true));
        await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));
        expect(sent[0]).toMatchObject({ key: 'u5_5', time: 77, channel: '123' });
        expect(sent[0].html).toContain(`${CHAT_ATTR.REPLAY_CHAT}="true"`);
    });
});
