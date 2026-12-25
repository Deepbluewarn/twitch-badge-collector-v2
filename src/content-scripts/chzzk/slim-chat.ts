import type { SlimChatHost } from '../base/slim-chat';
import type { PlatformHostConfig } from '@/platform/host-selectors';

const ASIDE = 'aside#aside-chatting';
const LIST = ':has([class*="_list_bottom_"])';

/** 선택자는 OTA로 바꿀 수 있고, 없으면 여기 기본값 */
export const chzzkSlimChat = (sel: PlatformHostConfig['selectors']): SlimChatHost => ({
    panel: ASIDE,
    list: `${ASIDE} > ${LIST}`,
    inputArea: sel.chatInputArea ?? `${ASIDE} > :has(textarea, #send_chat_or_donate):not(${LIST})`,
    ranking: sel.donationRanking ?? `${ASIDE} > :has([class*="_ranking_button_"]):not(${LIST})`,
    cards: {
        overlay: sel.chatFixedOverlay ?? '[class*="_fixed_"]',
        prediction: sel.predictionCard ?? ':has([class*="_icon_vs_"])',
        mission: sel.missionCard ?? ':has([class*="_mission_button_"])',
    },
    // 선은 치지직이 채팅 제목과 입력 영역에 쓰는 것과 같다
    colors: {
        line: '--sem-color-border-neutral-weaker',
        text: '--sem-color-content-neutral-cool-base',
        hoverText: '--sem-color-content-neutral-cool-stronger',
        hoverBg: '--sem-color-surface-neutral-alpha-weakest',
        focus: '--sem-color-border-brand-base',
    },
});
