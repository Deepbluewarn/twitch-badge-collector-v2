import { TBC_BLOCK_LIST_REQUEST, TBC_SOCKET_CHAT_ACTION, type TbcSocketChatMessage } from '@/interfaces/chat-attributes';
import { getReactFiber } from '@/utils/react';
import { isChannelOffNow } from '../base/channel-off-flag';

/** 채팅창 컴포넌트까지 올라가는 단계. 2027-01-02에 확인했을 때 채팅 줄 위로 30단계쯤에 있다 */
const MAX_UP = 80;

interface Fiber { return?: Fiber | null; memoizedProps?: { data?: { video?: { id?: unknown; owner?: { login?: unknown } | null } | null } } | null }

/**
 * 다시보기 채팅창이 그리고 있는 영상과 그 채널. 트위치는 채팅창을 그릴 때 영상 정보(`VideoComments` 질의)를 받아 props의 `data`로 넘긴다.
 * 채팅 줄에는 채널의 번호만 있고 주소에는 영상 번호만 있어, 채널 이름은 여기서만 알 수 있다. 찾지 못하면 null(모름)
 */
export function readVodInfo(row: Node): { video: string; login: string } | null {
    let fiber = getReactFiber(row) as Fiber | null | undefined;
    for (let i = 0; fiber && i < MAX_UP; i++, fiber = fiber.return) {
        const video = fiber.memoizedProps?.data?.video, login = video?.owner?.login;
        if (typeof video?.id === 'string' && typeof login === 'string' && login) return { video: video.id, login: login.toLowerCase() };
    }
    return null;
}

/**
 * 영상의 채널을 콘텐츠 스크립트에 알린다. 채널을 지정한 필터가 쓴다(filter-channel.ts).
 * 영상 번호는 주소가 아니라 채널과 같은 곳에서 읽어, 옮기는 사이에 앞 영상의 채널이 새 영상에 적히지 않는다.
 */
export function createVodInfo(post: (msg: TbcSocketChatMessage) => void = (msg) => window.postMessage(msg, '*')) {
    let last: TbcSocketChatMessage | null = null;
    // 콘텐츠 스크립트가 늦게 떠서 놓쳤으면 마지막 것을 다시 보낸다
    window.addEventListener('message', e => {
        if (e.source === window && e.data?.action === TBC_BLOCK_LIST_REQUEST && last && !isChannelOffNow()) post(last);
    });
    return (row: Node, page: string | null) => {
        // 지금 보는 영상의 채널을 이미 알렸다
        if (last?.kind === 'vod-info' && last.videoNo === page) return;
        const info = readVodInfo(row);
        if (!info) return;
        const msg: TbcSocketChatMessage = { action: TBC_SOCKET_CHAT_ACTION, kind: 'vod-info', videoNo: `videos/${info.video}`, channelId: info.login };
        if (last?.kind === 'vod-info' && last.videoNo === msg.videoNo) return;
        last = msg;
        post(msg);
    };
}
