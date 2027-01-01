import type { PlatformAdapter } from '@/platform';
import { TBC_BLOCK_LIST_REQUEST, TBC_SOCKET_CHAT_ACTION, type TbcSocketChatMessage } from '@/interfaces/chat-attributes';
import { sameChannel } from '@/platform/chat-channel';
import { CappedMap } from '@/utils/capped';

/**
 * 채널을 지정한 필터와 비교할 채널. 라이브는 주소의 채널이고, 다시보기는 주소에 영상 번호만 있어 그 영상의 채널이다.
 * 영상의 채널은 치지직이 부른 영상 정보 응답(rest-tap.ts)에서 읽어 영상 번호와 함께 적어 둔다. 응답이 주소보다 먼저나
 * 늦게 와도 섞이지 않고, 돌아온 영상의 정보를 치지직이 다시 부르지 않아도 된다.
 * 모르면 null이고 채널을 지정한 필터는 적용하지 않는다. 트위치 다시보기는 채널을 읽는 곳이 없어 늘 null이다.
 */
const vodChannels = new CappedMap<string, string>(200);
const listeners = new Set<() => void>();

export function watchVodChannel(): () => void {
    const onMessage = (e: MessageEvent) => {
        const msg = e.data as TbcSocketChatMessage | undefined;
        if (e.source !== window || msg?.action !== TBC_SOCKET_CHAT_ACTION || msg.kind !== 'vod-info') return;
        if (vodChannels.get(msg.videoNo) === msg.channelId) return;
        vodChannels.set(msg.videoNo, msg.channelId);
        listeners.forEach(cb => cb());
    };
    window.addEventListener('message', onMessage);
    // 우리보다 먼저 온 응답은 REST 탭이 기억했다가 다시 보낸다
    window.postMessage({ action: TBC_BLOCK_LIST_REQUEST }, '*');
    return () => window.removeEventListener('message', onMessage);
}

/** 방송을 옮기거나 영상의 채널을 알게 되면 부른다 */
export function onFilterChannel(cb: () => void): () => void {
    listeners.add(cb);
    window.addEventListener('tbc-channel-changed', cb);
    return () => {
        listeners.delete(cb);
        window.removeEventListener('tbc-channel-changed', cb);
    };
}

/** from은 채팅에 적힌 채널(다시보기는 영상 번호). 없으면 지금 보는 것 */
export function filterChannelOf(adapter: PlatformAdapter, from?: string | null): string | null {
    const now = adapter.getCurrentChannelId();
    const id = from ?? now;
    const known = id && vodChannels.get(id);
    if (known) return known;
    // 지금 보는 다시보기의 채널을 모른다. 떠나온 라이브의 채팅이면 적힌 채널이 그대로 답이다
    return adapter.getPageMode() === 'video' && sameChannel(id, now) ? null : id;
}
