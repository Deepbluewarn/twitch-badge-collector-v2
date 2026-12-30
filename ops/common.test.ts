import { describe, expect, it } from 'vitest';
import { SITE, STORE, reportBody, visitsText } from './common.ts';

describe('사이트 방문 집계', () => {
    it('사이트 조회는 어떤 항목을 묻든 확인된 봇 화면만 뺀다', () => {
        for (const dims of [[], ['date'], ['country', 'pagePath']]) {
            expect(reportBody(SITE, ['yesterday', 'today'], dims, ['sessions'])).toMatchObject({
                dimensions: dims.map((name) => ({ name })),
                dimensionFilter: { notExpression: { filter: { fieldName: 'screenResolution', inListFilter: { values: ['1600x1600'] } } } },
            });
        }
    });

    it('스토어 조회는 거르지 않는다', () => {
        expect(reportBody(STORE, ['yesterday', 'today'], ['date'], ['sessions'])).not.toHaveProperty('dimensionFilter');
    });

    it('머문 방문을 앞에, 전체 방문을 괄호에 적는다', () => {
        expect(visitsText(43, 115)).toBe('43 (115)');
    });
});
