// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { CHZZK_MIRROR, type MirrorPacket } from './chzzk-mirror';
import { TEMPLATE_SAMPLES } from './template-samples';
import { toChzzkChatView } from './chzzk-chat-view';
import { renderChzzkChat } from './chzzk-render';
import type { ChzzkSocketChat } from '@/platform/chzzk-socket';

const samples = Object.values(TEMPLATE_SAMPLES).flat();
// vitest는 CSS를 비워서 넘기므로 파일로 읽는다 (리포 루트에서 실행)
const css = readFileSync('src/render/chzzk-chat.css', 'utf8');

/** 샘플(정규화된 채팅)을 카나리가 넘기는 패킷 모양으로 */
function packetOf(chat: ChzzkSocketChat): MirrorPacket {
    return {
        type: chat.type,
        profile: chat.chatBgUntil ? { streamingProperty: { chatEffect: { chatBg: { until: chat.chatBgUntil } } } } : {},
        extras: chat.extras,
    };
}

describe('CHZZK_MIRROR', () => {
    it.each(CHZZK_MIRROR.map(m => [m.id, m] as const))('%s: 샘플이 있고, 그 샘플을 장식이 실린 패킷으로 보고 기대대로 그린다', (_, m) => {
        const s = samples.find(x => x.label === m.sample);
        expect(s, `template-samples에 ${m.sample}`).toBeDefined();
        const p = packetOf(s!.chat);
        expect(m.present(p)).toBe(true);
        expect(m.expect(p, s!.chat, toChzzkChatView(s!.chat))).toBe('');
    });

    it('장식이 없는 평범한 채팅, 후원에는 해당하지 않는다', () => {
        const plain = samples.find(x => x.label === 'badge_emoji')!.chat;
        const donation = samples.find(x => x.label === 'donation')!.chat;
        for (const m of CHZZK_MIRROR.filter(m => !['subscription-tier', 'channel-gift'].includes(m.id))) {
            expect(m.present(packetOf(plain)), m.id).toBe(false);
            expect(m.present(packetOf(donation)), m.id).toBe(false);
        }
    });

    it('기대와 다르면 이유를 한 줄로 낸다', () => {
        const streak = CHZZK_MIRROR.find(m => m.id === 'streak')!;
        const chat = samples.find(x => x.label === 'donation_streak')!.chat;
        expect(streak.expect(packetOf(chat), chat, { ...toChzzkChatView(chat), donation: undefined })).toBe('연속 후원 일수가 뷰 모델에 없음');
        const cheering = CHZZK_MIRROR.find(m => m.id === 'cheering')!;
        const p: MirrorPacket = { type: 1, profile: { streamingProperty: { chatEffect: { chatBg: { until: '2026-12-31T00:00:00' } } } }, extras: {} };
        expect(cheering.expect(p, { chatBgUntil: undefined }, toChzzkChatView(chat))).toContain('시각으로 읽지 못함 (string');
    });

    it('목록의 그림은 수집 창 CSS가 실제로 쓰는 그림이다', () => {
        for (const img of CHZZK_MIRROR.flatMap(m => m.images ?? [])) expect(css, img).toContain(`/glive/${img}`);
    });

    it('샘플마다 렌더러가 장식 표시를 단다', () => {
        const cls: Record<string, string> = {
            // 파티 후원은 미션 참여 카드 모양을 같이 쓴다
            party: 'tbc-chat--participation', streak: 'tbc-chat--streak', event: 'tbc-chat--event', cheering: 'tbc-chat--cheering',
            'subscription-tier': 'tbc-chat--tier2', 'channel-gift': 'tbc-chat--channel-gift',
            'viewer-gift': 'tbc-chat--gift',
        };
        for (const m of CHZZK_MIRROR) {
            const el = renderChzzkChat(samples.find(x => x.label === m.sample)!.chat);
            expect(el.classList.contains(cls[m.id]), m.id).toBe(true);
            // 수집 창 CSS에 그 표시의 규칙이 있다
            expect(css, m.id).toContain(`.${cls[m.id]}`);
        }
    });
});
