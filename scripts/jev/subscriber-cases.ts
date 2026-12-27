/** 구독자와 구독 알림을 가르는 예문(notes #73). "N 이상"은 값 뒤에 >=N으로 적는다 */
import type { Case } from './eval-core';

const one = (text: string, action: 'collect' | 'exclude', value: string, pol: 'has' | 'lacks' = 'has', platform?: 'twitch'): Omit<Case, 'set'> =>
    ({ text, filters: [{ action, atoms: [['kind', value, pol]] }], ...(platform ? { platform } : {}) });

export const SUBSCRIBER_CASES: Omit<Case, 'set'>[] = [
    one('구독자 채팅만 모아줘', 'collect', 'subscriber'),
    one('구독자가 쓴 채팅 보고 싶어', 'collect', 'subscriber'),
    one('구독한 사람 채팅만', 'collect', 'subscriber'),
    one('구독자 채팅은 빼줘', 'exclude', 'subscriber'),
    one('구독자 아닌 사람 채팅만 모아줘', 'collect', 'subscriber', 'lacks'),
    one('12개월 이상 구독자 채팅만 모아줘', 'collect', 'subscriber>=12'),
    one('구독 6개월 이상인 사람 채팅 모아', 'collect', 'subscriber>=6'),
    one('1년 이상 구독한 사람만', 'collect', 'subscriber>=12'),
    one('구독자만', 'collect', 'subscriber', 'has', 'twitch'),
    one('subscribers only', 'collect', 'subscriber', 'has', 'twitch'),
    { text: "구독자인데 '?' 치는 사람만 모아줘", filters: [{ action: 'collect', atoms: [['kind', 'subscriber', 'has'], ['keyword', '?', 'has']] }] },
    { text: '구독자 채팅 모으고 후원 채팅도 모아줘', filters: [{ action: 'collect', atoms: [['kind', 'subscriber', 'has']] }, { action: 'collect', atoms: [['kind', 'donation', 'has']] }] },
    one('구독 알림만 모아줘', 'collect', 'subscription'),
    one('구독했다는 알림은 빼줘', 'exclude', 'subscription'),
    one('구독 선물 채팅 모아줘', 'collect', 'subscription'),
    one('새로 구독하면 뜨는 메시지만 보고 싶어', 'collect', 'subscription'),
    // 코드를 고친 뒤 새로 쓴 문장
    one('구독자들 채팅만 따로 보고 싶어', 'collect', 'subscriber'),
    one('구독 중인 시청자 채팅 모아줘', 'collect', 'subscriber'),
    one('24개월 넘은 구독자만 보여줘', 'collect', 'subscriber>=25'),
    one('3개월 이상 구독자 채팅은 빼', 'exclude', 'subscriber>=3'),
    one('6 months or more subscribers', 'collect', 'subscriber>=6', 'has', 'twitch'),
    one('구독 알림 안 보이게', 'exclude', 'subscription'),
    one('구독권 선물 알림만 모아', 'collect', 'subscription'),
    { text: '스트리머 채팅이랑 구독자 채팅 모아줘', filters: [{ action: 'collect', atoms: [['badge', '스트리머', 'has']] }, { action: 'collect', atoms: [['kind', 'subscriber', 'has']] }] },
    { text: '매니저 채팅 모으고, 12개월 이상 구독자 채팅도 모아', filters: [{ action: 'collect', atoms: [['badge', '채널 관리자', 'has']] }, { action: 'collect', atoms: [['kind', 'subscriber>=12', 'has']] }] },
    { text: '치트키 12개월 배지 단 사람 모아줘', filters: [{ action: 'collect', atoms: [['badge', '치트키 보유자 12개월', 'has']] }] },
    // 어느 쪽이든 받아들인다. 확인 창 문장에서 알 수 있다
    { ...one('구독 채팅만 모아줘', 'collect', 'subscription'), alt: [[{ action: 'collect', atoms: [['kind', 'subscriber', 'has']] }]] },
];
