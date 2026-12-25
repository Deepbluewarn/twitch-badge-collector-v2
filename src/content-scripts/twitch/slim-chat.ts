import type { SlimChatHost } from '../base/slim-chat';
import type { PlatformHostConfig } from '@/platform/host-selectors';

const PANEL = '.chat-room__content';

const CARD = `${PANEL} :is(.community-highlight, .sticky-community-highlight)`;
const PINNED = ':has([class*="pinned-chat__"])';

/**
 * 선택자는 OTA로 바꿀 수 있고, 없으면 여기 기본값.
 *
 * 채팅 위에 뜨는 것은 트위치 번들(2026-12-25)에서 확인했다. 예측, 투표, 하이프 트레인, 레이드, 선물, 목표, 드롭스 등
 * 20종 가까이가 한 묶음(community-highlight-stack)에 겹쳐 쌓이고 맨 앞 장만 보인다. DOM에 종류가 남지 않아 '이벤트'로
 * 묶어 접고, 구분되는 고정 메시지만 그대로 둔다. 하이프 트레인은 묶음 위나 아래에 따로 붙기도 한다(sticky).
 */
export const twitchSlimChat = (sel: PlatformHostConfig['selectors']): SlimChatHost => ({
    panel: PANEL,
    list: `${PANEL} > [class*="chat-list--"]`,
    inputArea: sel.chatInputArea ?? `${PANEL} > .chat-input`,
    ranking: sel.donationRanking
        ?? `${PANEL} > :has([data-testid^="leaderboard-"], [class*="bitsLeaderboard"]):not(.chat-input, [class*="chat-list--"])`,
    cards: {
        box: `${PANEL} > :has([class*="community-highlight-stack__"]):not(.chat-input, [class*="chat-list--"])`,
        entries: CARD,
        items: [{ label: 'slimChatEvent', selector: sel.eventCard ?? `${CARD}:not(${PINNED})` }],
        folded: [
            // 다른 카드 뒤에 깔려 트위치가 숨긴 고정 메시지를 앞으로
            [`${CARD}${PINNED}`, 'display: flex !important;'],
            // 여러 장일 때 뒤에 비치는 카드, 모두 보기 버튼, 넘기기 영역
            [`${PANEL} :is([class*="community-highlight-stack__backlog"], [class*="community-highlight-stack__nav"], [data-test-selector="view-all-button"])`, 'display: none !important;'],
        ],
    },
    // 선은 트위치가 채팅 제목 아래에 쓰는 것과 같다
    colors: {
        line: '--color-border-base',
        text: '--color-text-alt-2',
        hoverText: '--color-text-base',
        hoverBg: '--color-background-button-text-hover',
        focus: '--color-border-input-focus',
    },
});
