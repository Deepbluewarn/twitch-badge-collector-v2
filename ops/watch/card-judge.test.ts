import { describe, expect, it } from 'vitest';
import { cardFile, cardFindings, pendingCards, type CardAnswer } from './card-judge.ts';
import { reconcile } from './incidents.ts';
import { isIssueWorthy, issueBody, planIssues } from './issues.ts';

const packet = { cmd: 93102, item: { msgTypeCode: 77 } };
const answer = (over: Partial<CardAnswer> = {}): CardAnswer => ({ at: 0, drawn: true, packet, html: '<div class="_x_1_2">', css: '._x_1_2 { color: red }', shot: 'card-type-77.png', ...over });
const DAY = 86_400_000;

describe('새 채팅 카드', () => {
    it('안 넣어 본 종류만, 그리지 않던 것은 일주일 뒤 다시', () => {
        const packets = { 'type:77': { ...packet, at: 0 }, 'donation:PARTY': { ...packet, at: 0 } };
        expect(pendingCards(packets, {}, 0)).toEqual(['type:77']);
        expect(pendingCards(packets, { 'type:77': answer() }, 30 * DAY)).toEqual([]);
        expect(pendingCards(packets, { 'type:77': answer({ drawn: false }) }, DAY)).toEqual([]);
        expect(pendingCards(packets, { 'type:77': answer({ drawn: false }) }, 8 * DAY)).toEqual(['type:77']);
    });
    it('그리는 것만 이슈로 열고, 구현하면 닫는다', () => {
        const report = (state: Record<string, CardAnswer>) => ({ check: 'card', at: 1, status: 'issue' as const, findings: cardFindings(state) });
        const empty = { startedAt: 0, open: {}, blind: {}, recent: {} };
        const { ledger, alerts } = reconcile(empty, [report({ 'type:77': answer(), 'type:78': answer({ drawn: false }) })], 1);
        expect(alerts.map((a) => a.key)).toEqual(['card:type:77', 'card-hidden:type:78']);
        expect(planIssues(ledger.open, {}, new Map()).create.map((i) => i.key)).toEqual(['card:type:77']);
        expect(isIssueWorthy(ledger.open['card-hidden:type:78'])).toBe(false);
        // HANDLED_RARE에 있는 종류는 정답이 남아 있어도 사건이 아니다
        expect(cardFindings({ 'donation:PARTY': answer() })).toEqual([]);
        const ref = { number: 5, url: 'u' };
        expect(planIssues({}, { 'card:donation:PARTY': ref }, new Map()).close).toEqual([['card:donation:PARTY', ref]]);
    });
    it('그리다 멈춘 것도 이슈로 열고, 다시 넣지 않는다', () => {
        const state = { shop: answer({ drawn: false, crashed: true, html: undefined, css: undefined, shot: undefined }) };
        const [f] = cardFindings(state);
        expect([f.key, f.title]).toEqual(['card:shop', '새 채팅 카드: shop (정답을 뽑지 못함)']);
        expect(issueBody({ ...f, check: 'card', lines: f.lines!, firstSeen: 0, lastSeen: 0, lastNotified: 0 }, 1).body).not.toContain('HTML');
        expect(pendingCards({ shop: { ...packet, at: 0 } }, state, 30 * DAY)).toEqual([]);
    });
    it('이슈에 데이터, HTML, CSS, 그림 주소, 표시가 있고 길면 자른다', () => {
        const [f] = cardFindings({ 'type:77': answer({ html: 'h'.repeat(50_000), css: 'c'.repeat(90_000), tried: ['x'], variants: Array.from({ length: 20 }, (_, i) => ({ label: `payAmount = ${i}`, html: 'v'.repeat(9000), css: 'w'.repeat(9000), shot: `card-type-77-${i + 1}.png` })) }) });
        const { title, body } = issueBody({ ...f, check: 'card', lines: f.lines!, firstSeen: 0, lastSeen: 0, lastNotified: 0 }, 1);
        expect(title).toBe('새 채팅 카드: type:77');
        for (const s of ['### payAmount = 3', '/looks/card-type-77-4.png', '"msgTypeCode": 77', '/looks/card-type-77.png', 'HANDLED_RARE에 `type:77`', '<!-- ops-alert key: card:type:77 -->']) expect(body).toContain(s);
        expect(body.length).toBeLessThan(65_536);
        expect(cardFile('donation:NEW/../x')).toMatch(/^[\w-]+\.png$/);
    });
});
