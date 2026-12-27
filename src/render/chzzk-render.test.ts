// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import type { ChzzkSocketChat } from '@/platform/chzzk-socket';
import { CHAT_ATTR } from '@/interfaces/chat-attributes';
import { donationLevel, messageToHtml, toChzzkChatView } from './chzzk-chat-view';
import { renderChzzkChat, DEFAULT_CHZZK_TEMPLATES } from './chzzk-render';
import { VERIFIED_MARK_URL } from '@/platform/chzzk-verified';

const T = Date.UTC(2026, 9, 10, 5, 7);
const formatTime = () => '14:07';

function chat(over: Partial<ChzzkSocketChat> = {}): ChzzkSocketChat {
    return {
        id: `u1_${T}`, uid: 'u1', time: T, type: 1, status: 'NORMAL',
        nickname: '시청자', anonymous: false, message: '안녕', emojis: {},
        badges: ['https://b/sub.png', 'https://b/fan.png'], verified: false,
        userRoleCode: 'common_user', nicknameColorCode: 'CC000', chatChannelId: 'CID', extras: {},
        ...over,
    };
}

describe('messageToHtml', () => {
    it('텍스트는 escape, 이모지 토큰은 <img>', () => {
        expect(messageToHtml('<b>{:cat:}</b>', { cat: 'https://e/cat.gif' }))
            .toBe('&lt;b&gt;<img class="tbc-chat-emoji" src="https://e/cat.gif" alt="cat">&lt;/b&gt;');
    });

    it('모르는 토큰은 글자 그대로', () => {
        expect(messageToHtml('{:nope:} hi', {})).toBe('{:nope:} hi');
    });
});

describe('toChzzkChatView', () => {
    it('일반 채팅', () => {
        const v = toChzzkChatView(chat(), { formatTime });
        expect(v).toMatchObject({
            kind: 'chat', isChat: true, nickname: '시청자', time: '14:07', hasMessage: true,
            badges: [{ url: 'https://b/sub.png' }, { url: 'https://b/fan.png' }],
            cleanbot: false, blinded: false, messageHtml: '안녕',
        });
        expect(v.nickColorLight).toMatch(/^#[0-9A-F]{6}$/i);
        expect(v.nickColorDark).toMatch(/^#[0-9A-F]{6}$/i);
    });

    it('클린봇: <details>로 가리고 원문은 <i>', () => {
        const v = toChzzkChatView(chat({ status: 'CBOTBLIND', message: '나쁜 말' }));
        expect(v.cleanbot).toBe(true);
        expect(v.messageHtml).toBe('<details class="tbc-chat-cleanbot"><summary>클린봇이 부적절한 표현을 감지했습니다</summary><i>나쁜 말</i></details>');
    });

    it('운영자 블라인드: 원문을 아예 넣지 않는다', () => {
        const v = toChzzkChatView(chat({ status: 'BLIND', message: '비밀' }));
        expect(v.blinded).toBe(true);
        expect(v.messageHtml).not.toContain('비밀');
    });

    it('익명 후원: 닉네임 대체 + 금액', () => {
        const v = toChzzkChatView(chat({
            type: 10, anonymous: true, uid: 'anonymous', nickname: '', message: '',
            extras: { payAmount: 10000, donationType: 'CHAT', isAnonymous: true },
        }));
        expect(v).toMatchObject({
            kind: 'donation', isDonation: true, nickname: '익명의 후원자', hasMessage: false,
            donation: { amount: 10000, amountText: '10,000치즈', amountNumber: '10,000', level: 1, mission: false },
        });
    });

    it('후원 카드 색 단계는 host 금액 구간을 따른다', () => {
        expect([0, 1, 9999, 10000, 99999, 100000, 499999, 500000, 999999, 1000000].map(donationLevel))
            .toEqual([null, 0, 0, 1, 1, 2, 2, 3, 3, 4]);
    });

    it('금액 단계는 템플릿 변수 donation.level로도 쓴다 (금액이 없으면 없음)', () => {
        const templates = { donation: '<i>{{donation.level}}</i>' };
        expect(renderChzzkChat(chat({ type: 10, extras: { payAmount: 500000 } }), { templates }).querySelector('i')!.textContent).toBe('3');
        expect(toChzzkChatView(chat({ type: 10, extras: { payAmount: 0 } })).donation!.level).toBeUndefined();
    });

    it('미션 후원', () => {
        const v = toChzzkChatView(chat({ type: 10, extras: { payAmount: 500, donationType: 'MISSION', missionText: '노래 한 곡' } }));
        expect(v.donation).toMatchObject({ mission: true, missionText: '노래 한 곡' });
    });

    it('구독', () => {
        const v = toChzzkChatView(chat({ type: 11, extras: { month: 12, tierName: '아루냥', tierNo: 1 } }));
        expect(v).toMatchObject({ kind: 'subscription', subscription: { month: 12, tierName: '아루냥' } });
    });

    it('닉네임 꾸미기: SG 그라데이션은 끝색 변수까지, 표에 없는 코드는 꾸미기 없음', () => {
        const sg = toChzzkChatView(chat({ nicknameColorCode: 'SG001' }));
        expect(sg.nickEffect).toBe('gradient');
        expect(sg.nickStyle).toMatch(/^--tbc-nick-light:#\w+;--tbc-nick-dark:#\w+;--tbc-nick-light-end:#\w+;--tbc-nick-dark-end:#\w+$/);
        const sh = toChzzkChatView(chat({ nicknameColorCode: 'SH001' }));
        expect(sh.nickEffect).toBe('highlight');
        expect(sh.nickStyle).toMatch(/--tbc-nick-light-bg:#\w+;--tbc-nick-dark-bg:#\w+$/);
        const plain = toChzzkChatView(chat({ nicknameColorCode: 'CC000' }));
        expect(plain.nickEffect).toBe('');
        expect(plain.nickStyle).toMatch(/^--tbc-nick-light:#\w+;--tbc-nick-dark:#\w+$/);
    });

    it('색 모양이 아닌 값은 nickStyle에 넣지 않는다', () => {
        const v = toChzzkChatView(chat({ titleColor: 'red;background:url(x)' }));
        expect(v.nickStyle).toBe('');
    });

    it('구독권 선물 — 채널 선물 (실측 모양: 보낸 사람 프로필 + quantity)', () => {
        const v = toChzzkChatView(chat({
            type: 12, message: '',
            extras: { giftType: 'SUBSCRIPTION_GIFT', quantity: 5, giftTierName: '무웅이', giftTierNo: 1, completedQuantity: 5, selectionType: 'RANDOM' },
        }));
        expect(v).toMatchObject({ kind: 'gift', isGift: true, nickname: '시청자', gift: { toChannel: true, quantity: 5, tierName: '무웅이' } });
    });

    it('구독권 선물 — 받은 사람 알림 (실측 모양: 보낸 사람 익명 + receiverNickname)', () => {
        const v = toChzzkChatView(chat({
            type: 12, uid: 'anonymous', anonymous: true, nickname: '', message: '',
            extras: { giftType: 'SUBSCRIPTION_GIFT_RECEIVER', receiverNickname: '아리사', giftTierName: '무웅이', receiverVerifiedMark: false },
        }));
        expect(v.gift).toEqual({ toChannel: false, quantity: 0, tierName: '무웅이', tier: 0, receiverNickname: '아리사' });
    });

    it('파티 후원 (실측 모양: donationType PARTY + partyName)', () => {
        const v = toChzzkChatView(chat({
            type: 10, message: '같이 달려요',
            extras: { donationType: 'PARTY', partyName: '같이달려', partyNo: 24758, payAmount: 10000, continuousDonationDays: 4 },
        }));
        expect(v.donation).toMatchObject({ party: true, partyName: '같이달려', participation: false, mission: false });
        // 연속 후원은 채팅 후원 카드에만 (host는 파티, 미션 카드에 그리지 않는다)
        expect(v.donation!.streakDays).toBeUndefined();
    });

    it('연속 후원 일수는 2일 이상일 때만', () => {
        const days = (n: unknown) => toChzzkChatView(chat({ type: 10, extras: { donationType: 'CHAT', payAmount: 1000, continuousDonationDays: n } })).donation!.streakDays;
        expect(days(3)).toBe(3);
        expect(days(1)).toBeUndefined();
        expect(days(0)).toBeUndefined();
        expect(days(undefined)).toBeUndefined();
    });

    it('이벤트 후원 그림은 https 주소만, 채팅 후원에만', () => {
        const skin = (url: unknown, donationType = 'CHAT') =>
            toChzzkChatView(chat({ type: 10, extras: { donationType, payAmount: 1000, donationCampaignSkinUrl: url } })).donation!.eventSkinUrl;
        expect(skin('https://ssl.pstatic.net/x.png')).toBe('https://ssl.pstatic.net/x.png');
        expect(skin('javascript:alert(1)')).toBeUndefined();
        expect(skin('http://x/y.png')).toBeUndefined();
        expect(skin(null)).toBeUndefined();
        expect(skin('https://ssl.pstatic.net/x.png', 'MISSION')).toBeUndefined();
    });

    it('구독, 채널 선물의 등급 번호', () => {
        expect(toChzzkChatView(chat({ type: 11, extras: { month: 3, tierName: '찐팬', tierNo: 2 } })).subscription!.tier).toBe(2);
        expect(toChzzkChatView(chat({ type: 12, extras: { giftType: 'SUBSCRIPTION_GIFT', quantity: 1, giftTierNo: 2 } })).gift!.tier).toBe(2);
    });

    it('응원 배경: 효과가 끝나기 전의 라이브 일반 채팅만', () => {
        const on = (over: Partial<ChzzkSocketChat>) => toChzzkChatView(chat({ chatBgUntil: T + 1000, ...over })).cheering;
        expect(on({})).toBe(true);
        expect(on({ chatBgUntil: T - 1 })).toBe(false);
        expect(on({ chatBgUntil: undefined })).toBe(false);
        expect(on({ playerTime: 5000 })).toBe(false);
        expect(on({ status: 'CBOTBLIND' })).toBe(false);
        expect(on({ type: 10, extras: { payAmount: 1000 } })).toBe(false);
    });

    it('인증 마크 URL은 인증 사용자에게만', () => {
        expect(toChzzkChatView(chat()).verifiedIconUrl).toBeUndefined();
        expect(toChzzkChatView(chat({ verified: true, verifiedMarkType: 'PARTNER' })).verifiedIconUrl).toBe(VERIFIED_MARK_URL.PARTNER);
        expect(toChzzkChatView(chat({ verified: true })).verifiedIconUrl).toBe(VERIFIED_MARK_URL.PARTNER);
    });
});

describe('renderChzzkChat', () => {
    it('루트에 HTML 경로와 같은 CHAT_ATTR을 단다', () => {
        const el = renderChzzkChat(chat(), { formatTime });
        expect(el.getAttribute(CHAT_ATTR.KEY)).toBe(`u1_${T}`);
        expect(el.getAttribute(CHAT_ATTR.TIME)).toBe(String(T));
        expect(JSON.parse(el.getAttribute(CHAT_ATTR.BADGES)!)).toEqual(['https://b/sub.png', 'https://b/fan.png']);
        expect(el.className).toBe('tbc-chat tbc-chat--chat');
    });

    it('기본 일반 채팅 템플릿', () => {
        const el = renderChzzkChat(chat({ message: 'hi {:cat:}', emojis: { cat: 'https://e/c.gif' } }), { formatTime });
        expect(el.querySelector('.tbcv2-chat-time')!.textContent).toBe('14:07');
        expect([...el.querySelectorAll('.tbc-chat-badge')].map(i => i.getAttribute('src'))).toEqual(['https://b/sub.png', 'https://b/fan.png']);
        expect(el.querySelector('.tbc-chat-nick')!.textContent).toBe('시청자');
        expect(el.querySelector('.tbc-chat-nick')!.getAttribute('style')).toMatch(/--tbc-nick-light:#\w+;--tbc-nick-dark:#\w+/);
        expect(el.querySelector('.tbc-chat-nick')!.className).toBe('tbc-chat-nick tbc-chat-nick--');
        expect(el.querySelector('.tbc-chat-text img.tbc-chat-emoji')!.getAttribute('src')).toBe('https://e/c.gif');
    });

    it('후원 템플릿: 금액 단계 class, 맨 아래 금액, 메시지 없으면 본문 줄 생략', () => {
        const el = renderChzzkChat(chat({ type: 10, message: '', extras: { payAmount: 1000 } }));
        expect(el.className).toBe('tbc-chat tbc-chat--donation tbc-chat--level0');
        expect(el.querySelector('.tbc-chat-event-foot .tbc-chat-amount')!.textContent).toBe('1,000');
        expect(el.querySelector('.tbc-chat-text')).toBeNull();
    });

    it('칭호 색이 있으면 본문 색 변수를 단다 (일반 채팅만)', () => {
        const el = renderChzzkChat(chat({ titleColor: '#D9B04F' }));
        expect(el.classList.contains('tbc-chat--titled')).toBe(true);
        expect(el.style.getPropertyValue('--tbc-title-color')).toBe('#D9B04F');
        expect(renderChzzkChat(chat({ titleColor: 'red;x:y' })).classList.contains('tbc-chat--titled')).toBe(false);
        expect(renderChzzkChat(chat({ type: 10, titleColor: '#D9B04F', extras: { payAmount: 1000 } })).classList.contains('tbc-chat--titled')).toBe(false);
    });

    it('금액 없는 후원은 단계 class도 금액 줄도 없다', () => {
        const el = renderChzzkChat(chat({ type: 10, message: '응원해요', extras: { payAmount: 0 } }));
        expect(el.className).toBe('tbc-chat tbc-chat--donation');
        expect(el.querySelector('.tbc-chat-event-foot')).toBeNull();
    });

    it('닉네임 꾸미기 클래스가 붙는다', () => {
        const el = renderChzzkChat(chat({ nicknameColorCode: 'SH004' }));
        expect(el.querySelector('.tbc-chat-nick')!.classList.contains('tbc-chat-nick--highlight')).toBe(true);
        expect(el.querySelector('.tbc-chat-nick')!.getAttribute('style')).toContain('--tbc-nick-dark-bg:');
    });

    it('구독, 선물 카드는 모두 "○○님이 / 문장" 틀, 익명 선물도 보낸 사람 줄이 있다', () => {
        const channel = renderChzzkChat(chat({ type: 12, message: '', extras: { giftType: 'SUBSCRIPTION_GIFT', quantity: 3, giftTierName: '팬' } }));
        expect(channel.className).toBe('tbc-chat tbc-chat--gift tbc-chat--channel-gift');
        expect(channel.querySelector('.tbc-chat-nick')!.textContent).toBe('시청자');
        expect(channel.querySelector('.tbc-chat-event-head')!.textContent).toContain('시청자님이');
        expect(channel.querySelector('.tbc-chat-amount')!.textContent).toBe('팬 구독권 3개');
        expect(channel.querySelector('.tbc-chat-sentence')!.textContent).toBe('팬 구독권 3개를 채널에 선물하였습니다.');

        const sub = renderChzzkChat(chat({ type: 11, message: '반가워요', extras: { month: 3, tierName: '팬', tierNo: 1 } }));
        expect(sub.querySelector('.tbc-chat-event-head')!.textContent).toContain('시청자님이');
        expect(sub.querySelector('.tbc-chat-sentence')!.textContent).toBe('3개월 동안 구독 중이에요 🎉');
        expect(sub.querySelector('.tbc-chat-text')!.textContent).toBe('반가워요');

        const receiver = renderChzzkChat(chat({
            type: 12, uid: 'anonymous', anonymous: true, nickname: '', message: '',
            extras: { giftType: 'SUBSCRIPTION_GIFT_RECEIVER', receiverNickname: '아리사', giftTierName: '무웅이' },
        }), { formatTime: () => '14:07' });
        expect(receiver.className).toBe('tbc-chat tbc-chat--gift');
        expect(receiver.querySelector('.tbc-chat-event-head')!.textContent).toContain('익명의 후원자님이');
        expect(receiver.querySelector('.tbc-chat-gift-receiver')!.textContent).toBe('아리사');
        expect(receiver.querySelector('.tbc-chat-sentence')!.textContent).toBe('아리사님에게 무웅이 구독권을 선물하였습니다.');
    });

    it('선물 템플릿: 받는 사람을 고른 선물은 받은 사람 알림에 보낸 사람이 실려 와 같이 그린다', () => {
        const el = renderChzzkChat(chat({
            type: 12, message: '',
            extras: { giftType: 'SUBSCRIPTION_GIFT_RECEIVER', selectionType: 'MANUAL', receiverNickname: '닷줄', giftTierName: '나나양 좋아' },
        }));
        expect(el.querySelector('.tbc-chat-event-head .tbc-chat-nick')!.textContent).toBe('시청자');
        expect(el.querySelector('.tbc-chat-event-head')!.textContent).toContain('님이');
        expect(el.querySelector('.tbc-chat-sentence .tbc-chat-gift-receiver')!.textContent).toBe('닷줄');
        expect(el.querySelector('.tbc-chat-sentence')!.textContent).toBe('닷줄님에게 나나양 좋아 구독권을 선물하였습니다.');
    });

    it('미션 참여 후원: 단계 색 없는 카드에 "님이 / 미션 이름 미션에 / 금액 추가했습니다."', () => {
        const el = renderChzzkChat(chat({
            type: 10, uid: 'anonymous', anonymous: true, nickname: '', message: '노래 한 곡',
            extras: { donationType: 'MISSION_PARTICIPATION', payAmount: 10000, missionText: '노래 한 곡', isAnonymous: true },
        }));
        expect(el.className).toBe('tbc-chat tbc-chat--donation tbc-chat--participation');
        expect(el.querySelector('.tbc-chat-event-head')!.textContent).toContain('익명의 후원자님이');
        const rows = el.querySelectorAll('.tbc-chat-row');
        expect(rows[0].querySelector('.tbc-chat-mission-name')!.textContent).toBe('노래 한 곡');
        expect(rows[0].textContent).toBe('노래 한 곡미션에');
        expect(rows[1].textContent).toBe('10,000추가했습니다.');
        // 미션 이름이 미션 줄과 본문으로 두 번 나오지 않는다
        expect(el.querySelector('.tbc-chat-mission')).toBeNull();

        const noAmount = renderChzzkChat(chat({ type: 10, message: '노래', extras: { donationType: 'MISSION_PARTICIPATION', payAmount: 0 } }));
        expect(noAmount.querySelectorAll('.tbc-chat-row')[1].textContent).toBe('상금을 추가했습니다.');
    });

    it('파티 후원: 미션 참여와 같은 카드에 "님이 / 파티 이름 파티에 / 금액 후원했습니다." + 메시지', () => {
        const el = renderChzzkChat(chat({
            type: 10, message: '같이 <b>달려요</b>',
            extras: { donationType: 'PARTY', partyName: '같이<달려>', payAmount: 10000 },
        }));
        expect(el.className).toBe('tbc-chat tbc-chat--donation tbc-chat--participation tbc-chat--party');
        expect(el.querySelector('.tbc-chat-event-head')!.textContent).toContain('시청자님이');
        const rows = el.querySelectorAll('.tbc-chat-row');
        expect(rows).toHaveLength(3);
        expect(rows[0].querySelector('.tbc-chat-mission-name')!.textContent).toBe('같이<달려>');
        expect(rows[0].textContent).toBe('같이<달려>파티에');
        expect(rows[1].textContent).toBe('10,000후원했습니다.');
        expect(rows[2].textContent).toBe('"같이 <b>달려요</b>"');
        expect(el.querySelector('b')).toBeNull();
        // 일반 후원 카드의 금액 줄은 없다
        expect(el.querySelector('.tbc-chat-event-foot')).toBeNull();

        const bare = renderChzzkChat(chat({ type: 10, message: '', extras: { donationType: 'PARTY', partyName: '파티', payAmount: 0 } }));
        const bareRows = bare.querySelectorAll('.tbc-chat-row');
        expect(bareRows).toHaveLength(2);
        expect(bareRows[1].textContent).toBe('후원했습니다.');
    });

    it('연속 후원: 루트 표시와 맨 아래 줄의 "연속후원 N일" (금액이 없어도)', () => {
        const el = renderChzzkChat(chat({ type: 10, extras: { donationType: 'CHAT', payAmount: 10000, continuousDonationDays: 3 } }));
        expect(el.classList.contains('tbc-chat--streak')).toBe(true);
        expect(el.querySelector('.tbc-chat-event-foot .tbc-chat-amount')!.textContent).toBe('10,000');
        expect(el.querySelector('.tbc-chat-event-foot .tbc-chat-streak')!.textContent).toBe('연속후원 3일');

        const noAmount = renderChzzkChat(chat({ type: 10, extras: { donationType: 'CHAT', payAmount: 0, continuousDonationDays: 2 } }));
        expect(noAmount.querySelector('.tbc-chat-amount')).toBeNull();
        expect(noAmount.querySelector('.tbc-chat-event-foot .tbc-chat-streak')!.textContent).toBe('연속후원 2일');

        const once = renderChzzkChat(chat({ type: 10, extras: { donationType: 'CHAT', payAmount: 1000, continuousDonationDays: 1 } }));
        expect(once.classList.contains('tbc-chat--streak')).toBe(false);
        expect(once.querySelector('.tbc-chat-streak')).toBeNull();
    });

    it('영상 후원: 금액 옆에 표시한다 (금액이 없어도). 다른 후원에는 없다', () => {
        const video = (extras: object) => renderChzzkChat(chat({ type: 10, message: '영상 제목', extras: { donationType: 'VIDEO', ...extras } }));
        const el = video({ payAmount: 10000, continuousDonationDays: 3 });
        expect([...el.querySelector('.tbc-chat-event-foot')!.children].map(e => e.textContent)).toEqual(['10,000', '영상 후원', '연속후원 3일']);
        expect(el.querySelector('.tbc-chat-text')!.textContent).toBe('영상 제목');
        const bare = video({ payAmount: 0, continuousDonationDays: 2 });
        expect(bare.querySelectorAll('.tbc-chat-event-foot')).toHaveLength(1);
        expect([...bare.querySelector('.tbc-chat-event-foot')!.children].map(e => e.textContent)).toEqual(['영상 후원', '연속후원 2일']);
        for (const donationType of ['CHAT', 'MISSION', 'MISSION_PARTICIPATION', 'PARTY']) {
            expect(renderChzzkChat(chat({ type: 10, extras: { donationType, payAmount: 1000 } })).querySelector('.tbc-chat-video')).toBeNull();
        }
    });

    it('영상 후원은 치지직 카드와 다른 모양이다 (사용자 템플릿에도). 불꽃 장식은 없다', () => {
        const video = chat({ type: 10, extras: { donationType: 'VIDEO', payAmount: 10000, continuousDonationDays: 3 } });
        for (const el of [renderChzzkChat(video), renderChzzkChat(video, { templates: { donation: '<b>{{message}}</b>' } })]) {
            expect(el.classList.contains('tbc-chat--video')).toBe(true);
            expect(el.classList.contains('tbc-chat--streak')).toBe(false);
            expect(el.className).toMatch(/tbc-chat--level\d/);
        }
        expect(renderChzzkChat(chat({ type: 10, extras: { donationType: 'CHAT', payAmount: 10000 } })).classList.contains('tbc-chat--video')).toBe(false);
    });

    it('영상 후원 조건을 사용자 템플릿에서 쓴다', () => {
        const templates = { donation: '{{#donation.video}}<b>영상</b>{{/donation.video}}{{^donation.video}}<i>그 밖</i>{{/donation.video}}' };
        const text = (donationType: string) => renderChzzkChat(chat({ type: 10, extras: { donationType, payAmount: 1000 } }), { templates }).textContent;
        expect(text('VIDEO')).toBe('영상');
        expect(text('CHAT')).toBe('그 밖');
    });

    it('이벤트 후원: 루트 표시와 오른쪽 그림 (사용자 템플릿에도)', () => {
        const c = chat({ type: 10, extras: { donationType: 'CHAT', payAmount: 1000, donationCampaignSkinUrl: 'https://ssl.pstatic.net/skin.png' } });
        for (const el of [renderChzzkChat(c), renderChzzkChat(c, { templates: { donation: '<b>{{nickname}}</b>' } })]) {
            expect(el.classList.contains('tbc-chat--event')).toBe(true);
            expect(el.firstElementChild!.matches('img.tbc-chat-event-image')).toBe(true);
            expect(el.querySelector('.tbc-chat-event-image')!.getAttribute('src')).toBe('https://ssl.pstatic.net/skin.png');
        }
        const bad = renderChzzkChat(chat({ type: 10, extras: { payAmount: 1000, donationCampaignSkinUrl: 'javascript:x' } }));
        expect(bad.classList.contains('tbc-chat--event')).toBe(false);
        expect(bad.querySelector('.tbc-chat-event-image')).toBeNull();
    });

    it('2티어 구독과 2티어 채널 선물은 루트 표시, 받은 사람 알림은 표시 없음', () => {
        expect(renderChzzkChat(chat({ type: 11, extras: { month: 3, tierNo: 2 } })).classList.contains('tbc-chat--tier2')).toBe(true);
        expect(renderChzzkChat(chat({ type: 11, extras: { month: 3, tierNo: 1 } })).classList.contains('tbc-chat--tier2')).toBe(false);
        expect(renderChzzkChat(chat({ type: 12, extras: { giftType: 'SUBSCRIPTION_GIFT', quantity: 1, giftTierNo: 2 } })).className)
            .toBe('tbc-chat tbc-chat--gift tbc-chat--channel-gift tbc-chat--tier2');
        expect(renderChzzkChat(chat({ type: 12, extras: { giftType: 'SUBSCRIPTION_GIFT_RECEIVER', receiverNickname: 'a', giftTierNo: 2 } })).className)
            .toBe('tbc-chat tbc-chat--gift');
    });

    it('응원 배경은 루트 표시', () => {
        expect(renderChzzkChat(chat({ chatBgUntil: T + 1000 })).className).toBe('tbc-chat tbc-chat--chat tbc-chat--cheering');
        expect(renderChzzkChat(chat({ chatBgUntil: T - 1000 })).className).toBe('tbc-chat tbc-chat--chat');
    });

    it('클린봇 채팅은 루트에 표시 클래스', () => {
        const el = renderChzzkChat(chat({ status: 'CBOTBLIND' }));
        expect(el.classList.contains('tbc-chat--cleanbot')).toBe(true);
        expect(el.querySelector('details.tbc-chat-cleanbot > i')!.textContent).toBe('안녕');
    });

    it('닉네임에 든 HTML은 글자로만 나온다', () => {
        const el = renderChzzkChat(chat({ nickname: '<img src=x onerror=alert(1)>' }));
        expect(el.querySelector('.tbc-chat-nick')!.textContent).toBe('<img src=x onerror=alert(1)>');
        expect(el.querySelector('.tbc-chat-nick img')).toBeNull();
    });

    it('사용자 템플릿의 스크립트·이벤트 속성·javascript: URL은 제거된다', () => {
        const el = renderChzzkChat(chat(), {
            templates: { chat: '<script>alert(1)</script><b onclick="alert(1)">{{nickname}}</b><a href="javascript:alert(1)">x</a>' },
        });
        expect(el.querySelector('script')).toBeNull();
        expect(el.querySelector('b')!.hasAttribute('onclick')).toBe(false);
        expect(el.querySelector('a')!.getAttribute('href')).toBeNull();
        expect(el.querySelector('b')!.textContent).toBe('시청자');
    });

    it('스크립트가 맨 앞에 와도 뒤 요소의 이벤트 속성이 남지 않는다 (happy-dom 파서 특이 케이스)', () => {
        const el = renderChzzkChat(chat(), {
            templates: { chat: '<script>1</script><img src="x" onerror="alert(1)"><svg onload="alert(1)"></svg><iframe src="https://x"></iframe>' },
        });
        expect(el.innerHTML).not.toMatch(/onerror|onload|<script|<svg|<iframe/i);
    });

    it('공백·제어 문자로 숨긴 javascript: URL도 제거, http(s)와 data:image는 유지', () => {
        const el = renderChzzkChat(chat(), {
            templates: { chat: '<a href=" java\tscript:alert(1)">a</a><a href="https://ok">b</a><img src="data:image/png;base64,AA"><a href="data:text/html,x">c</a>' },
        });
        const as = el.querySelectorAll('a');
        expect(as[0].getAttribute('href')).toBeNull();
        expect(as[1].getAttribute('href')).toBe('https://ok');
        expect(el.querySelector('img')!.getAttribute('src')).toBe('data:image/png;base64,AA');
        expect(as[2].getAttribute('href')).toBeNull();
    });

    it('사용자 템플릿 문법 오류면 그 종류만 기본 템플릿으로', () => {
        const el = renderChzzkChat(chat(), { templates: { chat: '{{#badges}}깨짐' } });
        expect(el.querySelector('.tbc-chat-nick')!.textContent).toBe('시청자');
    });

    it('기본 템플릿 3종은 모두 문법이 맞다', () => {
        for (const type of [1, 10, 11, 12]) {
            expect(() => renderChzzkChat(chat({ type, extras: { payAmount: 1, month: 1 } }), { templates: DEFAULT_CHZZK_TEMPLATES })).not.toThrow();
        }
    });
});
