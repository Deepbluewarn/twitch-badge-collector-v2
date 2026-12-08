import { describe, expect, it } from 'vitest';
import { judgeJev, type JevRow } from './jev.ts';

const r = (outcome: string, n: number, status = ''): JevRow => ({ outcome, status, n });

describe('judgeJev', () => {
    it('실패가 적거나 성공에 묻히면 정상', () => {
        expect(judgeJev([r('ok', 20), r('jev_error', 2, '500')], [], 1).status).toBe('ok');
        expect(judgeJev([r('ok', 20), r('jev_error', 5, '500')], [], 1).status).toBe('ok');
    });

    it('실패가 30% 넘으면 위험, 성공이 없으면 깨짐', () => {
        const risk = judgeJev([r('ok', 5), r('edit_request', 1), r('jev_error', 2, '500'), r('jev_error', 2, '')], [], 1);
        expect(risk.findings.map((f) => [f.key, f.level])).toEqual([['jev:error', 'risk']]);
        expect(risk.findings[0].lines![0]).toBe('응답 코드: 500 2건, 연결 실패 2건');
        expect(judgeJev([r('jev_error', 3, '401')], [], 1).findings[0].level).toBe('broken');
    });

    it('오늘 전체 한도 거절은 위험, IP 한도 거절은 참고', () => {
        const rep = judgeJev([], [r('global_limit', 1), r('ip_limit', 4), r('user_limit', 9)], 1);
        expect(rep.findings.map((f) => [f.key, f.level])).toEqual([['jev:global', 'risk'], ['jev:ip', 'info']]);
        expect(rep.findings[1].lines![0]).toContain('사용자 한도 거절 9건');
    });
});
