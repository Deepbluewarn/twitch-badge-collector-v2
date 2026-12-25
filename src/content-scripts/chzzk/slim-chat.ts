import type { SlimChatHost } from '../base/slim-chat';
import type { PlatformHostConfig } from '@/platform/host-selectors';

const ASIDE = 'aside#aside-chatting';
const LIST = ':has([class*="_list_bottom_"])';
/** 채팅 목록보다 앞에 있는 배너 자리. 피버타임과 후원 보드를 번갈아 보인다 */
const SLOT = `${ASIDE} > [class*="_area_"]:has(~ * [class*="_list_bottom_"])`;

/**
 * 선택자는 OTA로 바꿀 수 있고, 없으면 여기 기본값.
 *
 * 채팅 위에 뜨는 것은 치지직 번들(2026-12-25)에서 확인했다. 고정 영역에는 고정 메시지, 승부예측, 파티 후원, 미션,
 * e스포츠와 스포츠 중계 정보가 들어가고, 그 위 배너 자리에 피버타임과 후원 보드가 들어간다.
 * 고정 메시지(_icon_pin_)는 공지라 접지 않는다. 새 종류가 생기면 접히지 않고 그대로 보인다.
 */
export const chzzkSlimChat = (sel: PlatformHostConfig['selectors']): SlimChatHost => {
    // 채팅 상자(사이드바의 자식)의 자식만. 채팅 상자 자신도 _exist_fixed_message_ 때문에 이 선택자에 걸린다
    const overlay = `${ASIDE} > * > ${sel.chatFixedOverlay ?? '[class*="_fixed_"]'}`;
    const card = (override: string | undefined, icon: string) => `${overlay} > ${override ?? `:has([class*="${icon}"])`}`;
    return {
        panel: ASIDE,
        list: `${ASIDE} > ${LIST}`,
        inputArea: sel.chatInputArea ?? `${ASIDE} > :has(textarea, #send_chat_or_donate):not(${LIST})`,
        inputPopup: '[role="dialog"], [role="alertdialog"]',
        ranking: sel.donationRanking ?? `${ASIDE} > :has([class*="_ranking_button_"]):not(${LIST})`,
        cards: {
            box: overlay,
            entries: `${overlay} > *`,
            items: [
                { label: 'slimChatPrediction', selector: card(sel.predictionCard, '_icon_vs_') },
                { label: 'slimChatMission', selector: card(sel.missionCard, '_mission_button_'), count: '[class*="_mission_button_"]' },
                { label: 'slimChatParty', selector: card(sel.partyCard, '_icon_party_') },
                { label: 'slimChatBroadcast', selector: card(sel.broadcastCard, '_icon_chart_') },
                { label: 'slimChatFever', selector: sel.feverCard ?? `${SLOT}:has([data-fever-card])` },
                { label: 'slimChatBoard', selector: sel.donationBoard ?? `${SLOT}:has([data-testid^="donation-board"])` },
            ],
        },
        // 선은 치지직이 채팅 제목과 입력 영역에 쓰는 것과 같다
        colors: {
            line: '--sem-color-border-neutral-weaker',
            text: '--sem-color-content-neutral-cool-base',
            hoverText: '--sem-color-content-neutral-cool-stronger',
            hoverBg: '--sem-color-surface-neutral-alpha-weakest',
            focus: '--sem-color-border-brand-base',
        },
    };
};
