import { describe, it, expect } from 'vitest';
import { checkSocketCapture, mergeMirrorVerdicts, MIN_BROKEN_DONATIONS, MIN_CHATS_FOR_BADGE_CHECK, type ChannelCapture } from './socket-check';

// 2026-10 실측 모양의 합성 패킷.
const profile = (over: Record<string, unknown> = {}) => JSON.stringify({
    userIdHash: 'u', nickname: '시청자', userRoleCode: 'common_user', badge: null, title: null, verifiedMark: false,
    activityBadges: [], streamingProperty: { nicknameColor: { colorCode: 'CC000' } },
    viewerBadges: [{ type: 'STANDARD', badge: { badgeId: 'b', scope: 'CHANNEL', imageUrl: 'https://x/fan.png' } }],
    ...over,
});

let seq = 0;
const item = (over: Record<string, unknown> = {}) => ({
    uid: `u${seq}`, msgTime: 1_700_000_000_000 + seq++, msg: 'hi', msgTypeCode: 1, msgStatusType: 'NORMAL',
    profile: profile(), extras: JSON.stringify({ emojis: {} }), ...over,
});

const connected = JSON.stringify({ cmd: 10100, bdy: { sid: 's' } });
const chatPacket = (...items: object[]) => JSON.stringify({ cmd: 93101, bdy: items });

function channel(raws: string[]): ChannelCapture {
    return { channel: 'c', raws: [connected, ...raws] };
}

const healthy = () => channel([chatPacket(item(), item(), item())]);

describe('checkSocketCapture', () => {
    it('정상 패킷이면 error·warn 없음', () => {
        const r = checkSocketCapture([healthy(), healthy()]);
        expect(r.errors).toEqual([]);
        expect(r.warnings).toEqual([]);
        expect(r.stats).toMatchObject({ channels: 2, connected: 2, chats: 6, withBadges: 6 });
    });

    it('채널을 못 찾음', () => {
        expect(checkSocketCapture([]).errors[0]).toMatch(/채팅 채널을 하나도/);
    });

    it('접속 완료를 받은 채널이 없음', () => {
        const r = checkSocketCapture([{ channel: 'c', raws: [chatPacket(item())] }]);
        expect(r.errors.join()).toMatch(/접속 완료\(10100\)/);
    });

    it('접속은 됐는데 채팅 0건', () => {
        expect(checkSocketCapture([channel([])]).errors.join()).toMatch(/채팅을 하나도 읽지 못했습니다/);
    });

    it('JSON이 아닌 패킷이 대다수', () => {
        expect(checkSocketCapture([channel(['\x00bin', '\x01bin', chatPacket(item())])]).errors.join()).toMatch(/JSON이 아닌 패킷/);
    });

    it('작성자·시각 필드가 바뀌어 정규화 실패', () => {
        const r = checkSocketCapture([channel([chatPacket(item({ msgTime: undefined, sentAt: 1 }), item())])]);
        expect(r.errors.join()).toMatch(/정규화 실패 1\/2/);
    });

    it('닉네임 필드 소실', () => {
        const r = checkSocketCapture([channel([chatPacket(item({ profile: profile({ nickname: undefined, displayName: 'x' }) }))])]);
        expect(r.errors.join()).toMatch(/profile\.nickname 없음/);
    });

    it('배지 필드 소실', () => {
        const r = checkSocketCapture([channel([chatPacket(item({ profile: profile({ viewerBadges: undefined, activityBadges: undefined }) }))])]);
        expect(r.errors.join()).toMatch(/viewerBadges·activityBadges 둘 다 없음/);
    });

    it('채팅은 충분한데 배지가 하나도 계산되지 않음', () => {
        const items = Array.from({ length: MIN_CHATS_FOR_BADGE_CHECK }, () =>
            item({ profile: profile({ viewerBadges: [{ type: 'NEW', icon: { src: 'https://x' } }] }) }));
        expect(checkSocketCapture([channel([chatPacket(...items)])]).errors.join()).toMatch(/배지가 계산된 채팅이 0건/);
    });

    it('흔한 배지 출처(구독, 시청자 배지)가 채팅이 충분한데 한 번도 안 나오면 오류', () => {
        const withSub = (sub: boolean) => item({ profile: profile({ streamingProperty: { nicknameColor: { colorCode: 'CC000' }, ...(sub ? { subscription: { badge: { imageUrl: 'https://x/sub.png' } } } : {}) } }) });
        const none = checkSocketCapture([channel([chatPacket(...Array.from({ length: MIN_CHATS_FOR_BADGE_CHECK }, () => withSub(false)))])]);
        expect(none.errors.join()).toMatch(/profile\.streamingProperty\.subscription가 한 번도 안 나옴/);
        expect(none.errors.join()).not.toMatch(/profile\.viewerBadges가/);
        const some = checkSocketCapture([channel([chatPacket(withSub(true), ...Array.from({ length: MIN_CHATS_FOR_BADGE_CHECK }, () => withSub(false)))])]);
        expect(some.errors).toEqual([]);
        expect(some.stats.badgeSources).toMatchObject({ subscription: 1, viewerBadges: MIN_CHATS_FOR_BADGE_CHECK + 1 });
    });

    it('채팅이 적으면 배지 0건은 판정하지 않는다', () => {
        const r = checkSocketCapture([channel([chatPacket(item({ profile: profile({ viewerBadges: [] }) }))])]);
        expect(r.errors).toEqual([]);
    });

    it('profile·extras JSON 깨짐', () => {
        const r = checkSocketCapture([channel([chatPacket(item({ profile: '{x', extras: 'nope' }))])]);
        expect(r.errors.join()).toMatch(/profile JSON 해석 실패/);
        expect(r.errors.join()).toMatch(/extras JSON 해석 실패/);
    });

    it('익명 후원(profile null)은 정상 — 닉네임 검사 대상이 아니다', () => {
        const anon = item({ uid: 'anonymous', msgTypeCode: 10, profile: null, extras: JSON.stringify({ payAmount: 1000, isAnonymous: true }) });
        const r = checkSocketCapture([channel([JSON.stringify({ cmd: 93102, bdy: [anon] }), chatPacket(item())])]);
        expect(r.errors).toEqual([]);
    });

    it('후원 금액 타입 변경', () => {
        const d = () => item({ msgTypeCode: 10, extras: JSON.stringify({ payAmount: '1,000' }) });
        const bdy = Array.from({ length: MIN_BROKEN_DONATIONS }, d);
        expect(checkSocketCapture([channel([JSON.stringify({ cmd: 93102, bdy }), chatPacket(item())])]).errors.join()).toMatch(/payAmount/);
    });

    it('금액 없는 빈 후원 한 건은 깨짐이 아니다', () => {
        const empty = item({ uid: 'anonymous', msg: '', msgTypeCode: 10, profile: null, extras: '{}' });
        const ok = Array.from({ length: 14 }, () => item({ msgTypeCode: 10, extras: JSON.stringify({ donationType: 'CHAT', payAmount: 1000 }) }));
        const r = checkSocketCapture([channel([JSON.stringify({ cmd: 93102, bdy: [empty, ...ok] }), chatPacket(item())])]);
        expect(r.errors).toEqual([]);
        expect(r.rare['donation:?'].count).toBe(1);
    });

    it('피버타임 1위 배지가 실린 횟수를 센다', () => {
        const leader = item({ profile: profile({ streamingProperty: { fevertimeLeaderBadges: [{ imageUrl: 'https://x/leader.png' }] } }) });
        expect(checkSocketCapture([channel([chatPacket(leader, item())])]).stats.badgeSources.fevertimeLeader).toBe(1);
    });

    it('블라인드 이벤트 모양 변경', () => {
        const b = JSON.stringify({ cmd: 94008, bdy: { targetUser: 'u', blindType: 'HIDDEN' } });
        expect(checkSocketCapture([channel([b, chatPacket(item())])]).errors.join()).toMatch(/94008/);
    });

    it('처음 보는 cmd·메시지 종류·상태·blindType은 경고', () => {
        const r = checkSocketCapture([channel([
            JSON.stringify({ cmd: 99999, bdy: { type: 'NEW_THING' } }),
            JSON.stringify({ cmd: 99999, bdy: { type: 'SECOND' } }),
            chatPacket(item({ msgTypeCode: 77, msgStatusType: 'SHADOW' }), item()),
            JSON.stringify({ cmd: 94008, bdy: { userId: 'u', messageTime: 1, blindType: 'AI_BLIND' } }),
        ])]);
        expect(r.errors).toEqual([]);
        const w = r.warnings.join('\n');
        expect(w).toMatch(/cmd: 99999 — .*NEW_THING/);
        expect(w).not.toMatch(/SECOND/);
        expect(w).toMatch(/msgTypeCode: 77/);
        expect(w).toMatch(/msgStatusType: SHADOW/);
        expect(w).toMatch(/blindType: AI_BLIND/);
        expect(r.rare['type:77'].count).toBe(1);
    });

    it('94008로 가려진 뒤의 상태(HIDDEN 등)는 경고하지 않는다', () => {
        const r = checkSocketCapture([channel([chatPacket(item({ msgStatusType: 'HIDDEN' }), item({ msgStatusType: 'RECLAIM' }), item())])]);
        expect(r.warnings.join('\n')).not.toMatch(/msgStatusType/);
    });

    it('일부 채널만 접속되면 경고', () => {
        const r = checkSocketCapture([healthy(), { channel: 'x', raws: [] }, { channel: 'y', raws: [] }]);
        expect(r.warnings.join()).toMatch(/절반 미만 — 1\/3/);
    });

    it('한두 건의 이상한 패킷으로는 error를 내지 않는다', () => {
        const many = Array.from({ length: 50 }, () => item());
        const r = checkSocketCapture([channel([chatPacket(...many, item({ profile: profile({ nickname: undefined }) }))])]);
        expect(r.errors).toEqual([]);
    });

    it('드문 메시지는 종류별로 건수와 모양을 모은다. 글자 값은 길이만', () => {
        const r = checkSocketCapture([channel([
            chatPacket(
                item(),
                item({ msgTypeCode: 15, msg: '', extras: JSON.stringify({ productName: '머그컵', quantity: 1, orderAmount: 5000 }) }),
                item({ msgTypeCode: 15, msg: '', extras: JSON.stringify({ productName: '티셔츠', quantity: 1, orderAmount: 5000 }) }),
                item({ msgTypeCode: 10, extras: JSON.stringify({ donationType: 'CHAT', payAmount: 1000 }) }),
                item({ msgTypeCode: 10, extras: JSON.stringify({ donationType: 'VIDEO', payAmount: 1000 }) }),
                item({ msgTypeCode: 12, msg: '', extras: JSON.stringify({ giftType: 'SUBSCRIPTION_GIFT_RECEIVER', receiverNickname: '닷줄' }) }),
                item({ uid: 'anonymous', msgTypeCode: 12, msg: '', profile: null, extras: JSON.stringify({ giftType: 'SUBSCRIPTION_GIFT_RECEIVER', receiverNickname: '닷줄' }) }),
            ),
        ])]);
        expect(Object.keys(r.rare).sort()).toEqual(['donation:VIDEO', 'gift:sender', 'mirror:viewer-gift', 'shop']);
        expect(r.rare.shop.count).toBe(2);
        expect(r.rare.shop.shapes).toEqual([{
            uid: 'user', message: 'empty', profile: expect.arrayContaining(['nickname']),
            extras: { orderAmount: '5000', productName: 'string(3)', quantity: '1' },
        }]);
        expect(r.rare['gift:sender'].shapes[0].extras).toEqual({ giftType: '"SUBSCRIPTION_GIFT_RECEIVER"', receiverNickname: 'string(2)' });
    });
});

describe('수집 창 장식 판정 (chzzk-mirror)', () => {
    const donation = (extras: Record<string, unknown>) => item({ msgTypeCode: 10, extras: JSON.stringify({ payAmount: 1000, ...extras }) });
    const cheering = (until: unknown) => item({ profile: profile({ streamingProperty: { nicknameColor: { colorCode: 'CC000' }, chatEffect: { chatBg: { until } } } }) });

    it('장식이 실린 패킷을 세고 우리 뷰 모델이 기대대로면 통과', () => {
        const r = checkSocketCapture([channel([chatPacket(
            item(), donation({ donationType: 'CHAT', continuousDonationDays: 3 }), donation({ donationType: 'PARTY', partyName: '파티' }),
            cheering(1_800_000_000_000),
        )])]);
        expect(r.mirror).toEqual({
            streak: { seen: 1, failed: 0, reasons: [] },
            party: { seen: 1, failed: 0, reasons: [] },
            cheering: { seen: 1, failed: 0, reasons: [] },
        });
        expect(r.mirrorFailures).toEqual([]);
        // 처음 보는 장식은 드문 메시지로도 모은다. 응원 배경은 효과의 모양(값 대신 종류)까지
        expect(r.rare['mirror:cheering'].shapes[0].chatEffect).toEqual({ chatBg: { until: 'number' } });
    });

    it('형식이 추측과 다르면 실패 줄을 낸다', () => {
        const r = checkSocketCapture([channel([chatPacket(cheering('2026-12-31T00:00:00'), donation({ donationType: 'PARTY', partyName: null }))])]);
        expect(r.mirrorFailures.map(f => f.id).sort()).toEqual(['cheering', 'party']);
        expect(r.mirrorFailures.find(f => f.id === 'cheering')!.line).toContain('응원 배경: 실제 패킷 1/1 (100%)');
        expect(r.mirrorFailures.find(f => f.id === 'cheering')!.line).toContain('string "2026-12-31T00:00:00"');
    });

    it('판정은 그 장식이 보인 실행에서만 바뀐다 (안 보이면 실패가 남는다)', () => {
        const fail = checkSocketCapture([channel([chatPacket(cheering('x'))])]);
        const v1 = mergeMirrorVerdicts({}, fail, 't1');
        expect(v1.cheering.failure).toBeDefined();
        const quiet = checkSocketCapture([healthy()]);
        expect(mergeMirrorVerdicts(v1, quiet, 't2').cheering).toEqual(v1.cheering);
        const pass = checkSocketCapture([channel([chatPacket(cheering(1_800_000_000_000))])]);
        expect(mergeMirrorVerdicts(v1, pass, 't3').cheering).toEqual({ at: 't3', seen: 1, failed: 0 });
    });
});
