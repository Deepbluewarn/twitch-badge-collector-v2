import { describe, expect, it } from 'vitest';
import { needsCard, rarePacket, skeleton, variantsOf } from './rare.ts';

const raw = {
    svcid: 'game', cid: 'N2nQQh', uid: '0123456789abcdef0123456789abcdef', msg: '비밀 메시지', msgTypeCode: 10, msgStatusType: 'NORMAL', msgTime: 1,
    profile: JSON.stringify({ userIdHash: '0123456789abcdef0123456789abcdef', nickname: 'REAL_NICK', profileImageUrl: 'https://nng-phinf.pstatic.net/x/개인.png', userRoleCode: 'common_user', badge: { imageUrl: 'https://ssl.pstatic.net/static/nng/glive/icon/manager.png' }, title: { name: '비밀칭호', color: '#14B1F3' } }),
    extras: JSON.stringify({ donationType: 'NEW_KIND', payAmount: 1000, giftTierNo: 2, donationId: 'aB3-xy', newText: '비밀글', giver: { nickname: '비밀이름', memberId: 991234 }, style: 'BIG_GOLD', accountCode: '비밀코드', inner: '{"receiverNickname":"비밀인"}', 'REAL-key 1': 1 }),
};

describe('못 보던 채팅에서 사람을 가리키는 값 지우기', () => {
    const out = rarePacket(93102, raw);
    const extras = JSON.parse(out.item.extras as string), profile = JSON.parse(out.item.profile as string);
    it('이름, 글, id, 개인 그림이 남지 않는다', () => {
        expect(JSON.stringify(out)).not.toMatch(/비밀|REAL|개인|nng-phinf|0123456789|991234|aB3|N2nQQh/);
        expect([profile.nickname, extras.giver.nickname, extras.giver.memberId, extras.donationId]).toEqual(['홍길동', '홍길동', 1, 'aa1-aa']);
    });
    it('카드 모양을 정하는 값은 그대로다', () => {
        expect(extras).toMatchObject({ donationType: 'NEW_KIND', payAmount: 1000, giftTierNo: 2, style: 'BIG_GOLD' });
        expect(profile).toMatchObject({ userRoleCode: 'common_user', title: { color: '#14B1F3' }, badge: { imageUrl: 'https://ssl.pstatic.net/static/nng/glive/icon/manager.png' } });
    });
    it('접속할 때 받은 지난 채팅은 실시간 채팅의 이름으로 맞춘다', () => {
        const r = rarePacket(15101, { userId: 'anonymous', content: '비밀', messageTypeCode: 12, messageStatusType: 'NORMAL', messageTime: 1, createTime: 1, extras: null, profile: null });
        expect(r).toEqual({ cmd: 93102, item: { uid: 'anonymous', msg: '시험 글', msgTypeCode: 12, msgStatusType: 'NORMAL', extras: null, profile: null } });
    });
    it('이미 그리는 종류는 정리하지 않는다', () => {
        expect(['mirror:streak', 'donation:PARTY', 'donation:VIDEO', 'type:121', 'shop'].filter(needsCard)).toEqual(['type:121', 'shop']);
    });
});

describe('모양이 갈릴 만한 값 바꿔 보기', () => {
    it('금액 단계, 등급, 익명, 메시지, 참거짓을 하나씩 바꾼다. id는 두고 원래 값은 다시 그리지 않는다', () => {
        const list = variantsOf({ msg: '글', profile: '{"nickname":"홍길동"}', extras: JSON.stringify({ payAmount: 1000, tierNo: 2, month: 7, success: false, giftId: 1, isAnonymous: false, nickname: '홍길동' }) });
        expect(list.map((v) => v.label)).toEqual(['메시지 없음', '익명', 'payAmount = 10000', 'payAmount = 100000', 'payAmount = 500000', 'payAmount = 1000000', 'tierNo = 1', 'tierNo = 3', 'month = 0', 'month = 10', 'success = true']);
        expect(JSON.parse(list[1].item.extras as string)).toMatchObject({ isAnonymous: true, nickname: null, payAmount: 1000 });
        expect(variantsOf({ msg: '', profile: null, extras: null }).map((v) => v.label)).toEqual(['메시지 있음']);
    });
    it('글자만 다른 카드는 같은 모양이다', () => {
        expect(skeleton('<b class="a">1,000</b>')).toBe(skeleton('<b class="a">9</b>'));
        expect(skeleton('<b class="a">1</b>')).not.toBe(skeleton('<b class="b">1</b>'));
    });
});
