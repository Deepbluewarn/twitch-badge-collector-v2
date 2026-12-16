import { describe, expect, it } from 'vitest';
import { jevLine, summarizeJev } from './jev-usage.ts';

const make = [
    { day: '2026-12-20', outcome: 'filled', hints: '', n: 6, calls: 15, ms: 12000 },
    { day: '2026-12-20', outcome: 'hint', hints: 'tab', n: 2, calls: 2, ms: 1000 },
    { day: '2026-12-20', outcome: 'hint', hints: 'action,tab', n: 1, calls: 1, ms: 500 },
    { day: '2026-12-20', outcome: 'unclear', hints: '', n: 1, calls: 2, ms: 1500 },
    { day: '2026-12-19', outcome: 'filled', hints: '', n: 1, calls: 3, ms: 2000 },
    { day: '2026-12-20', outcome: 'odd', hints: '', n: 9, calls: 0, ms: 0 },
];
const decision = [
    { day: '2026-12-20', decision: 'added', n: 4, edited: 1 },
    { day: '2026-12-20', decision: 'cancelled', n: 1, edited: 0 },
    { day: '2026-12-20', decision: 'abandoned', n: 2, edited: 0 },
];
const steps = [{ day: '2026-12-20', k: 1, n: 5 }, { day: '2026-12-20', k: 5, n: 1 }, { day: '2026-12-20', k: 20, n: 1 }];

describe('summarizeJev', () => {
    const u = summarizeJev(make, decision, steps, 0);
    const d = u.days.find((x) => x.day === '2026-12-20')!;
    it('날짜별 결과, 이유(여럿이면 각각), 결정, 분포. 모르는 결과는 버린다', () => {
        expect(u.days.map((x) => x.day)).toEqual(['2026-12-19', '2026-12-20']);
        expect(d.makes).toBe(10);
        expect(d.outcome).toEqual({ filled: 6, hint: 3, unclear: 1, error: 0 });
        expect(d.hints).toEqual({ tab: 3, action: 1 });
        expect(d.decision).toEqual({ added: 4, cancelled: 1, abandoned: 2, remade: 0 });
        expect(d.edited).toBe(1);
        expect(d.installs).toEqual({ 1: 5, 5: 1, 20: 1 });
        expect(d.avgCalls).toBe(2);
        expect(d.avgMs).toBe(1500);
    });
    it('일일 리포트 한 줄', () => {
        expect(jevLine(u, '2026-12-20')).toBe(
            'AI로 만들기 10번: 채움 60%, 만들지 않음 30%(없는 탭 3, 모으기/제외 모름 1), 조건 없음 10%, 오류 0%'
            + ' / 채운 것 중 추가 67%(고쳐서 25%), 취소 1, 떠남 2 / 설치 5곳, 5번 이상 1, 한도 1');
        expect(jevLine(u, '2026-12-18')).toBe('');
    });
});
