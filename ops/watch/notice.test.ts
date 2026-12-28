import { readFileSync, readdirSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { BLIND_AFTER, type Alert } from './incidents.ts';
import { JOB_NAME, noticeLines, noticeOf, subject } from './notice.ts';

const alert = (key: string, over: Partial<Alert> = {}): Alert => ({ at: 0, state: 'open', key, check: '', level: 'risk', title: '', lines: [], firstSeen: 0, ...over });
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** 코드에서 사건 key를 모은다. 바뀌는 부분(${...})은 x로 */
const keys = [...new Set([
    ...readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'notice.ts').map((f) => read(f)),
    read('../spike-alert.ts'), read('../../scripts/canary/judge.ts'),
].flatMap((src) => [...src.matchAll(/(?:\bkey: |\badd\()(['`])([a-z-]+:(?:\$\{[^}]*\}|(?!\1).)*)\1/g)].map((m) => m[2].replace(/\$\{[^}]*\}/g, 'x'))))];

describe('알림 문구', () => {
    it('사건마다 문구가 있다. 새 사건을 만들면 notice.ts에 더한다', () => {
        expect(keys.length).toBeGreaterThan(25);
        expect(keys.filter((k) => noticeOf(alert(k)) === undefined)).toEqual([]);
    });
    it('감시 작업마다 이름이 있다', () => {
        const jobs = [...read('./heartbeat.ts').matchAll(/\{ job: '([\w-]+)'/g)].map((m) => m[1]);
        expect([...jobs, ...Object.keys(BLIND_AFTER)].filter((j) => !JOB_NAME[j])).toEqual([]);
    });
    it('개발자용 이름이 문구에 나오지 않는다', () => {
        const text = keys.flatMap((k) => noticeLines(alert(k), 1)).join('\n');
        expect(text).not.toMatch(/undefined|mirror|selector|type \d|chatRoom|harvester|카나리|canary|\brev\b/);
    });
    it('어디: 무슨 일, 숫자, 할 일 순서로 세 줄까지', () => {
        const a = alert('main:render:badges', { title: '수집 창이 배지 그림을(를) 제대로 안 그림: 37건 중 5건', lines: ['type 10 5건', 'x'], issue: 'https://github.com/a/b/issues/99' });
        expect(noticeLines(a, 0)).toEqual(['**🟡 치지직 수집 창: 일부 채팅에 배지가 표시되지 않음**', '37건 중 5건, 후원', '→ [이슈 #99](<https://github.com/a/b/issues/99>)']);
        expect(noticeLines({ ...a, state: 'recur' }, 72 * 3_600_000)[0]).toContain('(3일째)');
        expect(noticeLines({ ...a, state: 'resolved' }, 3_600_000)).toEqual(['**🟢 해결, 치지직 수집 창: 일부 채팅에 배지가 표시되지 않음**', '1시간 만']);
    });
    it('할 일이 없는 참고는 보내지 않고, 문구가 없는 사건도 잃지 않는다', () => {
        for (const k of ['deploy:1', 'bundle-change:1', 'socket-rare:mirror:x', 'look:x', 'socket:warn:x']) expect(noticeLines(alert(k, { level: 'info' }), 0)).toEqual([]);
        expect(noticeLines(alert('new:x', { title: '새 문제' }), 0)).toEqual(['**🟡 감시: 새 문제**']);
    });
    it('치지직 코드 변화는 채팅과 관련된 것만 보낸다', () => {
        const at = (...lines: string[]) => noticeLines(alert('bundle-change:1', { level: 'info', lines }), 0);
        expect(at('+ CSS 이름: _award_', '+ API 경로: /event/a')).toEqual([]);
        expect(at('+ CSS 이름: _ability_', '+ 이벤트 타입: FEVERTIME_STATE_CHANGED')).toEqual(['**🔵 치지직 채팅 변경: 이벤트가 추가됨**', 'FEVERTIME_STATE_CHANGED']);
        // 종류 이름이 바뀌면 조용히 안 보내게 된다
        const kinds = read('./bundle.ts');
        for (const k of ['메시지 타입', '소켓 cmd', '이벤트 타입', '후원 카드 갈래', '채팅 번역 키']) expect(kinds).toContain(`'${k}': [`);
    });
    it('원본과 다른 모양, 처음 보는 채팅', () => {
        expect(noticeLines(alert('look:sample-donation-party', { title: '파티 후원의 모양이 원본과 다름: 배경색, 글자 색' }), 0)).toEqual(['**🟡 치지직 수집 창: 파티 후원의 모양이 원본과 다름**', '배경색, 글자 색', '→ [비교 화면](<http://192.168.1.162:3400/looks>)']);
        expect(noticeLines(alert('socket-rare:type:121', { level: 'info' }), 0)).toEqual(['**🔵 치지직 채팅: 처음 보는 종류의 채팅**', 'type:121']);
        expect(noticeLines(alert('card:donation:NEW', { level: 'info', lines: ['그림: http://192.168.1.162:3400/looks/card-donation-NEW.png'], issue: 'https://github.com/a/b/issues/9' }), 0)).toEqual(['**🔵 치지직 채팅: 새 카드를 이슈로 정리함**', 'donation:NEW', '→ [카드 그림](<http://192.168.1.162:3400/looks/card-donation-NEW.png>), [이슈 #9](<https://github.com/a/b/issues/9>)']);
    });
    it('설정 조합이 실패하면 어떤 조합인지 적는다', () => {
        const a = alert('features:live:combo', { title: '기능 시험 실패 (실제 방송): 설정 조합', lines: ['설정 조합 > 조합 5: 팝오버, 간소화, DOM @live (combos.spec.ts:1)', 'x'] });
        expect(noticeLines(a, 0)).toEqual(['**🟡 기능 시험 (실제 방송): 설정 조합 실패**', '조합 5: 팝오버, 간소화, DOM']);
    });
    it('받침에 맞는 조사', () => { expect([subject('배지'), subject('닉네임')]).toEqual(['배지가', '닉네임이']); });
});
