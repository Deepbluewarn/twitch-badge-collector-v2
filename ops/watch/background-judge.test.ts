import { describe, expect, it } from 'vitest';
import { judgeBackground, type BackgroundResult, type BackgroundRun } from './background-judge.ts';

const SOCKET = '소켓 경로', DOM = '화면 경로';
const row = (tab: string, over: Partial<BackgroundResult> = {}): BackgroundResult => ({ minutes: 30, tab, channel: '홍길동', sent: 5000, lostPane: 0, lostArchive: 0, socketClosed: 0, hidden: true, ...over });
const judge = (results: BackgroundResult[], resumed: BackgroundRun['resumed'] = { [SOCKET]: true, [DOM]: true }) => judgeBackground({ at: 1, version: '1.2.3', results, resumed });
const found = (r: ReturnType<typeof judge>) => r.findings.map((f) => [f.key, f.level]);

describe('숨긴 탭 수집 시험 판정', () => {
    it('빠진 채팅이 없으면 정상', () => { expect(judge([row(SOCKET), row(DOM)])).toEqual({ check: 'background', at: 1, status: 'ok', findings: [] }); });
    it('소켓 경로의 유실은 위험, 화면 경로는 참고', () => {
        const r = judge([row(SOCKET, { minutes: 10, sent: 2000 }), row(SOCKET, { lostPane: 40, lostArchive: 6 }), row(DOM, { lostPane: 40 })]);
        expect(found(r)).toEqual([[`background:pane:${SOCKET}`, 'risk'], [`background:archive:${SOCKET}`, 'risk'], [`background:pane:${DOM}`, 'info']]);
        expect(r.findings[0].lines?.slice(0, 2)).toEqual(['5000개 중 40개', '10분 0/2000, 30분 40/5000']);
    });
    it('0.1%까지는 봐준다', () => { expect(judge([row(SOCKET, { lostPane: 5 }), row(DOM)]).status).toBe('ok'); });
    it('앞으로 가져온 뒤 수집이 멈추면 사건', () => { expect(found(judge([row(SOCKET), row(DOM)], { [SOCKET]: false, [DOM]: true }))).toEqual([[`background:stopped:${SOCKET}`, 'risk']]); });
    it('채팅이 적거나 숨김이 풀렸으면 통과로 적지 않는다', () => {
        const one = judge([row(SOCKET, { sent: 100, lostPane: 50 }), row(DOM)]);
        expect([one.status, one.findings, one.unknownParts?.[0].part]).toEqual(['ok', [], SOCKET]);
        expect(judge([row(SOCKET, { hidden: false }), row(DOM, { sent: 10 })]).status).toBe('unknown');
        expect(judge([]).status).toBe('unknown');
    });
});
