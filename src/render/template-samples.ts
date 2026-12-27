import type { ChzzkSocketChat } from "@/platform/chzzk-socket";
import type { ChzzkChatKind } from "./chzzk-chat-view";

/**
 * 템플릿 미리보기용 샘플 채팅. 2026-10 소켓 실측 모양을 따르되 닉네임·id는 지어냈다.
 * 배지·이모지 이미지는 치지직 공개 CDN 주소.
 */

const G = 'https://ssl.pstatic.net/static/nng/glive';
const now = Date.now();

function sample(over: Partial<ChzzkSocketChat> & { uid: string }): ChzzkSocketChat {
    const time = over.time ?? now;
    return {
        id: `${over.uid}_${time}`, time, type: 1, status: 'NORMAL',
        nickname: '시청자', anonymous: false, message: '', emojis: {},
        badges: [], verified: false, userRoleCode: 'common_user',
        nicknameColorCode: 'CC000', chatChannelId: 'SAMPLE', extras: {},
        ...over,
    };
}

/** label은 샘플을 구별하는 이름. */
export const TEMPLATE_SAMPLES: Record<ChzzkChatKind, { label: string; chat: ChzzkSocketChat }[]> = {
    chat: [
        {
            label: 'streamer',
            chat: sample({
                uid: 'sample-s', nickname: '스트리머', message: '다들 와줘서 고마워요', userRoleCode: 'streamer',
                // 스트리머 칭호 색 실측 #D9B04F
                titleColor: '#D9B04F',
                badges: [`${G}/icon/streamer.png`],
            }),
        },
        {
            label: 'badge_emoji',
            chat: sample({
                // 이모티콘은 여러 개 이어 쓰는 일이 흔하다. 치지직이 모두에게 주는 기본 이모티콘만 쓴다
                // (스트리머 구독 이모티콘, 구단·팀 로고 이모티콘은 쓰지 않는다)
                uid: 'sample-a', nickname: '고양이집사', message: '오늘 방송 재밌다 {:a_26:}{:a_26:}{:b_05:}',
                emojis: { a_26: `${G}/icon/a_26.png`, b_05: `${G}/icon/b_05.gif` },
                badges: [`${G}/icon/9m.png`, `${G}/badge/fan_03.png`],
            }),
        },
        {
            label: 'manager',
            chat: sample({
                uid: 'sample-b', nickname: '방장대리', message: '공지 확인해주세요', userRoleCode: 'streaming_chat_manager',
                // 칭호 색 — host는 칭호가 있는 사람의 닉네임과 본문을 이 색으로 칠한다 (매니저 실측 #749FFE)
                titleColor: '#749FFE',
                badges: [`${G}/icon/manager.png`, `${G}/badge/cheatkey_12m.png`],
            }),
        },
        {
            label: 'nick_gradient',
            chat: sample({ uid: 'sample-sg', nickname: '반짝구독자', message: '그라데이션 닉네임', nicknameColorCode: 'SG001', badges: [`${G}/icon/12m.png`] }),
        },
        {
            label: 'nick_highlight',
            chat: sample({ uid: 'sample-sh', nickname: '형광펜구독자', message: '하이라이트 닉네임', nicknameColorCode: 'SH004', badges: [`${G}/icon/12m.png`] }),
        },
        {
            label: 'cleanbot',
            chat: sample({ uid: 'sample-c', nickname: '지나가던사람', message: '가려진 원문입니다', status: 'CBOTBLIND' }),
        },
        {
            label: 'blinded',
            chat: sample({ uid: 'sample-d', nickname: '익명123', message: '보이면 안 되는 말', status: 'BLIND' }),
        },
        {
            label: 'verified',
            // 인증된 방송인은 대부분 파트너 마크 (공식 마크는 기업, 기관 채널)
            chat: sample({ uid: 'sample-v', nickname: '파트너방송인', message: '오늘도 응원합니다', verified: true, verifiedMarkType: 'PARTNER', badges: [`${G}/icon/12m.png`] }),
        },
        {
            label: 'cheering',
            // 응원 배경 효과가 켜진 사람 (효과가 끝나는 시각이 채팅 시각보다 뒤)
            chat: sample({ uid: 'sample-ch', nickname: '응원단장', message: '오늘 경기 이기자!', chatBgUntil: now + 3600_000, badges: [`${G}/icon/12m.png`] }),
        },
    ],
    donation: [
        {
            label: 'donation',
            chat: sample({
                uid: 'sample-e', type: 10, nickname: '치즈부자', message: '항상 잘 보고 있어요!',
                badges: [`${G}/icon/gold.png`, `${G}/badge/fan_03.png`],
                extras: { payAmount: 10000, donationType: 'CHAT', isAnonymous: false },
            }),
        },
        {
            label: 'donation_anonymous',
            chat: sample({ uid: 'anonymous', type: 10, anonymous: true, nickname: '', message: '', extras: { payAmount: 1000, isAnonymous: true } }),
        },
        {
            label: 'donation_mission',
            chat: sample({
                uid: 'sample-f', type: 10, nickname: '미션왕', message: '',
                extras: { payAmount: 5000, donationType: 'MISSION', missionText: '노래 한 곡 불러주세요' },
            }),
        },
        {
            label: 'donation_participation',
            chat: sample({
                // 익명 모양은 donation_anonymous에서 보이므로 미션 참여는 닉네임과 배지가 붙는 실명으로
                uid: 'sample-p', type: 10, nickname: '미션응원단', message: '노래 한 곡 불러주세요',
                badges: [`${G}/badge/fan_03.png`],
                extras: { payAmount: 10000, donationType: 'MISSION_PARTICIPATION', missionText: '노래 한 곡 불러주세요', isAnonymous: false },
            }),
        },
        {
            label: 'donation_streak',
            chat: sample({
                uid: 'sample-st', type: 10, nickname: '꾸준한팬', message: '오늘도 왔어요',
                badges: [`${G}/badge/fan_03.png`],
                extras: { payAmount: 10000, donationType: 'CHAT', isAnonymous: false, continuousDonationDays: 3 },
            }),
        },
        {
            label: 'donation_video',
            chat: sample({
                uid: 'sample-vd', type: 10, nickname: '고양이집사', message: '10분 만에 만드는 굴짬뽕',
                badges: [`${G}/badge/fan_03.png`],
                extras: { payAmount: 10000, donationType: 'VIDEO', isAnonymous: false, continuousDonationDays: 3 },
            }),
        },
        {
            label: 'donation_event',
            chat: sample({
                uid: 'sample-ev', type: 10, nickname: '이벤트참여', message: '연말 이벤트 후원!',
                badges: [`${G}/badge/fan_03.png`],
                // 실제 이벤트 그림 주소는 아직 본 적이 없어 치지직의 구독권 그림으로 자리만 보인다
                extras: { payAmount: 5000, donationType: 'CHAT', isAnonymous: false, donationCampaignSkinUrl: `${G}/chatting/gift_ticket_02.png` },
            }),
        },
        {
            label: 'donation_party',
            chat: sample({
                uid: 'sample-pt', type: 10, nickname: '파티원', message: '같이 달려요',
                badges: [`${G}/badge/fan_03.png`],
                extras: { payAmount: 10000, donationType: 'PARTY', partyName: '같이달려', isAnonymous: false },
            }),
        },
    ],
    gift: [
        {
            label: 'gift_channel',
            chat: sample({
                uid: 'sample-h', type: 12, nickname: '선물왕', message: '', badges: [`${G}/icon/12m.png`],
                extras: { giftType: 'SUBSCRIPTION_GIFT', quantity: 5, giftTierName: '팬', giftTierNo: 1 },
            }),
        },
        {
            label: 'gift_manual',
            chat: sample({
                uid: 'sample-i', type: 12, nickname: '통큰시청자', message: '', badges: [`${G}/icon/12m.png`],
                extras: { giftType: 'SUBSCRIPTION_GIFT_RECEIVER', selectionType: 'MANUAL', receiverNickname: '운좋은시청자', giftTierName: '팬', giftTierNo: 1 },
            }),
        },
        {
            label: 'gift_receiver',
            chat: sample({
                uid: 'anonymous', type: 12, anonymous: true, nickname: '', message: '',
                extras: { giftType: 'SUBSCRIPTION_GIFT_RECEIVER', receiverNickname: '운좋은시청자', giftTierName: '팬', giftTierNo: 1 },
            }),
        },
        {
            label: 'gift_channel_tier2',
            chat: sample({
                uid: 'sample-h2', type: 12, nickname: '큰손', message: '', badges: [`${G}/icon/12m.png`],
                extras: { giftType: 'SUBSCRIPTION_GIFT', quantity: 10, giftTierName: '찐팬', giftTierNo: 2 },
            }),
        },
    ],
    subscription: [
        {
            label: 'subscription',
            chat: sample({
                uid: 'sample-g', type: 11, nickname: '오래된구독자', message: '1년 됐네요',
                badges: [`${G}/icon/12m.png`],
                extras: { month: 12, tierName: '팬', tierNo: 1 },
            }),
        },
        {
            label: 'subscription_tier2',
            chat: sample({
                uid: 'sample-g2', type: 11, nickname: '골드구독자', message: '2티어 올렸어요',
                badges: [`${G}/icon/12m.png`],
                extras: { month: 6, tierName: '찐팬', tierNo: 2 },
            }),
        },
    ],
};

/** 템플릿에 사용할 수 있는 값. 편집기 목록(template/value-completion.ts)에 모두 있는지 시험이 본다. 이름은 i18n `template.field_short.<name>`. */
export const TEMPLATE_FIELDS: { name: string; kinds?: ChzzkChatKind[] }[] = [
    { name: 'nickname' },
    { name: 'messageHtml' },
    { name: 'message' },
    { name: 'hasMessage' },
    { name: 'badges' },
    { name: 'verifiedIconUrl' },
    { name: 'time' },
    { name: 'nickStyle' },
    { name: 'nickEffect' },
    { name: 'nickColorLight' },
    { name: 'nickColorDark' },
    { name: 'cleanbot' },
    { name: 'blinded' },
    { name: 'anonymous' },
    { name: 'donation.amountText', kinds: ['donation'] },
    { name: 'donation.amountNumber', kinds: ['donation'] },
    { name: 'donation.level', kinds: ['donation'] },
    { name: 'donation.amount', kinds: ['donation'] },
    { name: 'donation.mission', kinds: ['donation'] },
    { name: 'donation.participation', kinds: ['donation'] },
    { name: 'donation.missionText', kinds: ['donation'] },
    { name: 'donation.video', kinds: ['donation'] },
    { name: 'donation.party', kinds: ['donation'] },
    { name: 'donation.partyName', kinds: ['donation'] },
    { name: 'donation.streakDays', kinds: ['donation'] },
    { name: 'subscription.month', kinds: ['subscription'] },
    { name: 'subscription.tierName', kinds: ['subscription'] },
    { name: 'gift.toChannel', kinds: ['gift'] },
    { name: 'gift.quantity', kinds: ['gift'] },
    { name: 'gift.tierName', kinds: ['gift'] },
    { name: 'gift.receiverNickname', kinds: ['gift'] },
];
