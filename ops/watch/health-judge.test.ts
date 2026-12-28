import { describe, expect, it } from 'vitest';
import { UNREGISTERED, harvestAge, judgeInfo, judgePublishRuns, judgeServices, type WorkflowRun } from './health-judge.ts';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const H = 3_600_000;

describe('judgeServices', () => {
    it('등록이 지워진 서비스도 멈춘 것으로 본다 (10-25 harvester)', () => {
        const f = judgeServices([{ name: 'badge-harvester', state: UNREGISTERED }, { name: 'badge-dashboard', state: 'active' }, { name: 'badge-mentions', state: 'failed' }]);
        expect(f.map((x) => x.key)).toEqual(['heartbeat:service:badge-harvester', 'heartbeat:service:badge-mentions']);
    });
});

describe('harvestAge', () => {
    it('한 시간 넘게 새 채팅이 없으면 알린다', () => {
        expect(harvestAge([NOW - 5 * H, NOW - 60_000], NOW)).toBeUndefined();
        expect(harvestAge([NOW - 5 * H, NOW - 2 * H], NOW)).toContain('120분째');
        expect(harvestAge([], NOW)).toBeDefined();
    });
});

describe('judgeInfo', () => {
    it('읽지 못한 부분만 확인 못 함으로 남긴다', () => {
        expect(judgeInfo({ a: undefined, b: '503' }, NOW).unknownParts).toEqual([{ part: 'b', note: '503' }]);
        expect(judgeInfo({ a: undefined }, NOW).unknownParts).toBeUndefined();
    });
});

describe('judgePublishRuns', () => {
    const run = (hoursAgo: number, conclusion: string | null, over: Partial<WorkflowRun> = {}): WorkflowRun => ({
        event: 'workflow_dispatch', status: conclusion ? 'completed' : 'in_progress', conclusion, display_title: 'Scheduled Publish', created_at: new Date(NOW - hoursAgo * H).toISOString(), html_url: 'u', ...over,
    });
    const keys = (runs: WorkflowRun[]) => judgePublishRuns({ 'scheduled-publish.yml': runs }, NOW).findings.map((f) => f.key);

    it('마지막 배포가 실패하면 위험, 다시 성공하면 닫힌다', () => {
        expect(keys([run(1, 'failure'), run(25, 'success')])).toEqual(['publish-result:scheduled-publish.yml:Scheduled Publish']);
        expect(keys([run(1, 'success'), run(25, 'failure')])).toEqual([]);
    });
    it('Chrome을 건너뛴 예비 실행의 성공은 앞의 실패를 덮지 않는다', () => {
        expect(keys([run(1, 'success', { event: 'schedule' }), run(4, 'failure')])).toHaveLength(1);
        // ovm이 실행하지 못한 날의 예약은 실제로 배포한다
        expect(keys([run(1, 'success', { event: 'schedule' }), run(28, 'failure')])).toEqual([]);
    });
    it('Firefox만 낸 실행의 성공은 전체 배포의 실패를 덮지 않고, 도는 중인 것은 세지 않는다', () => {
        expect(keys([run(0, null), run(1, 'success', { display_title: 'Scheduled Publish (Firefox)' }), run(4, 'failure')])).toHaveLength(1);
    });
});
