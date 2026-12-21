import { describe, expect, it } from 'vitest';
import { findWearers, nameFromCard, pickChannels } from './badge-name.ts';

const GOLD = 'https://ssl.pstatic.net/static/nng/glive/badge/gold.png';
const FAN = 'https://ssl.pstatic.net/static/nng/glive/badge/fan_01.png';
const profile = (uid: string, imageUrl: string) =>
    JSON.stringify({ userIdHash: uid, viewerBadges: [{ type: 'STANDARD', badge: { badgeId: 'x', scope: 'GLOBAL', imageUrl } }] });

describe('findWearers', () => {
    it('실시간 채팅과 지난 채팅 묶음에서 배지를 단 사람만 찾는다', () => {
        const live = JSON.stringify({ cmd: 93101, bdy: [{ profile: profile('u1', FAN) }, { profile: profile('u2', GOLD) }] });
        const recent = JSON.stringify({ cmd: 15101, bdy: { messageList: [{ profile: profile('u3', GOLD) }] } });
        expect(findWearers(live, [GOLD])).toEqual([{ imageUrl: GOLD, uid: 'u2' }]);
        expect(findWearers(recent, [GOLD])).toEqual([{ imageUrl: GOLD, uid: 'u3' }]);
    });

    it('본문에 주소를 적은 채팅은 배지를 단 것이 아니다', () => {
        expect(findWearers(JSON.stringify({ bdy: [{ profile: profile('u1', FAN), msg: GOLD }] }), [GOLD])).toEqual([]);
    });

    it('깨진 패킷은 건너뛴다', () => {
        expect(findWearers(`{${GOLD}`, [GOLD])).toEqual([]);
    });
});

describe('nameFromCard', () => {
    it('같은 이미지의 title과 description을 읽는다', () => {
        const card = { content: { title: null, activityBadges: [
            { imageUrl: FAN, title: '방금 입덕 완료' },
            { imageUrl: GOLD, title: '명예의전당', description: '(~2027.03.31)' },
        ] } };
        expect(nameFromCard(card, GOLD)).toEqual({ title: '명예의전당', description: '(~2027.03.31)' });
    });

    it('이름이 없거나 배지가 없으면 undefined', () => {
        expect(nameFromCard({ content: { badge: { imageUrl: GOLD } } }, GOLD)).toBeUndefined();
        expect(nameFromCard({ content: null }, GOLD)).toBeUndefined();
    });
});

it('pickChannels: 배지마다 번갈아 고르고 겹치는 채널은 한 번만', () => {
    expect(pickChannels([['a', 'b', 'c'], ['b', 'd']], 3)).toEqual(['a', 'b', 'd']);
    expect(pickChannels([[], []], 3)).toEqual([]);
});
