import { describe, expect, it } from 'vitest';
import { chatCssDependencies, diffSignals, extractSignals, MIRRORED_KIND, mirrorDrift, mirrorFieldDependencies, mirroredRules, type BundleSignals } from './bundle.ts';
import { CHZZK_MIRROR } from '../../src/render/chzzk-mirror.ts';

// 2026-12-10 번들에서 뽑은 규칙 모양 (해시는 배포마다 바뀐다)
const css = (h: string, x = 'contain') => [
    `._container_${h}_1{padding:10px}`,
    `._container_${h}_1._is_continuous_${h}_27{background-image:url(https://ssl.pstatic.net/static/nng/glive/image/bg_fire_pc.png);background-size:${x}}`,
    `._container_${h}_1._event_${h}_36{min-height:calc(80px * var(--chat-scale,1))}`,
    `._event_image_${h}_120{width:80px;height:80px}`,
    `._description_${h}_100{font-size:13px}`,
    `._event_zzzzz_3{color:red}`,
    `._container_jbnq0_1:not(._is_overlay_jbnq0_1)._type_cheering_jbnq0_36{border-radius:8px;padding:1px}`,
    `@media (max-width:600px){._container_xj5f8_7:before{background:url(https://ssl.pstatic.net/static/nng/glive/chatting/silver_medal_image.png)}}`,
    `._other_aaaaa_1{color:blue}`,
].join('');

const signals = (mirrored?: string[]): BundleSignals => ({
    files: [], cssNames: ['_a_'], msgTypes: { TEXT: 1 }, socketCmds: {}, eventTypes: [], apiPaths: ['/x'],
    ...(mirrored ? { mirroredRules: mirrored } : {}),
});

describe('mirroredRules', () => {
    it('기준 class로 찾은 모듈의 규칙과 그림 주소가 든 규칙을 해시 없이 모은다', () => {
        const rules = mirroredRules(css('120bf'));
        expect(rules).toContain('._container_._is_continuous_{background-image:url(https://ssl.pstatic.net/static/nng/glive/image/bg_fire_pc.png);background-size:contain}');
        expect(rules).toContain('._container_._event_{min-height:calc(80px * var(--chat-scale,1))}');
        expect(rules).toContain('._event_image_{width:80px;height:80px}');
        expect(rules).toContain('._description_{font-size:13px}');
        expect(rules).toContain('._container_:not(._is_overlay_)._type_cheering_{border-radius:8px;padding:1px}');
        expect(rules).toContain('._container_:before{background:url(https://ssl.pstatic.net/static/nng/glive/chatting/silver_medal_image.png)}');
        // 다른 모듈의 같은 이름(_event_)이나 상관없는 규칙은 넣지 않는다
        expect(rules.join('\n')).not.toContain('color:red');
        expect(rules.join('\n')).not.toContain('color:blue');
        expect(rules.join('\n')).not.toContain('padding:10px');
    });

    it('해시만 바뀌면 같고, 본문이 바뀌면 다르다', () => {
        expect(mirroredRules(css('abcde'))).toEqual(mirroredRules(css('120bf')));
        expect(mirroredRules(css('abcde', 'cover'))).not.toEqual(mirroredRules(css('120bf')));
    });
});

describe('diffSignals — 따라 한 규칙', () => {
    it('바뀐 규칙을 따로 된 종류로 내놓는다', () => {
        const diff = diffSignals(signals(['a{x:1}']), signals(['a{x:2}']));
        expect(diff.added[MIRRORED_KIND]).toEqual(['a{x:2}']);
        expect(diff.removed[MIRRORED_KIND]).toEqual(['a{x:1}']);
    });

    it('옛 기록(규칙 없음)과는 비교하지 않는다', () => {
        expect(diffSignals(signals(), signals(['a{x:1}'])).added[MIRRORED_KIND]).toBeUndefined();
    });
});

describe('chatCssDependencies', () => {
    const chatCss = `.a{background:url("https://ssl.pstatic.net/static/nng/glive/image/bg_fire_pc.png") bottom}
.b{color:var(--sem-color-surface-brand-weaker, #11382c);--x:var(--tbc-card-bg)}
.c{background:url("https://ssl.pstatic.net/static/nng/glive/chatting/gone.png")}`;

    it('그림 주소와 host 변수 이름이 번들에 있는지 본다 (우리 변수는 빼고)', () => {
        const deps = chatCssDependencies(chatCss, ':root{--sem-color-surface-brand-weaker:#11382c}._x_{background:url(https://ssl.pstatic.net/static/nng/glive/image/bg_fire_pc.png)}', '');
        expect(deps).toEqual([
            { kind: '그림 주소', name: 'chatting/gone.png', where: 'chzzk-chat.css', found: false },
            { kind: '그림 주소', name: 'image/bg_fire_pc.png', where: 'chzzk-chat.css', found: true },
            { kind: 'CSS 변수', name: '--sem-color-surface-brand-weaker', where: 'chzzk-chat.css', found: true },
        ]);
    });
});

describe('mirrorFieldDependencies', () => {
    it('장식 목록의 데이터 필드마다 번들에 이름이 있는지', () => {
        const deps = mirrorFieldDependencies('t.continuousDonationDays?t.continuousDonationDays:0;e.extras.partyName');
        expect(deps).toHaveLength(CHZZK_MIRROR.flatMap((m) => m.fields).length);
        expect(deps.find((d) => d.name === 'continuousDonationDays')).toMatchObject({ found: true, where: 'chzzk-mirror streak' });
        expect(deps.find((d) => d.name === 'partyName')!.found).toBe(true);
        expect(deps.find((d) => d.name === 'giftTierNo')!.found).toBe(false);
    });
});

describe('mirrorDrift', () => {
    it('기준에 없던 규칙과 사라진 규칙', () => {
        expect(mirrorDrift(['a', 'b'], ['b', 'c'])).toEqual({ added: ['c'], removed: ['a'] });
        expect(mirrorDrift(['a'], ['a'])).toEqual({ added: [], removed: [] });
    });
});

describe('extractSignals — 후원 카드 갈래와 채팅 번역 키', () => {
    it('donationType switch의 case와 live_chatting_ 키를 모은다', () => {
        const js = 'case bv.DONATION:switch(e?.extras?.donationType){case`PARTY`:return a;case`MISSION`:return b;default:return null}'
            + 'switch(x){case`NOT_DONATION`:1}$t(`live_chatting_add_cheese.party`);$t(`live_chatting_message.donation_label_video`)';
        const s = extractSignals([{ url: 'https://ssl.pstatic.net/static/nng/glive/resource/p/static/js/a.js', text: js }]);
        expect(s.donationTypes).toEqual(['MISSION', 'PARTY']);
        expect(s.chatKeys).toEqual(['live_chatting_add_cheese.party', 'live_chatting_message.donation_label_video']);
    });
});
