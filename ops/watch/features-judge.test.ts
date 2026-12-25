import { describe, expect, it } from 'vitest';
import { judgeFeatures, type PlaywrightReport } from './features-judge.ts';

const t = (status: string, ids: string[], extra: object = {}) => ({ status, expectedStatus: 'passed', annotations: ids.map((description) => ({ type: 'covers', description })), results: [{ status: 'passed' }], ...extra });
const report = (...tests: object[]) => ({ suites: [{ title: 'pane.spec.ts', specs: tests.map((x, i) => ({ title: `시험${i}`, file: 'pane.spec.ts', line: i + 1, tests: [x] })) }] }) as unknown as PlaywrightReport;

describe('기능 전수 시험 판정', () => {
    it('실패한 시험이 맡은 기능마다 사건 하나, 같은 기능은 합친다', () => {
        const fail = { results: [{ status: 'failed', error: { message: '\u001b[31mError: 버튼 없음\u001b[39m\n자세히' }, annotations: [{ type: 'url', description: 'https://chzzk.naver.com/live/a' }] }] };
        const r = judgeFeatures(report(t('unexpected', ['capture', 'clear'], fail), t('unexpected', ['capture'], fail), t('expected', ['ratio'])), 'live');
        expect(r.findings.map((f) => f.key)).toEqual(['features:live:capture', 'features:live:clear']);
        expect(r.findings[0].title).toBe('기능 시험 실패 (실제 방송): 채팅 캡처');
        expect(r.findings[0].lines!.join('\n')).toContain('Error: 버튼 없음 자세히');
        expect(r.findings[0].lines).toContain('https://chzzk.naver.com/live/a');
        expect([r.passed, r.failed]).toEqual([1, 2]);
    });
    it('다시 해서 된 것은 사건이 아니고 따로 적는다', () => {
        const r = judgeFeatures(report(t('flaky', ['ratio'])), 'live');
        expect(r.findings).toEqual([]);
        expect(r.flaky).toHaveLength(1);
    });
    it('방송을 못 찾아 건너뛴 것은 확인 못 함이라 열린 사건을 닫지 않는다', () => {
        const skip = t('skipped', ['ratio']);
        skip.annotations.push({ type: 'skip', description: '방송을 찾지 못함' });
        expect(judgeFeatures(report(skip), 'live').unknownParts).toEqual([{ part: 'live:ratio', note: '방송을 찾지 못함' }]);
    });
    it('알려진 결함은 사건이 아니고, 고쳐지면 알린다', () => {
        expect(judgeFeatures(report(t('expected', ['persistence'], { expectedStatus: 'failed' })), 'full')).toMatchObject({ findings: [], known: [expect.any(String)] });
        expect(judgeFeatures(report(t('unexpected', ['persistence'], { expectedStatus: 'failed' })), 'full').findings[0].lines!.join()).toContain('고쳐졌다');
    });
    it('시험이 하나도 없으면 이상 없음으로 넘기지 않는다', () => {
        expect(() => judgeFeatures({ suites: [], errors: [{ message: '빌드 실패' }] }, 'live')).toThrow('빌드 실패');
    });
});
