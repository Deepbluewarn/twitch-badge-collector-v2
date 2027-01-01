import { CappedMap } from '@/utils/capped';

/**
 * 채팅방 번호(chatChannelId, 소켓의 cid)가 어느 채널 것인지 (MAIN world). 치지직은 소켓을 열기 전에 방송 상태를 받아
 * 채팅방 번호를 알아내므로, 그 응답(rest-tap)을 적어 두면 소켓(ws-tap)이 주소를 보지 않고 채널을 안다. 2027-01-01 실측:
 * 방송을 옮기면 새 소켓은 열린 지 0.1초에서 0.3초 뒤에 연결되어, 그사이 또 옮기면 주소의 채널은 틀린다.
 */
const rooms = new CappedMap<string, string>(200);

export const LIVE_STATUS_URL = /\/channels\/([0-9a-f]{32})\/live-(?:status|detail)(?:\?|$)/;

export function rememberChatRoom(url: string, body: unknown) {
    const channelId = LIVE_STATUS_URL.exec(url)?.[1];
    const room = (body as { content?: { chatChannelId?: unknown } } | null)?.content?.chatChannelId;
    if (channelId && typeof room === 'string' && room) rooms.set(room, channelId);
}

export const channelOfRoom = (cid: unknown): string | undefined => rooms.get(String(cid));
