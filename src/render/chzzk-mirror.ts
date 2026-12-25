/**
 * 수집 창이 치지직 원본을 따라 그리는 카드 장식과 갈래의 목록 (docs/adr/0002-chzzk-mirror-host-decor.md).
 *
 * 장식을 하나 더할 때 여기에 한 줄을 넣으면 감시가 같이 따라온다.
 *  - fields: 패킷에서 읽는 필드. ovm bundle 작업이 치지직 번들에 이 이름이 남아 있는지 본다
 *  - hostRules: 크기, 여백을 베낀 치지직 CSS 규칙. 기준 class로 모듈 해시를 찾고 같은 모듈의 classes가 든 규칙.
 *    images의 그림이 든 규칙도 같이 모은다. 모은 규칙은 chzzk-mirror-host.json과 비교한다
 *  - images: 쓰는 치지직 그림 (glive/ 뒤 경로)
 *  - present/expect: 소켓 카나리가 실제 패킷마다 판정한다. 이 장식이 실린 패킷이면(present) 우리 뷰 모델이
 *    기대대로 나와야 한다(expect가 빈 문자열). 틀리면 이유 한 줄
 *  - sample: 설정 미리보기와 시각 회귀 시험에 쓰는 샘플 (template-samples의 label)
 *
 * 색은 치지직 변수를 그대로 쓰므로 여기 없다. 변수 이름은 bundle 작업이 chzzk-chat.css에서 직접 읽는다.
 * DOM을 쓰지 않는 순수 모듈. 감시 코드(ops, scripts/canary)도 가져다 쓴다. 그래서 다른 모듈을 가져오지 않고
 * 판정에 쓰는 모양(ChzzkSocketChat, ChzzkChatView의 일부)만 여기 적는다.
 */

type Json = Record<string, any>;

/** 판정에 넘기는 패킷. profile과 extras는 JSON을 푼 값 */
export interface MirrorPacket {
    type: number;
    profile: Json | null;
    extras: Json;
}

/** 판정에 쓰는 정규화된 채팅(ChzzkSocketChat)과 뷰 모델(ChzzkChatView)의 일부 */
export interface MirrorChat {
    chatBgUntil?: number;
}
export interface MirrorView {
    donation?: { party: boolean; partyName?: string; streakDays?: number; eventSkinUrl?: string };
    subscription?: { tier: number };
    gift?: { toChannel: boolean; tier: number; receiverNickname: string };
}

export interface MirrorItem {
    id: string;
    name: string;
    fields: string[];
    hostRules?: { anchor: string; classes: string[] };
    images?: string[];
    present: (p: MirrorPacket) => boolean;
    expect: (p: MirrorPacket, chat: MirrorChat, view: MirrorView) => string;
    sample: string;
}

const isChatDonation = (p: MirrorPacket) => p.type === 10 && p.extras.donationType === 'CHAT';
const describe = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

export const CHZZK_MIRROR: MirrorItem[] = [
    {
        id: 'party',
        name: '파티 후원',
        fields: ['partyName'],
        present: p => p.type === 10 && p.extras.donationType === 'PARTY',
        expect: (p, _c, v) => !v.donation?.party ? '파티 후원으로 보지 않음'
            : typeof p.extras.partyName !== 'string' || !p.extras.partyName ? `partyName이 글자가 아님 (${describe(p.extras.partyName)})`
            : v.donation.partyName !== p.extras.partyName ? '파티 이름이 뷰 모델에 없음' : '',
        sample: 'donation_party',
    },
    {
        id: 'streak',
        name: '연속 후원',
        fields: ['continuousDonationDays'],
        hostRules: { anchor: 'is_continuous', classes: ['is_continuous', 'description'] },
        images: ['image/bg_fire_pc.png'],
        present: p => isChatDonation(p) && Number(p.extras.continuousDonationDays) > 1,
        expect: (p, _c, v) => typeof p.extras.continuousDonationDays !== 'number' && typeof p.extras.continuousDonationDays !== 'string'
            ? `continuousDonationDays가 숫자가 아님 (${describe(p.extras.continuousDonationDays)})`
            : v.donation?.streakDays !== Number(p.extras.continuousDonationDays) ? '연속 후원 일수가 뷰 모델에 없음' : '',
        sample: 'donation_streak',
    },
    {
        id: 'event',
        name: '이벤트 후원',
        fields: ['donationCampaignSkinUrl'],
        hostRules: { anchor: 'is_continuous', classes: ['event', 'event_image'] },
        present: p => isChatDonation(p) && p.extras.donationCampaignSkinUrl != null,
        expect: (p, _c, v) => typeof p.extras.donationCampaignSkinUrl !== 'string'
            ? `donationCampaignSkinUrl이 글자가 아님 (${describe(p.extras.donationCampaignSkinUrl)})`
            : !v.donation?.eventSkinUrl ? 'https 그림 주소가 아니라 그림을 빼고 그림' : '',
        sample: 'donation_event',
    },
    {
        id: 'cheering',
        name: '응원 배경',
        fields: ['chatEffect', 'chatBg'],
        hostRules: { anchor: 'type_cheering', classes: ['type_cheering'] },
        present: p => p.type === 1 && p.profile?.streamingProperty?.chatEffect?.chatBg != null,
        expect: (p, c) => {
            const until = p.profile?.streamingProperty?.chatEffect?.chatBg?.until;
            // host는 msgTime < until로 비교한다. ms 숫자가 아니면 우리 쪽은 효과를 끈다
            return c.chatBgUntil === undefined ? `chatBg.until을 시각으로 읽지 못함 (${describe(until)}${typeof until === 'string' ? ` "${until.slice(0, 30)}"` : ''})` : '';
        },
        sample: 'cheering',
    },
    {
        id: 'subscription-tier',
        name: '구독 등급 메달',
        fields: ['tierNo'],
        images: ['chatting/silver_medal_image.png', 'chatting/gold_medal_image.png'],
        present: p => p.type === 11,
        expect: (p, _c, v) => typeof p.extras.tierNo !== 'number' ? `tierNo가 숫자가 아님 (${describe(p.extras.tierNo)})`
            : v.subscription?.tier !== p.extras.tierNo ? '구독 등급이 뷰 모델에 없음' : '',
        sample: 'subscription_tier2',
    },
    {
        id: 'channel-gift',
        name: '채널 선물 구독권',
        fields: ['giftTierNo'],
        images: ['chatting/gift_ticket_01.png', 'chatting/gift_ticket_02.png'],
        present: p => p.type === 12 && p.extras.giftType === 'SUBSCRIPTION_GIFT',
        expect: (p, _c, v) => !v.gift?.toChannel ? '채널 선물로 보지 않음'
            : typeof p.extras.giftTierNo !== 'number' ? `giftTierNo가 숫자가 아님 (${describe(p.extras.giftTierNo)})`
            : v.gift.tier !== p.extras.giftTierNo ? '선물 등급이 뷰 모델에 없음' : '',
        sample: 'gift_channel_tier2',
    },
    {
        id: 'viewer-gift',
        name: '받은 선물',
        fields: ['receiverNickname', 'giftTierName'],
        present: p => p.type === 12 && p.extras.giftType === 'SUBSCRIPTION_GIFT_RECEIVER',
        expect: (p, _c, v) => !v.gift || v.gift.toChannel ? '받은 선물로 보지 않음'
            : typeof p.extras.receiverNickname !== 'string' ? `receiverNickname이 글자가 아님 (${describe(p.extras.receiverNickname)})`
            : v.gift.receiverNickname !== p.extras.receiverNickname ? '받는 사람이 뷰 모델에 없음'
            : typeof p.extras.giftTierName !== 'string' ? `giftTierName이 글자가 아님 (${describe(p.extras.giftTierName)})` : '',
        sample: 'gift_receiver',
    },
];
