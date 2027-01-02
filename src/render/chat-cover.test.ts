// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { applyBlindToHtml, cleanbotText, coverBlocked, foldRevealed, isCovered, revealCleanbot } from './chat-cover';

const native = '<div class="_item_1"><div class="_chatting_message_1"><button>영희</button><span class="_text_1">나쁜 <img src="https://a/b.png"> 말</span></div></div>';
const built = '<div class="tbc-chat"><span class="tbc-chat-nick">영희</span><span class="tbc-chat-text">나쁜 말</span></div>';
const card = '<div class="_item_1"><button>영희</button><p class="_text_dn_4">나쁜 말</p><strong>1000</strong></div>';
const textOf = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent; };

describe('applyBlindToHtml', () => {
    it.each([['원본 줄', native], ['직접 그린 줄', built], ['본문 자리를 모르는 줄', card]])('%s: 원문을 없애고 닉네임은 남긴다', (_, html) => {
        const out = applyBlindToHtml(html, '영희', { blindType: 'HIDDEN' });
        expect(textOf(out)).toContain('영희');
        expect(textOf(out)).toContain('블라인드 처리된 메시지입니다');
        expect(out).not.toMatch(/나쁜|b\.png/);
        expect(isCovered(out)).toBe(true);
        expect(applyBlindToHtml(out, '영희', { blindType: 'BLIND' })).toBe(out);
    });
    it('해제하면 함께 온 원문을 넣는다. 원문의 태그는 글자로 넣는다', () => {
        const out = applyBlindToHtml(applyBlindToHtml(built, '영희', { blindType: 'HIDDEN' }), '영희',
            { blindType: 'CANCEL', message: { content: '돌아온 <b>글</b>', emojis: {} } });
        expect(textOf(out)).toBe('영희돌아온 <b>글</b>');
    });
    it('클린봇은 접고, 해제하면 편다', () => {
        const out = applyBlindToHtml(native, '영희', { blindType: 'CBOTBLIND' });
        expect(out).toContain('<summary>클린봇이 부적절한 표현을 감지했습니다</summary>');
        expect(applyBlindToHtml(out, '영희', { blindType: 'CANCEL' })).toBe(native);
    });
    it('가린 적 없는 채팅의 해제는 아무것도 바꾸지 않는다', () => {
        expect(applyBlindToHtml(built, '영희', { blindType: 'CANCEL' })).toBe(built);
    });
});

describe('coverBlocked', () => {
    it.each([['원본 줄', native], ['직접 그린 줄', built]])('%s: 접었다가 그대로 편다', (_, html) => {
        const out = coverBlocked(html, '영희', true);
        expect(out).toContain('<summary>차단한 사용자의 채팅입니다</summary>');
        expect(coverBlocked(out, '영희', true)).toBe(out);
        expect(coverBlocked(out, '영희', false)).toBe(html);
    });
    it('본문 자리를 모르면 줄 전체를 접는다', () => {
        const d = document.createElement('div');
        d.innerHTML = coverBlocked(card, '영희', true);
        d.querySelector('details > i')!.remove();
        expect(d.textContent).toBe('영희: 차단한 사용자의 채팅입니다');
    });
    it('매니저가 가린 채팅은 그대로 둔다', () => {
        const blind = applyBlindToHtml(built, '영희', { blindType: 'HIDDEN' });
        expect(coverBlocked(blind, '영희', true)).toBe(blind);
    });
});

describe('클린봇이 가린 채팅 펴기', () => {
    const FOLDED = '<div class="tbc-chat tbc-chat--cleanbot"><span class="tbc-chat-text"><details class="tbc-chat-cleanbot"><summary>가림</summary><i>원문</i></details></span></div>';
    const el = (html: string) => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild as HTMLElement; };
    it('일반 채팅처럼 원문만 남긴다', () => {
        const root = el(revealCleanbot(FOLDED));
        expect(root.textContent).toBe('원문');
        expect(root.querySelector('details, i')).toBeNull();
        expect(root.classList.contains('tbc-chat--cleanbot')).toBe(false);
        expect(isCovered(root.outerHTML)).toBe(false);
        expect(cleanbotText(FOLDED)).toBe('원문');
    });
    it('차단한 사용자와 운영자가 가린 채팅은 펴지 않는다', () => {
        const blocked = coverBlocked('<div><span class="tbc-chat-text">원문</span></div>', '가', true);
        expect(revealCleanbot(blocked)).toContain('<details');
        expect(cleanbotText(blocked)).toBe('');
        const blinded = applyBlindToHtml(FOLDED, '가', { blindType: 'HIDDEN' } as never);
        expect(revealCleanbot(blinded)).not.toContain('원문');
    });
    it('편 줄을 화면에서 다시 읽으면 접은 모양으로 되돌린다', () => {
        const root = el(revealCleanbot(FOLDED));
        foldRevealed(root);
        expect(root.querySelector('details.tbc-chat-cleanbot > i')!.textContent).toBe('원문');
        expect(root.classList.contains('tbc-chat--cleanbot')).toBe(true);
        const opened = el(FOLDED.replace('<details', '<details open=""'));
        foldRevealed(opened);
        expect(opened.querySelector('details')!.hasAttribute('open')).toBe(false);
    });
});
