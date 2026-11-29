/**
 * 유입 보고서의 판정. 스토어 GA를 한국 시각 시간 칸으로 묶고, 평소보다 크게 몰린 시간을 고른다.
 * 파일, 네트워크를 건드리지 않는 순수 함수만 둔다 (입출력은 traffic.ts).
 */

/** 'YYYY-MM-DD HH' (한국 시각) */
export type HourKey = string;

export interface Cell {
    sessions: number;
    installs: number;
    /** 유입 경로 → [세션, 설치] */
    sources: Record<string, [number, number]>;
}

export interface Surge {
    key: HourKey;
    sessions: number;
    installs: number;
    /** 이 시간 칸이 몰림이 되는 세션 수 */
    threshold: number;
    sources: [string, number, number][];
}

// 평소 시간당 1~2세션이다. 이만큼 넘고, 같은 시각 7일 평균과 7일 전체 시간 평균 중 큰 값의 RATIO배를 넘으면 몰림.
// 2026-11-27 19시(42), 22시(23), 11-29 1시(8), 2시(10)가 걸리고 평범한 저녁(3~4)은 안 걸린다
export const SURGE_MIN = 6;
export const SURGE_RATIO = 3;
const BASE_DAYS = 7;
const HOUR = 3_600_000;

export function hourKey(ms: number): HourKey {
    const iso = new Date(ms + 9 * HOUR).toISOString();
    return `${iso.slice(0, 10)} ${iso.slice(11, 13)}`;
}

export function keyToMs(key: HourKey): number {
    return Date.parse(`${key.slice(0, 10)}T${key.slice(11, 13)}:00:00+09:00`);
}

export function emptyCell(): Cell {
    return { sessions: 0, installs: 0, sources: {} };
}

export function addRow(cells: Map<HourKey, Cell>, key: HourKey, source: string, event: string, n: number): void {
    if (event !== 'session_start' && event !== 'install') return;
    const cell = cells.get(key) ?? emptyCell();
    const pair = (cell.sources[source] ??= [0, 0]);
    if (event === 'session_start') {
        cell.sessions += n;
        pair[0] += n;
    } else {
        cell.installs += n;
        pair[1] += n;
    }
    cells.set(key, cell);
}

/** 여러 시간 칸을 하나로 더한다 */
export function sum(cells: Map<HourKey, Cell>, keys: HourKey[]): Cell {
    const out = emptyCell();
    for (const k of keys) {
        const c = cells.get(k);
        if (!c) continue;
        out.sessions += c.sessions;
        out.installs += c.installs;
        for (const [s, [a, b]] of Object.entries(c.sources)) {
            const pair = (out.sources[s] ??= [0, 0]);
            pair[0] += a;
            pair[1] += b;
        }
    }
    return out;
}

/** key 시각부터 앞으로 n시간의 칸 (key 포함, 오래된 것부터) */
export function hoursBack(key: HourKey, n: number): HourKey[] {
    const end = keyToMs(key);
    return Array.from({ length: n }, (_, i) => hourKey(end - (n - 1 - i) * HOUR));
}

/** 그날 0시부터 hour시까지의 칸 */
export function dayUntil(day: string, hour: number): HourKey[] {
    return Array.from({ length: hour + 1 }, (_, h) => `${day} ${String(h).padStart(2, '0')}`);
}

export function shiftDay(day: string, n: number): string {
    return new Date(Date.parse(`${day}T12:00:00+09:00`) + n * 24 * HOUR + 9 * HOUR).toISOString().slice(0, 10);
}

export function topSources(cell: Cell, n = 5): [string, number, number][] {
    return Object.entries(cell.sources)
        .map(([s, [a, b]]): [string, number, number] => [s, a, b])
        .sort((x, y) => y[1] - x[1] || y[2] - x[2])
        .slice(0, n);
}

/** keys 중 몰린 시간 칸. 앞 7일치가 cells에 있어야 평소를 잰다 */
export function findSurges(cells: Map<HourKey, Cell>, keys: HourKey[]): Surge[] {
    const out: Surge[] = [];
    for (const key of keys) {
        const cell = cells.get(key);
        if (!cell || cell.sessions < SURGE_MIN) continue;
        const sameHour = Array.from({ length: BASE_DAYS }, (_, i) => cells.get(`${shiftDay(key.slice(0, 10), -(i + 1))}${key.slice(10)}`)?.sessions ?? 0);
        const before = hoursBack(hourKey(keyToMs(key) - HOUR), BASE_DAYS * 24);
        const overall = before.reduce((n, k) => n + (cells.get(k)?.sessions ?? 0), 0) / before.length;
        const base = Math.max(sameHour.reduce((a, b) => a + b, 0) / BASE_DAYS, overall);
        const threshold = Math.max(SURGE_MIN, Math.ceil(base * SURGE_RATIO));
        if (cell.sessions >= threshold) out.push({ key, sessions: cell.sessions, installs: cell.installs, threshold, sources: topSources(cell) });
    }
    return out;
}

/** 디시 검색 결과의 "2026.11.29 17:15" (한국 시각) */
export function parseDcTime(s: string): number | undefined {
    const m = s.match(/(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})/);
    return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) : undefined;
}

export interface DcPost {
    at: number;
    gallery: string;
    title: string;
    body: string;
    link: string;
}

export const decode = (s: string) =>
    s.replace(/<[^>]+>/g, '').replace(/&(lt|gt|amp|quot|#39|nbsp);/g, (_, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', '#39': "'", nbsp: ' ' })[e as string]!).trim();

/** search.dcinside.com 최신순 결과 HTML에서 글 목록 */
export function parseDcSearch(html: string): DcPost[] {
    const out: DcPost[] = [];
    for (const m of html.matchAll(/<li>\s*<a href="(https:\/\/gall[^"]+)"[^>]*class="tit_txt"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)<\/li>/g)) {
        const [, link, title, rest] = m;
        const at = parseDcTime(rest.match(/class="date_time">([^<]+)/)?.[1] ?? '');
        if (at === undefined) continue;
        out.push({
            at,
            gallery: decode(rest.match(/class="sub_txt">([^<]+)/)?.[1] ?? ''),
            title: decode(title),
            body: decode(rest.match(/<p class="link_dsc_txt">([\s\S]*?)<\/p>/)?.[1] ?? '').slice(0, 200),
            link: decode(link),
        });
    }
    return out;
}
