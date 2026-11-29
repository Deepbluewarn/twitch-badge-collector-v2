/**
 * 30분마다: 유입 보고서. 스토어 상세 페이지와 사이트 GA를 한국 시각으로 묶어 오늘과 어제 같은 시간을 견주고,
 * 몰린 시간이 있으면 그 시각 앞뒤의 원인 후보(디시 글, 방송 언급, 커뮤니티 감시 보관, 인기 라이브)를 붙인다.
 * 대화형 분석(/ga 스킬)으로 매번 손으로 하던 일을 옮겼다.
 *
 * GA는 3~4시간 늦게 집계된다. 그래서 몰림은 늦게 잡히고, 그 시각의 인기 라이브는 이 작업이 미리 모아 둔 목록으로 본다.
 * 실시간 경로는 없다(스토어 속성은 크롬 웹 스토어 소유라 BigQuery 연결도 막혀 있다).
 *
 * 남기는 것
 *  - watch/traffic.json         현황판 "스토어와 유입", "badgecollector.dev" 탭
 *  - watch/traffic-history.json 인기 라이브 목록(72시간)과 본 디시 글(14일)
 *  - watch/checks/traffic.json  몰림(참고, traffic:surge:<시각>)과 이 확장 얘기인 디시 글(참고, traffic:dc:<주소>)
 *
 * 플래그: --dry-run  보고서를 쓰지 않고 출력만 (traffic.json은 쓴다)
 */
import { existsSync, readdirSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { SITE, STORE, dateHourToKstTime, realtime, report } from '../common.ts';
import type { Finding } from './incidents.ts';
import { matchMention, relevant, type Mention } from './mention-match.ts';
import { attempt, fetchJson, fetchText, readJson, writeCheck, writeJson } from './state.ts';
import {
    addRow, dayUntil, decode, findSurges, hourKey, hoursBack, keyToMs, parseDcSearch, shiftDay, sum, topSources,
    type Cell, type DcPost, type HourKey, type Surge,
} from './traffic-judge.ts';

const HOUR = 3_600_000;
const STATE = join(homedir(), '.local/state/badge-collector');
const ARCHIVE = process.env.COMMUNITY_ARCHIVE_DIR ?? join(homedir(), '.local/share/badge-collector/archive');
const DC_QUERIES = ['뱃지콜렉터', '뱃지컬렉터', '배지콜렉터'];
/** 몰림을 보는 범위와 알림으로 남기는 범위 */
const SURGE_WINDOW = 48;
const ALERT_HOURS = 12;
const LIVES_KEEP = 72 * HOUR;
const DC_KEEP = 14 * 24 * HOUR;
const DC_ALERT = 24 * HOUR;
// /chat/은 숨긴 시험 페이지(사용자와 Claude의 시험), 나머지는 취약점 스캐너
const SITE_NOISE = /^\/chat\/|\/\.|\.(php|aspx?|jsp|cgi|env|ini|bak|sql|ya?ml)$/i;

interface LiveSnap {
    at: number;
    lives: { name: string; title: string; viewers: number; category: string }[];
}

interface History {
    lives: LiveSnap[];
    dc: Record<string, DcPost & { firstSeen: number }>;
    /** 나가는 링크 주소 → 페이지 제목 */
    titles?: Record<string, string>;
}

export interface Candidate {
    kind: 'dc' | 'mention' | 'archive';
    at: number;
    title: string;
    detail: string;
    link?: string;
}

export interface SurgeView extends Surge {
    candidates: Candidate[];
    lives: LiveSnap['lives'];
}

export interface Compare {
    label: string;
    sessions: number;
    installs: number;
}

export interface TrafficReport {
    at: number;
    store: {
        /** 집계가 들어온 마지막 시간 칸 */
        until: HourKey | null;
        compare: Compare[];
        sources: { source: string; today: [number, number]; yesterday: [number, number]; avg7: number }[];
        hours: { key: HourKey; sessions: number; installs: number; surge: boolean }[];
        surges: SurgeView[];
        realtime: { sessions: number; installs: number };
    };
    site: {
        until: HourKey | null;
        sources: { source: string; today: number; yesterday: number }[];
        pages: { path: string; today: number; yesterday: number }[];
        searches: { term: string; n: number }[];
        clicks: { url: string; n: number; title?: string }[];
        /** 지난 7일 치지직 채널 링크 클릭을 채널 페이지에 오기 전 페이지별로 */
        toChzzk: { from: string; clicks: number; channels: number }[];
    } | { error: string };
    community: {
        dc: (DcPost & { firstSeen: number })[];
        mentions: { channel: string; link: string; strong: number; weak: number; last: number; text: string }[];
        archive: Candidate[];
    };
}

async function storeCells(): Promise<Map<HourKey, Cell>> {
    // LA 날짜로 9일 전부터 받아 한국 시각으로 다시 묶는다 (앞 7일이 평소 재는 데 쓰인다)
    const rows = await report(STORE, ['9daysAgo', 'today'], ['dateHour', 'sessionSource', 'eventName'], ['eventCount']);
    const cells = new Map<HourKey, Cell>();
    for (const { dims: [dateHour, source, event], mets: [n] } of rows) {
        const { day, hour } = dateHourToKstTime(dateHour, STORE.tz);
        addRow(cells, `${day} ${String(hour).padStart(2, '0')}`, source, event, n);
    }
    return cells;
}

async function liveSnapshot(): Promise<LiveSnap> {
    const { content } = await fetchJson<{ content: { data: { liveTitle: string; concurrentUserCount: number; liveCategoryValue: string; channel: { channelName: string } }[] } }>(
        'https://api.chzzk.naver.com/service/v1/lives?size=20&sortType=POPULAR',
    );
    return {
        at: Date.now(),
        lives: content.data.map((d) => ({ name: d.channel.channelName, title: d.liveTitle, viewers: d.concurrentUserCount, category: d.liveCategoryValue })),
    };
}

async function dcPosts(): Promise<DcPost[]> {
    const out: DcPost[] = [];
    for (const q of DC_QUERIES) {
        const path = encodeURIComponent(q).replace(/%/g, '.');
        const posts = parseDcSearch(await fetchText(`https://search.dcinside.com/post/sort/latest/q/${path}`));
        // "LD 콜렉터북" 같은 굿즈 글은 빼고 확장 이름이 나오는 글만
        out.push(...posts.filter((p) => matchMention(`${p.title} ${p.body}`) === 'strong'));
    }
    return out;
}

function recentMentions(since: number): Mention[] {
    const file = join(STATE, 'mentions.jsonl');
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').trim().split('\n').slice(-2000).flatMap((line) => {
        try {
            const m = JSON.parse(line) as Mention;
            return m.at >= since ? [m] : [];
        } catch {
            return [];
        }
    });
}

/** 커뮤니티 감시가 보관한 글 중 확장 이름이 나오는 것 (최근 3일 폴더) */
function archived(): Candidate[] {
    if (!existsSync(ARCHIVE)) return [];
    const days = [0, 1, 2].map((i) => hourKey(Date.now() - i * 24 * HOUR).slice(0, 10));
    const out: Candidate[] = [];
    for (const dir of readdirSync(ARCHIVE)) {
        if (!days.some((d) => dir.startsWith(`${d}_`))) continue;
        try {
            const meta = JSON.parse(readFileSync(join(ARCHIVE, dir, 'meta.json'), 'utf8')) as { site: string; title: string; pageTitle?: string; link: string; publishedAt?: string | null; archivedAt: string };
            const text = existsSync(join(ARCHIVE, dir, 'page.txt')) ? readFileSync(join(ARCHIVE, dir, 'page.txt'), 'utf8') : '';
            const hit = text.split('\n').find((line) => matchMention(line) === 'strong');
            if (!hit) continue;
            const at = meta.publishedAt ? Date.parse(`${meta.publishedAt.replace(' ', 'T')}${meta.publishedAt.length > 10 ? ':00' : 'T00:00:00'}+09:00`) : Date.parse(meta.archivedAt);
            out.push({ kind: 'archive', at, title: meta.title || meta.pageTitle || meta.link, detail: `${meta.site}: ${hit.trim().slice(0, 120)}`, link: meta.link });
        } catch {
            // 보관 중인 폴더는 meta.json이 아직 없다
        }
    }
    return out.sort((a, b) => b.at - a.at);
}

function referrerLabel(referrer: string): string {
    const m = referrer.match(/^https?:\/\/(?:www\.)?badgecollector\.dev(\/[^?#]*)?/);
    if (!m) return '사이트 밖';
    const path = m[1] || '/';
    if (path === '/') return '홈';
    if (path.startsWith('/subscription/recent/')) return '최근 바뀐 구독 배지';
    if (path === '/subscription/') return '구독 배지 목록';
    if (path.startsWith('/subscription/')) return '다른 채널 페이지';
    return path;
}

async function site(today: string): Promise<TrafficReport['site']> {
    const yesterday = shiftDay(today, -1);
    const [hourly, pages, searches, clicks, chzzk] = await Promise.all([
        report(SITE, [yesterday, 'today'], ['dateHour', 'sessionSource', 'landingPage'], ['sessions']),
        report(SITE, [yesterday, 'today'], ['date', 'pagePath'], ['screenPageViews']),
        report(SITE, ['2daysAgo', 'today'], ['searchTerm'], ['eventCount']),
        report(SITE, ['2daysAgo', 'today'], ['eventName', 'linkUrl'], ['eventCount']),
        report(SITE, ['6daysAgo', 'today'], ['eventName', 'pageReferrer', 'linkUrl'], ['eventCount']),
    ]);
    // 클릭 이벤트의 pageReferrer는 채널 페이지에 오기 전 페이지다
    const toChzzk = new Map<string, { clicks: number; channels: Set<string> }>();
    for (const { dims: [event, referrer, url], mets: [n] } of chzzk) {
        if (event !== 'click' || !url.includes('chzzk.naver.com/')) continue;
        const from = referrerLabel(referrer);
        const g = toChzzk.get(from) ?? { clicks: 0, channels: new Set<string>() };
        g.clicks += n;
        g.channels.add(url);
        toChzzk.set(from, g);
    }
    let until: HourKey | null = null;
    const byHour = new Map<HourKey, Map<string, number>>();
    for (const { dims: [dh, source, landing], mets: [n] } of hourly) {
        if (SITE_NOISE.test(landing)) continue;
        const key = `${dh.slice(0, 4)}-${dh.slice(4, 6)}-${dh.slice(6, 8)} ${dh.slice(8, 10)}`;
        const m = byHour.get(key) ?? new Map<string, number>();
        m.set(source, (m.get(source) ?? 0) + n);
        byHour.set(key, m);
        if (key.startsWith(today) && n > 0 && (!until || key > until)) until = key;
    }
    const lastHour = until ? Number(until.slice(11)) : 23;
    const total = (keys: HourKey[]) => {
        const out = new Map<string, number>();
        for (const k of keys) for (const [s, n] of byHour.get(k) ?? []) out.set(s, (out.get(s) ?? 0) + n);
        return out;
    };
    const t = total(dayUntil(today, lastHour));
    const y = total(dayUntil(yesterday, lastHour));
    const day = (d: string) => d.replace(/-/g, '');
    const pageMap = new Map<string, { today: number; yesterday: number }>();
    for (const { dims: [d, path], mets: [n] } of pages) {
        if (SITE_NOISE.test(path)) continue;
        const p = pageMap.get(path) ?? { today: 0, yesterday: 0 };
        if (d === day(today)) p.today += n;
        else if (d === day(yesterday)) p.yesterday += n;
        pageMap.set(path, p);
    }
    return {
        until,
        sources: [...new Set([...t.keys(), ...y.keys()])].map((source) => ({ source, today: t.get(source) ?? 0, yesterday: y.get(source) ?? 0 }))
            .sort((a, b) => b.today - a.today || b.yesterday - a.yesterday).slice(0, 10),
        pages: [...pageMap].map(([path, v]) => ({ path, ...v })).sort((a, b) => b.today - a.today || b.yesterday - a.yesterday).slice(0, 10),
        searches: searches.filter(({ dims: [term] }) => term && term !== '(not set)').map(({ dims: [term], mets: [n] }) => ({ term, n })).sort((a, b) => b.n - a.n).slice(0, 10),
        toChzzk: [...toChzzk].map(([from, g]) => ({ from, clicks: g.clicks, channels: g.channels.size })).sort((a, b) => b.clicks - a.clicks),
        clicks: clicks.filter(({ dims: [event, url] }) => event === 'click' && url && url !== '(not set)').map(({ dims: [, url], mets: [n] }) => ({ url, n })).sort((a, b) => b.n - a.n).slice(0, 10),
    };
}

/** 나가는 링크의 페이지 제목. 치지직 채널과 AMO는 화면이 스크립트로 그려지거나 막혀서 API로 읽는다 */
async function pageTitle(url: string): Promise<string | undefined> {
    const chzzk = url.match(/^https:\/\/chzzk\.naver\.com\/(?:live\/)?([0-9a-f]{32})/);
    if (chzzk) return (await fetchJson<{ content: { channelName: string } }>(`https://api.chzzk.naver.com/service/v1/channels/${chzzk[1]}`)).content.channelName;
    const amo = url.match(/^https:\/\/addons\.mozilla\.org\/[^/]+\/firefox\/addon\/([^/?#]+)/);
    if (amo) {
        const { name } = await fetchJson<{ name: Record<string, string> }>(`https://addons.mozilla.org/api/v5/addons/addon/${amo[1]}/?lang=ko`);
        return `${Object.values(name)[0]} - Firefox Add-ons`;
    }
    const title = (await fetchText(url)).match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
    return title ? decode(title) : undefined;
}

/** 몰린 시각 앞뒤의 원인 후보. 글은 몰림 3시간 전부터, 방송 언급은 1시간 전부터 그 시간 끝까지 */
function candidatesFor(key: HourKey, dc: DcPost[], mentions: Mention[], archive: Candidate[]): Candidate[] {
    const start = keyToMs(key);
    const end = start + HOUR;
    const within = (at: number, before: number) => at >= start - before && at < end;
    return [
        ...dc.filter((p) => within(p.at, 3 * HOUR)).map((p): Candidate => ({ kind: 'dc', at: p.at, title: p.title, detail: `디시 ${p.gallery}: ${p.body}`, link: p.link })),
        ...archive.filter((a) => within(a.at, 3 * HOUR)),
        ...mentions.filter((m) => within(m.at, HOUR) && relevant(m)).map((m): Candidate => ({ kind: 'mention', at: m.at, title: `${m.channelName} 방송 채팅 (${m.strength === 'strong' ? '이름' : `확프${m.jev === undefined ? '' : `, Jev ${m.jev.toFixed(2)}`}`})`, detail: m.text, link: `https://chzzk.naver.com/${m.channelId}` })),
    ].sort((a, b) => a.at - b.at);
}

function nearestLives(snaps: LiveSnap[], key: HourKey): LiveSnap['lives'] {
    const mid = keyToMs(key) + HOUR / 2;
    const best = snaps.reduce<LiveSnap | undefined>((b, s) => (!b || Math.abs(s.at - mid) < Math.abs(b.at - mid) ? s : b), undefined);
    return best && Math.abs(best.at - mid) <= HOUR ? best.lives.slice(0, 8) : [];
}

const hh = (key: HourKey) => `${key.slice(5, 10)} ${key.slice(11)}시`;

async function main(): Promise<void> {
    const now = Date.now();
    const history = readJson<History>('traffic-history') ?? { lives: [], dc: {} };

    const [cells, rt, snap, dc, siteReport] = await Promise.all([
        storeCells(),
        attempt(() => realtime(STORE, ['eventName'], ['eventCount'])),
        attempt(liveSnapshot),
        attempt(dcPosts),
        attempt(() => site(hourKey(now).slice(0, 10))),
    ]);

    if (!('error' in snap)) history.lives.push(snap);
    history.lives = history.lives.filter((s) => s.at >= now - LIVES_KEEP);
    const fresh: DcPost[] = [];
    if (!('error' in dc)) {
        for (const p of dc) {
            if (history.dc[p.link]) continue;
            history.dc[p.link] = { ...p, firstSeen: now };
            fresh.push(p);
        }
    }
    for (const [link, p] of Object.entries(history.dc)) if (p.at < now - DC_KEEP) delete history.dc[link];

    // 제목은 한 번 읽으면 계속 쓴다. 지금 목록에 없는 주소는 버린다
    const titles: Record<string, string> = {};
    if (!('error' in siteReport)) {
        for (const c of siteReport.clicks) {
            const title = history.titles?.[c.url] ?? (await attempt(() => pageTitle(c.url)).then((t) => (typeof t === 'string' ? t : undefined)));
            if (title) titles[c.url] = c.title = title;
        }
    }
    history.titles = titles;

    // 집계가 들어온 마지막 시간까지 오늘과 어제, 지난 7일 같은 시간을 견준다
    const today = hourKey(now).slice(0, 10);
    const keys = [...cells.keys()].filter((k) => k.startsWith(today) && (cells.get(k)?.sessions ?? 0) + (cells.get(k)?.installs ?? 0) > 0).sort();
    const until = keys.at(-1) ?? null;
    const lastHour = until ? Number(until.slice(11)) : -1;
    const span = (day: string) => (lastHour >= 0 ? sum(cells, dayUntil(day, lastHour)) : sum(cells, []));
    const t = span(today);
    const y = span(shiftDay(today, -1));
    const week = Array.from({ length: 7 }, (_, i) => span(shiftDay(today, -(i + 1))));
    const avg = (f: (c: Cell) => number) => Math.round((week.reduce((n, c) => n + f(c), 0) / 7) * 10) / 10;
    const sourceNames = [...new Set([...Object.keys(t.sources), ...Object.keys(y.sources)])];

    const mentions = recentMentions(now - SURGE_WINDOW * HOUR - HOUR);
    const archive = archived();
    const dcAll = Object.values(history.dc);
    const recentKeys = hoursBack(hourKey(now), SURGE_WINDOW);
    const found = findSurges(cells, recentKeys);
    const surgeSet = new Set(found.map((s) => s.key));
    const surges: SurgeView[] = [...found].reverse().map((s) => ({
        ...s,
        candidates: candidatesFor(s.key, dcAll, mentions, archive),
        lives: nearestLives(history.lives, s.key),
    }));

    const byChannel = new Map<string, TrafficReport['community']['mentions'][number]>();
    for (const m of mentions.filter((x) => x.at >= now - 24 * HOUR && relevant(x))) {
        const c = byChannel.get(m.channelName) ?? { channel: m.channelName, link: `https://chzzk.naver.com/${m.channelId}`, strong: 0, weak: 0, last: 0, text: '' };
        c[m.strength]++;
        if (m.at > c.last) Object.assign(c, { last: m.at, text: m.text });
        byChannel.set(m.channelName, c);
    }

    const rtCount = (name: string) => ('error' in rt ? 0 : rt.find((r) => r.dims[0] === name)?.mets[0] ?? 0);
    const out: TrafficReport = {
        at: now,
        store: {
            until,
            compare: [
                { label: '오늘', sessions: t.sessions, installs: t.installs },
                { label: '어제 같은 시간', sessions: y.sessions, installs: y.installs },
                { label: '지난 7일 평균', sessions: avg((c) => c.sessions), installs: avg((c) => c.installs) },
            ],
            sources: sourceNames.map((source) => ({
                source,
                today: t.sources[source] ?? [0, 0],
                yesterday: y.sources[source] ?? [0, 0],
                avg7: Math.round((week.reduce((n, c) => n + (c.sources[source]?.[0] ?? 0), 0) / 7) * 10) / 10,
            })).sort((a, b) => b.today[0] - a.today[0] || b.yesterday[0] - a.yesterday[0]).slice(0, 12),
            hours: recentKeys.map((key) => ({ key, sessions: cells.get(key)?.sessions ?? 0, installs: cells.get(key)?.installs ?? 0, surge: surgeSet.has(key) })),
            surges,
            realtime: { sessions: rtCount('session_start'), installs: rtCount('install') },
        },
        site: siteReport,
        community: {
            dc: dcAll.sort((a, b) => b.at - a.at).slice(0, 10),
            mentions: [...byChannel.values()].sort((a, b) => b.strong - a.strong || b.weak - a.weak).slice(0, 10),
            archive: archive.slice(0, 10),
        },
    };
    writeJson('traffic', out);
    writeJson('traffic-history', history);

    const findings: Finding[] = [
        ...surges.filter((s) => keyToMs(s.key) >= now - ALERT_HOURS * HOUR).map((s): Finding => ({
            key: `traffic:surge:${s.key}`,
            level: 'info',
            title: `스토어 방문 몰림 ${hh(s.key)}: 세션 ${s.sessions}, 설치 ${s.installs} (몰림 기준 ${s.threshold})`,
            lines: [
                `경로: ${s.sources.map(([src, a, b]) => `${src} ${a}(${b})`).join(', ')}`,
                ...(s.candidates.length ? s.candidates.slice(0, 5).map((c) => `후보 ${hh(hourKey(c.at))}: ${c.title}${c.link ? ` ${c.link}` : ''}`) : ['후보 없음 (디시, 방송 언급, 커뮤니티 감시)']),
                ...(s.lives.length ? [`그 시각 인기 라이브: ${s.lives.slice(0, 5).map((l) => `${l.name}(${l.viewers})`).join(', ')}`] : []),
            ],
        })),
        ...dcAll.filter((p) => p.at >= now - DC_ALERT).map((p): Finding => ({
            key: `traffic:dc:${p.link}`,
            level: 'info',
            title: `디시 언급 (${p.gallery}): ${p.title}`,
            lines: [p.body, p.link].filter(Boolean),
        })),
    ];
    writeCheck({ check: 'traffic', at: now, status: findings.length ? 'issue' : 'ok', findings });

    console.log(`[traffic] ${new Date().toISOString()} until ${until ?? '-'}, today ${t.sessions}/${t.installs}, surges ${surges.length}, dc new ${fresh.length}${'error' in dc ? ` (dc error ${dc.error})` : ''}${'error' in siteReport ? ` (site error ${siteReport.error})` : ''}`);
}

main().catch((err) => {
    console.error(`[traffic] ${new Date().toISOString()}`, err);
    process.exit(1);
});
