import type { SlimChatHost } from '../base/slim-chat';
import type { PlatformHostConfig } from '@/platform/host-selectors';

const PANEL = '.chat-room__content';

/**
 * 선택자는 OTA로 바꿀 수 있고, 없으면 여기 기본값.
 * 채팅 위에 뜨는 카드(community-highlight-stack)는 고정 메시지와 예측 등이 섞여 있어 접지 않는다.
 */
export const twitchSlimChat = (sel: PlatformHostConfig['selectors']): SlimChatHost => ({
    panel: PANEL,
    list: `${PANEL} > [class*="chat-list--"]`,
    inputArea: sel.chatInputArea ?? `${PANEL} > .chat-input`,
    ranking: sel.donationRanking
        ?? `${PANEL} > :has([data-testid^="leaderboard-"], [class*="bitsLeaderboard"]):not(.chat-input, [class*="chat-list--"])`,
    // 선은 트위치가 채팅 제목 아래에 쓰는 것과 같다
    colors: {
        line: '--color-border-base',
        text: '--color-text-alt-2',
        hoverText: '--color-text-base',
        hoverBg: '--color-background-button-text-hover',
        focus: '--color-border-input-focus',
    },
});
