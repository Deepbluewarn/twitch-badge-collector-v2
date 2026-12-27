import { describe, it, expect } from 'vitest';
import { buildTemplates, detectLook, movePiece, withArrange, DEFAULT_ARRANGE, SEQS, type TemplateLook, upgradeLegacyLook, DEFAULT_CHZZK_TEMPLATES, DEFAULT_LOOK, LOOK_LAYOUTS, LOOK_SIZES } from './chzzk-templates';
import { validateTemplate } from './template-store';

const ALL = LOOK_LAYOUTS.flatMap(layout => [true, false].flatMap(badges => LOOK_SIZES.map(size => ({ layout, badges, size }))));

describe('buildTemplates', () => {
    it('기본 모양이 기본 템플릿', () => {
        expect(buildTemplates(DEFAULT_LOOK)).toEqual(DEFAULT_CHZZK_TEMPLATES);
    });

    it('모든 조합이 문법 오류 없이 만들어진다', () => {
        for (const look of ALL) for (const src of Object.values(buildTemplates(look))) expect(validateTemplate(src)).toEqual({ ok: true });
    });

    it('배지 숨김이면 어느 종류에도 배지가 없다', () => {
        for (const src of Object.values(buildTemplates({ ...DEFAULT_LOOK, badges: false }))) expect(src).not.toContain('{{#badges}}');
    });

    it('배치는 일반 채팅만 바꾼다', () => {
        const a = buildTemplates(DEFAULT_LOOK);
        const b = buildTemplates({ ...DEFAULT_LOOK, layout: 'bubble' });
        expect(b.chat).not.toBe(a.chat);
        expect(b.donation).toBe(a.donation);
    });
});

describe('detectLook', () => {
    it('만든 템플릿에서 모양을 거꾸로 찾는다', () => {
        for (const look of ALL) expect(detectLook(buildTemplates(look))).toEqual(look);
    });

    it('한 종류라도 고쳤으면 null', () => {
        expect(detectLook({ ...DEFAULT_CHZZK_TEMPLATES, gift: '<b>{{nickname}}</b>' })).toBeNull();
    });
});

describe('조각 순서', () => {
    const at = (html: string, ...keys: string[]) => keys.map(k => html.indexOf(k));
    const asc = (n: number[]) => n.every((x, i) => x >= 0 && (i === 0 || x > n[i - 1]));

    it('기본 순서로 되돌리면 순서를 적지 않은 모양과 같다', () => {
        expect(withArrange({ ...DEFAULT_LOOK, arrange: { seq: SEQS[5], colon: true } }, DEFAULT_ARRANGE)).toEqual(DEFAULT_LOOK);
        expect(new Set(SEQS.map(s => s.join())).size).toBe(24);
    });
    it('순서, 콜론, 배치의 모든 조합이 올바른 템플릿이고 거꾸로 찾아진다. 본문은 늘 있다', () => {
        for (const layout of LOOK_LAYOUTS) for (const seq of SEQS) for (const colon of [false, true]) {
            const look = withArrange<TemplateLook>({ layout, badges: true, size: 'normal' }, { seq, colon });
            const built = buildTemplates(look);
            expect(validateTemplate(built.chat)).toEqual({ ok: true });
            expect(built.chat).toContain('{{{messageHtml}}}');
            expect(detectLook(built)).toEqual(look);
            expect(built.donation).toBe(DEFAULT_CHZZK_TEMPLATES.donation);
        }
    });
    it('간격용 class는 순서를 바꾼 모양에만 붙고, 간격 CSS는 그 class에만 건다', async () => {
        expect(buildTemplates(DEFAULT_LOOK).chat).not.toContain('tbc-chat-moved');
        expect(buildTemplates({ ...DEFAULT_LOOK, arrange: { ...DEFAULT_ARRANGE, colon: true } }).chat).not.toContain('tbc-chat-moved');
        expect(buildTemplates({ ...DEFAULT_LOOK, arrange: movePiece(DEFAULT_ARRANGE, 'time', 'after') }).chat).toContain('tbcv2-chat-time tbc-chat-moved');
        const { readFileSync } = await import('node:fs');
        expect(readFileSync('src/render/chzzk-chat.css', 'utf8')).not.toMatch(/span\.tbc-chat-text \+ \*/);
    });
    it('시각을 맨 뒤로, 닉네임을 본문 뒤로 옮긴다', () => {
        const last = movePiece(DEFAULT_ARRANGE, 'time', 'after');
        expect(last.seq).toEqual(['badge', 'nick', 'text', 'time']);
        const { chat } = buildTemplates({ ...DEFAULT_LOOK, layout: 'stacked', arrange: movePiece(last, 'nick', 'after', 'text') });
        expect(asc(at(chat, 'tbc-chat-badge', 'messageHtml', 'tbc-chat-nick', 'tbcv2-chat-time'))).toBe(true);
        expect(movePiece(DEFAULT_ARRANGE, 'badge', 'after', 'nick').seq).toEqual(['time', 'nick', 'badge', 'text']);
        expect(movePiece(DEFAULT_ARRANGE, 'nick', 'before', 'nick')).toEqual(DEFAULT_ARRANGE);
    });
});

describe.each(['v2.36', 'v2.35', 'v2.32', 'v2.27', 'v2.24'] as const)('예전 기본 템플릿 (%s)', (legacy) => {
    it('예전 템플릿으로 만든 모양도 같은 모양으로 알아본다', () => {
        for (const look of ALL) expect(detectLook(buildTemplates(look, legacy))).toEqual(look);
    });

    it('지금 템플릿으로 바꾼다', () => {
        const look = { ...DEFAULT_LOOK, badges: false };
        expect(upgradeLegacyLook(buildTemplates(look, legacy))).toEqual(buildTemplates(look));
    });

    it('지금 모양이나 직접 고친 템플릿은 그대로 둔다', () => {
        expect(upgradeLegacyLook(DEFAULT_CHZZK_TEMPLATES)).toBeNull();
        expect(upgradeLegacyLook({ ...buildTemplates(DEFAULT_LOOK, legacy), chat: '<b>{{nickname}}</b>' })).toBeNull();
    });
});

describe('v2.36 기본 템플릿', () => {
    it('후원만 다르다 (영상 후원 표시가 없었다)', () => {
        for (const look of ALL) {
            const { donation: old, ...rest } = buildTemplates(look, 'v2.36');
            const { donation: cur, ...now } = buildTemplates(look);
            expect(rest).toEqual(now);
            expect(old).not.toContain('donation.video');
            expect(cur).toContain('donation.video');
        }
    });
});

describe('v2.35 기본 템플릿', () => {
    it('v2.36과 구독, 선물만 다르다 ("○○님이 / 문장" 두 줄이 아니었다)', () => {
        for (const look of ALL) {
            const old = buildTemplates(look, 'v2.35');
            const cur = buildTemplates(look, 'v2.36');
            expect(old.chat).toBe(cur.chat);
            expect(old.donation).toBe(cur.donation);
            for (const k of ['subscription', 'gift'] as const) {
                expect(old[k]).not.toContain('tbc-chat-sentence');
                expect(cur[k]).toContain('tbc-chat-sentence');
            }
        }
    });
});

describe('v2.32 기본 템플릿', () => {
    it('v2.35와 후원만 다르다 (파티 후원 갈래와 연속 후원이 없었다)', () => {
        for (const look of ALL) {
            const old = buildTemplates(look, 'v2.32');
            const cur = buildTemplates(look, 'v2.35');
            expect(old.chat).toBe(cur.chat);
            expect(old.subscription).toBe(cur.subscription);
            expect(old.gift).toBe(cur.gift);
            expect(old.donation).not.toBe(cur.donation);
            expect(old.donation).not.toContain('donation.party');
            expect(old.donation).not.toContain('donation.streakDays');
            expect(cur.donation).toContain('donation.party');
            expect(cur.donation).toContain('donation.streakDays');
        }
    });
});
