// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { ChzzkAdapter } from './chzzk';
import { TwitchAdapter } from './twitch';

/** 방송이 아닌 페이지를 방송으로 읽으면, 들렀다 돌아올 때 다른 방송으로 옮긴 것이 되어 수집 목록이 사라진다 */
const at = (path: string) => { history.pushState({}, '', path); return { chzzk: new ChzzkAdapter().getCurrentChannelId(), twitch: new TwitchAdapter().getCurrentChannelId() }; };
const ID = 'a'.repeat(32);

it.each(['/', '/category/GAME/Minecraft', '/following', '/search?query=a', `/${ID}/videos`])('치지직 %s는 방송이 아니다', p => expect(at(p).chzzk).toBeNull());
it.each(['/', '/directory', '/directory/category/x', '/settings/profile'])('트위치 %s는 방송이 아니다', p => expect(at(p).twitch).toBeNull());
it.each([[`/live/${ID}`, ID], ['/video/123', '123']])('치지직 %s', (p, id) => expect(at(p).chzzk).toBe(id));
it.each([['/Hong', 'Hong'], ['/hong/about', 'hong'], ['/videos/123', 'videos/123'], ['/popout/hong/chat', 'hong'], ['/moderator/hong', 'hong']])('트위치 %s', (p, id) => expect(at(p).twitch).toBe(id));
