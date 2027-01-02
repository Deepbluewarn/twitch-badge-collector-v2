import { CHAT_ATTR, TBC_CHAT_PASSED_ACTION, TBC_SCREEN_CHATS_REQUEST, type TbcChatPassedMessage } from '@/interfaces/chat-attributes';
import { createChatChannel } from '@/platform/chat-channel';
import { getPlatformConfig } from '@/platform/host-selectors';
import { selectElement } from '@/utils/utils-common';
import { isChannelOffNow } from './channel-off-flag';

/** 원본 줄 하나에서 읽은 것 */
export interface RowReading {
    key: string;
    time: number;
    /** 줄에 적힌 채널. 방금 떠난 채널일 때만 믿는다(chat-channel.ts) */
    said?: string | null;
    /** 플랫폼마다 다른 표시용 속성을 붙인다 */
    mark(): void;
    /** 가려진 상태와 원문. 모르면 적지 않는다 */
    extra?: Pick<TbcChatPassedMessage, 'status' | 'original'>;
    /** 이 채팅보다 먼저 알려야 하는 것을 보낸다 */
    before?(): void;
}

/**
 * 원본 채팅 줄에 표시용 속성을 붙이고 콘텐츠 스크립트에 넘긴다. 페이지 쪽(MAIN world)에서 돈다.
 * 줄에서 값을 읽는 일(read)과 채팅방을 찾아 감시하는 일은 플랫폼의 inject.ts가 맡는다.
 *
 * @param current 지금 보는 채널
 * @param read 채팅이 아닌 요소면 null. 그 요소에는 아무것도 붙이지 않는다
 */
export function createRowPasser(platform: 'twitch' | 'chzzk', current: () => string | null, read: (row: Element) => RowReading | null) {
    const channelOf = createChatChannel(current);

    /** 줄 하나를 넘긴다. 채팅이 아니면 false. 줄은 곧 화면에서 빠질 수 있어 그 자리에서 html을 뜬다 */
    function pass(el: Element, initial = false): boolean {
        const chat = read(el);
        if (!chat) return false;
        // 이미 채널을 적어 둔 줄이면 그대로 쓴다. 방송을 옮긴 뒤에도 앞 방송의 줄이 화면에 남아 있을 수 있어, 다시 읽으면
        // 새 방송의 채팅이 된다. 호스트가 요소를 다른 채팅에 다시 쓸 수 있어 key를 적기 전에 비교한다
        const written = el.getAttribute(CHAT_ATTR.KEY) === chat.key ? el.getAttribute(CHAT_ATTR.FROM) : null;
        const channel = written ?? channelOf(chat.said);
        el.setAttribute(CHAT_ATTR.KEY, chat.key);
        if (channel) el.setAttribute(CHAT_ATTR.FROM, channel);
        chat.mark();

        // 줄은 화면 순서대로 넘기므로 앞줄에는 이미 key가 있다
        let prev = el.previousElementSibling;
        while (prev && !prev.getAttribute(CHAT_ATTR.KEY)) prev = prev.previousElementSibling;

        chat.before?.();
        window.postMessage({
            action: TBC_CHAT_PASSED_ACTION,
            key: chat.key,
            time: chat.time,
            prevKey: prev?.getAttribute(CHAT_ATTR.KEY) ?? null,
            channel,
            html: el.outerHTML,
            ...(initial ? { initial } : {}),
            ...chat.extra,
        } satisfies TbcChatPassedMessage, '*');
        return true;
    }

    /** 채팅방에 이미 있는 줄. 줄이 몇 겹 안에 있는지는 정해져 있지 않아 채팅이 나올 때까지 들어간다 */
    function passExisting(parent: Element) {
        for (const el of parent.children) if (!pass(el, true)) passExisting(el);
    }

    // 콘텐츠 스크립트는 우리보다 늦게 떠서 앞서 넘긴 줄을 받지 못한다. 뜨면 화면에 있는 줄을 달라고 한다
    window.addEventListener('message', e => {
        if (e.source !== window || e.data?.action !== TBC_SCREEN_CHATS_REQUEST || isChannelOffNow()) return;
        const sel = getPlatformConfig(platform).selectors;
        const room = selectElement(sel.chatRoomLive) ?? selectElement(sel.chatRoomVod);
        if (room) passExisting(room);
    });

    return {
        pass,
        passExisting,
        /** 채널을 옮길 때마다, 감시를 다시 붙이기 전에 부른다. 떠난 채널과 그 시각을 적는다 */
        moved() { channelOf(); },
    };
}
