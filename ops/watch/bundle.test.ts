import { describe, expect, it } from 'vitest';
import { chatCssDependencies, diffSignals, MIRRORED_KIND, mirroredRules, type BundleSignals } from './bundle.ts';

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
