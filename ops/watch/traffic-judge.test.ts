import { describe, expect, it } from 'vitest';
import { addRow, dayUntil, findSurges, hourKey, hoursBack, keyToMs, parseDcSearch, shiftDay, sum, type Cell, type HourKey } from './traffic-judge.ts';

function quietWeek(until: HourKey, perHour = 2): Map<HourKey, Cell> {
    const cells = new Map<HourKey, Cell>();
    for (const k of hoursBack(until, 8 * 24)) {
        addRow(cells, k, 'google', 'session_start', perHour);
        addRow(cells, k, 'google', 'install', 1);
    }
    return cells;
}

describe('시간 칸', () => {
    it('한국 시각으로 묶는다', () => {
        expect(hourKey(Date.parse('2026-11-28T16:30:00Z'))).toBe('2026-11-29 01');
        expect(keyToMs('2026-11-29 01')).toBe(Date.parse('2026-11-28T16:00:00Z'));
    });
    it('날짜를 넘긴다', () => {
        expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30');
        expect(dayUntil('2026-11-29', 2)).toEqual(['2026-11-29 00', '2026-11-29 01', '2026-11-29 02']);
        expect(hoursBack('2026-11-29 01', 3)).toEqual(['2026-11-28 23', '2026-11-29 00', '2026-11-29 01']);
    });
    it('경로별로 더한다', () => {
        const cells = new Map<HourKey, Cell>();
        addRow(cells, '2026-11-29 01', 'fmkorea.com', 'session_start', 4);
        addRow(cells, '2026-11-29 01', 'fmkorea.com', 'install', 3);
        addRow(cells, '2026-11-29 02', 'fmkorea.com', 'session_start', 1);
        addRow(cells, '2026-11-29 02', 'google', 'page_view', 9);
        expect(sum(cells, ['2026-11-29 01', '2026-11-29 02'])).toEqual({ sessions: 5, installs: 3, sources: { 'fmkorea.com': [5, 3] } });
    });
});

describe('몰림', () => {
    it('평소의 3배를 넘으면 몰림', () => {
        const cells = quietWeek('2026-11-29 02');
        addRow(cells, '2026-11-29 02', 'fmkorea.com', 'session_start', 8);
        const [s] = findSurges(cells, ['2026-11-29 01', '2026-11-29 02']);
        expect(s.key).toBe('2026-11-29 02');
        expect(s.sessions).toBe(10);
        expect(s.threshold).toBe(6);
        expect(s.sources[0][0]).toBe('fmkorea.com');
    });
    it('최소 세션 수를 못 넘으면 몰림이 아니다', () => {
        const cells = quietWeek('2026-11-29 02', 0);
        addRow(cells, '2026-11-29 02', 'google', 'session_start', 5);
        expect(findSurges(cells, ['2026-11-29 02'])).toEqual([]);
    });
    it('매일 그 시각에 많으면 몰림이 아니다', () => {
        const cells = quietWeek('2026-11-29 21', 1);
        for (let i = 0; i <= 7; i++) addRow(cells, `${shiftDay('2026-11-29', -i)} 21`, 'google', 'session_start', 9);
        expect(findSurges(cells, ['2026-11-29 21'])).toEqual([]);
    });
});

describe('디시 검색', () => {
    it('결과 목록을 읽는다', () => {
        const html = `<ul><li>
<a href="https://gall.dcinside.com/mgallery/board/view/?id=akane_lize&amp;no=490307" class="tit_txt">갤주님 <b>뱃지 콜렉터</b> 깔아주세요</a>
<p class="link_dsc_txt">보니까 아가들 다 쓰더만</p>
<p class="link_dsc_txt dsc_sub"><a class="sub_txt">아카네 리제</a><span class="date_time">2026.11.28 12:32</span></p>
</li></ul>`;
        expect(parseDcSearch(html)).toEqual([{
            at: Date.parse('2026-11-28T12:32:00+09:00'),
            gallery: '아카네 리제',
            title: '갤주님 뱃지 콜렉터 깔아주세요',
            body: '보니까 아가들 다 쓰더만',
            link: 'https://gall.dcinside.com/mgallery/board/view/?id=akane_lize&no=490307',
        }]);
    });
});
