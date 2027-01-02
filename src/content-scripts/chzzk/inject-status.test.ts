// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from '@webext-core/fake-browser';
import { TBC_CHAT_PASSED_ACTION, type TbcChatPassedMessage } from '@/interfaces/chat-attributes';

vi.stubGlobal('browser', fakeBrowser);

// 치지직이 이미 그린 줄을 바꿀 때 무엇을 넘기는지. 이벤트와 React 값은 2027-01-02에 실제 코드에서 기록한 것이다:
// 나중에 가려지면 글자 값만 바뀌고, 줄에 붙은 props는 옛 값(NORMAL)으로 남고, 새 값은 fiber에만 있다
const ID = `${'a'.repeat(32)}_1000`;
let sent: TbcChatPassedMessage[] = [];
const flush = () => new Promise(r => setTimeout(r, 0));
const propsOf = (status: string, key = `${ID}_r1`) => ({ children: { props: { isReplayChat: false, chatMessage: { key, time: 1000, type: 1, status, originalContent: '원문', extras: { emojis: {} }, profile: {}, displayBadgeList: [] } } } });
function draw(status = 'NORMAL', key?: string, text = '원문') {
    const row = document.createElement('div') as any;
    row.innerHTML = `<div class="_chatting_message_1"><button class="_nickname_1">닉</button><span class="_text_1">${text}</span></div>`;
    row.__reactProps$t = propsOf(status, key);
    row.__reactFiber$t = { memoizedProps: row.__reactProps$t, alternate: null };
    document.querySelector('._list_bottom_1')!.after(row);
    return row;
}
function change(row: any, status: string, key?: string) {
    row.__reactFiber$t = { memoizedProps: propsOf(status, key), alternate: { memoizedProps: row.__reactProps$t } };
    row.querySelector('._text_1').firstChild.nodeValue = '안내 문구';
}

describe('이미 그린 줄이 바뀔 때', () => {
    beforeAll(async () => {
        document.body.innerHTML = '<aside id="aside-chatting"><div class="_wrapper_1"><div class="_list_bottom_1"></div></div></aside>';
        window.postMessage = ((data: TbcChatPassedMessage) => { if (data?.action === TBC_CHAT_PASSED_ACTION) sent.push(data); }) as typeof window.postMessage;
        await import('./inject');
        await vi.waitFor(async () => { draw(); await flush(); expect(sent.length).toBeGreaterThan(0); });
    });
    beforeEach(() => { sent = []; });

    it.each(['CBOTBLIND', 'HIDDEN', 'BLIND'])('나중에 %s로 가려지면 새 상태와 함께 다시 넘긴다', async status => {
        const row = draw();
        await flush();
        expect(sent.map(m => m.status)).toEqual(['NORMAL']);
        change(row, status);
        await flush();
        expect(sent.slice(1).map(m => m.status)).toEqual([status]);
        // 운영자가 가린 채팅의 원문은 넘기지 않는다
        expect(!!sent[1].original).toBe(status === 'CBOTBLIND');
    });
    it('가려지지 않은 줄 안이 바뀌면(닉네임 창 열기) 넘기지 않는다', async () => {
        const row = draw();
        await flush();
        row.append(document.createElement('section'));
        row.querySelector('._text_1').firstChild.nodeValue = '바뀐 글자';
        await flush();
        expect(sent).toHaveLength(1);
    });
    it('React 값을 읽지 못하면 넘기지 않는다', async () => {
        const row = draw();
        await flush();
        delete row.__reactFiber$t;
        row.querySelector('._text_1').firstChild.nodeValue = '안내 문구';
        await flush();
        expect(sent).toHaveLength(1);
    });
    it('fiber에 다른 채팅이 들어 있으면 그 상태를 쓰지 않는다', async () => {
        const row = draw();
        await flush();
        change(row, 'HIDDEN', 'b_2_r');
        await flush();
        expect(sent).toHaveLength(1);
    });
    it('가려진 채로 다시 그려진 줄과 가림이 풀려 새로 그려진 줄은 상태를 함께 넘긴다', async () => {
        draw('HIDDEN', undefined, '안내 문구');
        draw('NORMAL', `${ID}_r2`);
        await flush();
        expect(sent.map(m => [m.status, m.original?.message])).toEqual([['HIDDEN', undefined], ['NORMAL', '원문']]);
    });
});
