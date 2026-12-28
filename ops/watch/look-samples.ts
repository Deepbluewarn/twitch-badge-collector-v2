/**
 * 치지직 화면에 넣어 그리게 할 채팅 (look-check.ts). 시험 브라우저 안에서만 쓰고 서버로 보내지 않는다.
 * 모양은 실제 소켓에서 본 필드를 따른다(ovm canary/socket-rare.json). 새 카드가 생기면 여기 한 줄을 더한다.
 * 장식(src/render/chzzk-mirror.ts)마다 예시가 있는지는 scripts/canary/look-samples.test.ts가 본다.
 */
type Json = Record<string, unknown>;
export interface LookSample { id: string; name: string; /** 이 예시가 보는 장식 */ mirror?: string; type: number; msg: string; extras?: Json; profile?: Json | null }

const G = 'https://ssl.pstatic.net/static/nng/glive';
const profile = (over: Json = {}): Json => ({
    userIdHash: 'e'.repeat(32), nickname: '홍길동', profileImageUrl: '', userRoleCode: 'common_user', badge: null, title: null,
    verifiedMark: false, activityBadges: [], viewerBadges: [], streamingProperty: {}, ...over,
});
const pay = (payAmount: number, over: Json = {}): Json => ({ payType: 'CURRENCY', payAmount, donationType: 'CHAT', isAnonymous: false, nickname: '홍길동', continuousDonationDays: 0, weeklyRankList: [], ...over });
const gift = (over: Json): Json => ({ giftId: 'look', giftTierName: '치즈', giftTierNo: 1, selectionType: 'RANDOM', ...over });

export const LOOK_SAMPLES: LookSample[] = [
    { id: 'chat', name: '일반 채팅', type: 1, msg: '안녕하세요' },
    // 치지직은 100자까지만 그린다
    { id: 'chat-long', name: '여러 줄 채팅', type: 1, msg: '긴 채팅이 여러 줄로 넘어갈 때의 줄 간격과 높이를 확인합니다. '.repeat(2).trim() },
    { id: 'chat-badges', name: '배지가 있는 채팅', type: 1, msg: '배지 두 개', profile: profile({ badge: { imageUrl: `${G}/icon/manager.png` }, userRoleCode: 'streaming_channel_manager', viewerBadges: [{ order: 0, badge: { scope: 'COMMON', imageUrl: `${G}/icon/streamer.png` } }] }) },
    { id: 'chat-emoji', name: '이모티콘 채팅', type: 1, msg: '이모티콘 {:a_26:} 사이', extras: { emojis: { a_26: `${G}/icon/a_26.png` } } },
    { id: 'chat-verified', name: '인증 사용자 채팅', type: 1, msg: '인증 표시', profile: profile({ verifiedMark: true, verifiedMarkType: 'OFFICIAL' }) },
    { id: 'chat-titled', name: '칭호가 있는 채팅', type: 1, msg: '칭호 색', profile: profile({ title: { name: '채널 관리자', color: '#14B1F3' }, userRoleCode: 'streaming_channel_manager' }) },
    { id: 'chat-cheering', name: '응원 배경 채팅', mirror: 'cheering', type: 1, msg: '응원 배경', profile: profile({ streamingProperty: { chatEffect: { chatBg: { until: 4102444800000 } } } }) },
    ...[1000, 10_000, 100_000, 500_000, 1_000_000].map((n, i): LookSample => ({ id: `donation-${i + 1}`, name: `후원 ${n.toLocaleString('ko-KR')}원`, type: 10, msg: '후원 메시지', extras: pay(n) })),
    { id: 'donation-empty', name: '글 없는 후원', type: 10, msg: '', extras: pay(1000) },
    { id: 'donation-anonymous', name: '익명 후원', type: 10, msg: '익명 메시지', extras: pay(1000, { isAnonymous: true, nickname: null }), profile: null },
    { id: 'donation-streak', name: '연속 후원', mirror: 'streak', type: 10, msg: '연속 후원', extras: pay(1000, { continuousDonationDays: 5 }) },
    { id: 'donation-event', name: '이벤트 후원', mirror: 'event', type: 10, msg: '이벤트 후원', extras: pay(1000, { donationCampaignId: 1, donationCampaignSkinUrl: `${G}/chatting/gold_medal_image.png` }) },
    { id: 'donation-party', name: '파티 후원', mirror: 'party', type: 10, msg: '파티 메시지', extras: pay(1000, { donationType: 'PARTY', partyName: '치즈 파티', partyNo: 1 }) },
    { id: 'donation-participation', name: '미션 참여 후원', type: 10, msg: '미션 이름', extras: pay(10_000, { donationType: 'MISSION_PARTICIPATION', missionDonationType: 'PARTICIPATION', missionText: '미션 이름', participationCount: 3, totalPayAmount: 30_000, status: 'APPROVED', success: false }) },
    { id: 'subscription-1', name: '구독 1단계', mirror: 'subscription-tier', type: 11, msg: '구독 메시지', extras: { month: 7, tierName: '치즈', tierNo: 1, nickname: '홍길동' } },
    { id: 'subscription-2', name: '구독 2단계', mirror: 'subscription-tier', type: 11, msg: '구독 메시지', extras: { month: 13, tierName: '치즈', tierNo: 2, nickname: '홍길동' } },
    { id: 'gift-channel-1', name: '채널 구독 선물 1단계', mirror: 'channel-gift', type: 12, msg: '', extras: gift({ giftType: 'SUBSCRIPTION_GIFT', quantity: 5, completedQuantity: 0, senderTierNo: 1 }) },
    { id: 'gift-channel-2', name: '채널 구독 선물 2단계', mirror: 'channel-gift', type: 12, msg: '', extras: gift({ giftType: 'SUBSCRIPTION_GIFT', quantity: 10, completedQuantity: 0, giftTierNo: 2, senderTierNo: 2 }) },
    { id: 'gift-viewer', name: '받은 구독 선물', mirror: 'viewer-gift', type: 12, msg: '', extras: gift({ giftType: 'SUBSCRIPTION_GIFT_RECEIVER', receiverNickname: '받는사람', receiverUserIdHash: 'f'.repeat(32), receiverVerifiedMark: false }), profile: null },
];

/** 실제로 받은 채팅 패킷(base)에 예시를 담는다. 시각이 겹치면 짝을 지을 수 없어 하나씩 늦춘다 */
export function samplePacket(base: { bdy: Json[] } & Json, s: LookSample, time: number): Json {
    const who = s.profile === undefined ? profile() : s.profile;
    return { ...base, cmd: s.type === 1 ? 93101 : 93102, bdy: [{
        ...base.bdy[0], uid: who ? who.userIdHash : 'anonymous', msg: s.msg, msgTypeCode: s.type, msgStatusType: 'NORMAL', msgTime: time, ctime: time, utime: time, msgTid: String(time),
        profile: who && JSON.stringify(who), extras: JSON.stringify({ osType: 'PC', chatType: 'STREAMING', emojis: {}, ...s.extras }),
    }] };
}
