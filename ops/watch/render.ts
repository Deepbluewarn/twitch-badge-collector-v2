/**
 * 검사 결과(live, bundle, info 등)와 상황실 장부(watch/incidents.json)로 현황판 HTML을 쓴다. 상황실이 돈 뒤에 부른다.
 *
 * 판정은 상황실(dispatch.ts) 장부의 열린 사건으로 정한다. 깨짐 사건이 있으면 깨짐, 위험 사건이 있으면 위험.
 * 알림은 보내지 않는다.
 *
 * 출력: ops/public/index.html (serve.ts가 LAN에 연다)
 */
import { mkdirSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { diffLines, type Dependency } from './bundle.ts';
import type { Ledger } from './incidents.ts';
import type { FeaturesState } from './features.ts';
import type { BundleResult, LiveResult } from './live-check.ts';
import type { CanaryResult } from './canary.ts';
import type { DeployState } from './deploy.ts';
import type { Heartbeat } from './heartbeat.ts';
import type { Ratio, UsageSummary } from '../usage-report.ts';
import { hintLabel, STEPS, type JevUsage } from '../jev-usage.ts';
import type { TrafficReport } from './traffic.ts';
import type { BadgeName } from './badge-name.ts';
import { visitsText } from '../common.ts';
import { REPO, readJson } from './state.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../public/index.html');

type Level = 'ok' | 'risk' | 'broken';
const LEVEL_LABEL: Record<Level, string> = { ok: '정상', risk: '위험', broken: '깨짐' };

type Err = { error: string };
type Info = {
    at: number;
    stores: Err | {
        chrome: Err | { users: string | null; rating: number | null; ratingCount: number | null; version: string | null; updated: string | null };
        firefox: Err | { users: string; rating: number; ratingCount: number; version: string; updated: string };
        release: Err | { version: string; published: string };
    };
    github: Err | {
        issues: Err | { number: number; title: string; url: string; labels: string[]; created: string }[];
    };
    badges: Err | {
        listed: number;
        common: number;
        unlisted: BadgeView[];
        recent: BadgeView[];
        subscriptionRecent: number;
    };
    ga: Err | { date: string; visits: number; installs: number; siteStayed: number; siteVisits: number; siteViews: number }[];
};
type BadgeView = { badgeId: string; scope: string; imageUrl: string; firstSeen: number; lastSeen: number; sightings: number; channels: number };

const isErr = (x: unknown): x is Err => !!x && typeof x === 'object' && 'error' in x;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** 모든 시각은 한국 시간 MM-DD HH:mm 하나로 */
const time = (ms: number | string | null | undefined) => {
    if (ms == null) return '-';
    const iso = new Date(new Date(ms).getTime() + 9 * 3_600_000).toISOString();
    return `${iso.slice(5, 10)} ${iso.slice(11, 16)}`;
};
const ago = (ms: number) => {
    const m = Math.round((Date.now() - ms) / 60_000);
    return m < 60 ? `${m}분 전` : m < 48 * 60 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`;
};

interface Reason {
    level: Level;
    text: string;
}

interface Extra {
    deploy?: DeployState;
    canaries: CanaryResult[];
    features?: FeaturesState;
    heartbeat?: Heartbeat;
    usage?: UsageSummary | Err;
    jevUsage?: JevUsage | Err;
    traffic?: TrafficReport;
}
const CANARY_LABEL = { selector: '선택자 카나리', vod: '다시보기 선택자 카나리', socket: '소켓 카나리' } as const;

/** 상황실 장부의 열린 깨짐, 위험 사건. 깨짐 먼저 */
function reasonsOf(ledger: Ledger | undefined): Reason[] {
    if (!ledger) return [{ level: 'risk', text: '상황실 장부가 없음 (dispatch가 아직 안 돌았다)' }];
    return Object.values(ledger.open)
        .filter((i) => i.level !== 'info')
        .sort((a, b) => (a.level === b.level ? a.firstSeen - b.firstSeen : a.level === 'broken' ? -1 : 1))
        .map((i) => ({ level: i.level as Exclude<Level, 'ok'>, text: i.title }));
}

function levelOf(reasons: Reason[]): Level {
    return reasons.some((r) => r.level === 'broken') ? 'broken' : reasons.length ? 'risk' : 'ok';
}

function riskPrompt(reasons: Reason[], live: LiveResult | undefined, bundle: BundleResult | undefined): string {
    const deps = bundle?.dependencies ?? [];
    return [
        '치지직, 트위치 현황판이 확장(twitch-badge-collector-v2) 상태를 아래처럼 판정했어. 확장 코드와 대조해서 실제로 깨졌는지, 깨질 위험이 있는지, 고친다면 어디를 어떻게 고칠지 알려줘.',
        '',
        '## 판정 근거',
        ...(reasons.length ? reasons.map((r) => `- [${LEVEL_LABEL[r.level]}] ${r.text}`) : ['- 없음']),
        '',
        '## 실제 확장 시험',
        live ? `버전 ${live.version}, ${time(live.at)}` : '없음',
        ...(live?.runs ?? []).map((r) => `- ${r.name}: ${r.verdict}, 방송 채팅 ${r.host}, 모아보기 ${r.pane}, 배지 이미지 있는 줄 ${r.paneWithBadge}${r.url ? `, ${r.url}` : ''}${r.error ? `, 오류 ${r.error}` : ''}`),
        '',
        '## 번들 의존 확인 (gone: 전에 있다가 사라짐, absent: 처음부터 못 찾음)',
        ...deps.filter((d) => d.status !== 'ok').map((d) => `- ${d.status} ${d.kind} ${d.name} (${d.where})${d.detail ? ` ${d.detail}` : ''}`),
        '',
        '관련 코드: src/platform/bundled-selectors.prod.json, src/platform/chzzk.ts, src/platform/chzzk-socket.ts, src/platform/twitch.ts. 선택자는 OTA로 고칠 수 있음(docs/ota-selectors.md).',
    ].join('\n');
}

function featurePrompt(bundle: BundleResult): string {
    return [
        '치지직 웹 번들에서 아래 변화가 감지됐어. 새 기능이나 바뀐 동작이 뭔지 추정하고, 확장(twitch-badge-collector-v2)이 대응해야 할 게 있는지 코드와 대조해서 알려줘.',
        '',
        ...bundle.history.slice(0, 10).flatMap((h) => [`## ${time(h.at)}`, ...diffLines(h.diff), '']),
        '## 지금 번들의 메시지 타입 enum',
        JSON.stringify(bundle.signals.msgTypes),
        '## 지금 번들의 소켓 cmd 표',
        JSON.stringify(bundle.signals.socketCmds),
        '',
        '관련 코드: src/platform/chzzk-socket.ts (CHZZK_CMD, CHZZK_MSG_TYPE), src/platform/chzzk.ts.',
    ].join('\n');
}

const copyButton = (id: string, text: string) =>
    `<button class="copy" data-target="${id}">프롬프트 복사</button><textarea id="${id}" class="prompt" readonly>${esc(text)}</textarea>`;

// 상태 표시는 탈리 램프 하나로 통일한다. 정상은 꺼진 불, 이상이 있을 때만 켜진다
const lamp = (level: Level | 'off', title = '') => `<span class="lamp ${level}"${title ? ` title="${esc(title)}"` : ''} aria-hidden="true"></span>`;
const statusCell = (level: Level, text = LEVEL_LABEL[level]) => `<span class="status ${level}">${lamp(level)}${esc(text)}</span>`;

/** 사람이 읽을 오류. 자주 나는 것은 원인과 할 일로 바꾼다 */
function humanError(e: string): string {
    if (/launchPersistentContext|browser has been closed/.test(e)) return '브라우저를 띄우지 못함. ovm에 Chromium 시스템 라이브러리가 있는지 확인';
    return e;
}

/** 스토어마다 갱신일 표기가 달라 MM-DD로 맞춘다 */
function day(s: string | null | undefined): string {
    if (!s) return '-';
    const t = Date.parse(s);
    return Number.isNaN(t) ? s : time(t).slice(0, 5);
}

function mainChart(ga: { date: string; visits: number; installs: number; siteStayed: number; siteVisits: number }[]): string {
    const W = 720, H = 240, L = 44, R = 8, T = 12, B = 32;
    const max = Math.max(1, ...ga.map((d) => d.installs));
    const top = Math.ceil(max / 20) * 20;
    const step = (W - L - R) / ga.length;
    const bw = Math.min(28, step * 0.62);
    const y = (v: number) => T + (H - T - B) * (1 - v / top);
    const grid = [0, top / 2, top].map((v) => `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
    const bars = ga.map((d, i) => {
        const x = L + i * step + (step - bw) / 2;
        const h = Math.max(d.installs > 0 ? 2 : 0, y(0) - y(d.installs));
        const today = i === ga.length - 1;
        return `<g class="bar${today ? ' today' : ''}"><rect class="hit" x="${L + i * step}" y="${T}" width="${step}" height="${H - T - B}"/><rect x="${x}" y="${y(0) - h}" width="${bw}" height="${h}" rx="3"/><title>${d.date} 설치 ${d.installs}, 스토어 페이지 방문 ${d.visits}, badgecollector.dev 머문 방문(전체) ${visitsText(d.siteStayed, d.siteVisits)}${today ? ' (오늘, 진행 중)' : ''}</title></g>`;
    }).join('');
    const labels = ga.map((d, i) => (i % 2 === (ga.length - 1) % 2 ? `<text class="axis" x="${L + i * step + step / 2}" y="${H - 8}" text-anchor="middle">${d.date.slice(5)}</text>` : '')).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="날짜별 스토어 설치">${grid}${bars}${labels}</svg>`;
}

const pct = (r: number) => { const p = r * 100; return `${p < 10 ? p.toFixed(1) : Math.round(p)}%`; };

/** 날짜별 막대. 마지막 막대는 강조 */
function barChart(rows: { date: string; value: number; title: string }[], label: string, W = 480, H = 200): string {
    const L = 44, R = 20, T = 12, B = 28;
    const max = Math.max(1, ...rows.map((d) => d.value));
    const top = Math.ceil(max / 10) * 10;
    const step = (W - L - R) / Math.max(1, rows.length);
    const bw = Math.min(14, step * 0.62);
    const y = (v: number) => T + (H - T - B) * (1 - v / top);
    const grid = [0, top / 2, top].map((v) => `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
    const bars = rows.map((d, i) => {
        const x = L + i * step + (step - bw) / 2;
        const h = Math.max(d.value > 0 ? 2 : 0, y(0) - y(d.value));
        const last = i === rows.length - 1;
        return `<g class="bar${last ? ' today' : ''}"><rect class="hit" x="${L + i * step}" y="${T}" width="${step}" height="${H - T - B}"/><rect x="${x}" y="${y(0) - h}" width="${bw}" height="${h}" rx="2"/><title>${esc(d.title)}</title></g>`;
    }).join('');
    const labels = rows.map((d, i) => ((rows.length - 1 - i) % 7 === 0 ? `<text class="axis" x="${L + i * step + step / 2}" y="${H - 8}" text-anchor="middle">${d.date.slice(5)}</text>` : '')).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}${bars}${labels}</svg>`;
}

/** 기능, 설정 비율 표. 4주 평균이 기준 아래면 램프를 켠다(모인 기간이 짧으면 켜지 않는다) */
function ratioTable(items: Ratio[], nowLabel: string, judged: boolean, review: number, avgLabel = '4주 평균', curLabel = ''): string {
    const rows = [...items].sort((a, b) => b.avg - a.avg || b.now - a.now).map((r) => {
        const low = judged && r.avg < review;
        const cur = curLabel ? `<td class="n">${r.cur === undefined ? '-' : `${pct(r.cur)}<div class="meta">${r.curN}명</div>`}</td>` : '';
        return `<tr><td><div class="item">${lamp(low ? 'risk' : 'off', low ? `4주 평균 ${pct(review)} 미만` : '')}<div><div>${esc(r.label)}</div><div class="meta">${esc(r.desc)}</div></div></div></td><td class="n">${pct(r.now)}<div class="meta">${r.nowN}명</div></td>${cur}<td class="n${low ? ' warn' : ''}">${pct(r.avg)}<div class="meta">${r.avgN}명</div></td></tr>`;
    }).join('');
    return `<table><thead><tr><th></th><th class="n">${nowLabel}</th>${curLabel ? `<th class="n">${curLabel}</th>` : ''}<th class="n">${avgLabel}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

const desc = (text: string) => `<p class="desc">${text}</p>`;
/** 패널 제목 줄 바로 아래에 이 칸이 무엇인지 한 줄을 넣는다 */
const withDesc = (html: string, text: string) => html.replace(/(<div class="panel-head">[\s\S]*?<\/div>)/, `$1${desc(text)}`);
const big = (label: string, value: string, sub: string) => `<div class="big"><div class="label">${label}</div><div class="figure">${value}</div><div class="sub">${sub}</div></div>`;

/** AI로 만들기 이용 분석(ADR 0003). 날짜는 중계 서버의 하루(UTC, 한국 9시부터) */
function jevPanel(j: JevUsage | Err | undefined): string {
    const head = (meta: string) => `<div class="panel-head"><h2>AI로 만들기</h2><span class="meta">${meta}</span></div>`;
    if (!j) return '';
    if (isErr(j)) return `<section class="panel wide">${head('')}<p class="err">${esc(j.error)}</p></section>`;
    const days = [...j.days].reverse();
    if (!days.some((d) => d.makes)) return `<section class="panel wide">${head(`${ago(j.at)} 갱신`)}<p class="meta">아직 기록이 없다</p></section>`;
    const p = (a: number, b: number) => (b ? pct(a / b) : '-');
    const rows = days.map((d) => {
        const hints = Object.entries(d.hints).sort((a, b) => b[1] - a[1]).map(([h, n]) => `${esc(hintLabel(h))} ${n}`).join(', ');
        const added = d.decision.added;
        return `<tr><td>${esc(d.day.slice(5))}</td><td class="n">${d.makes}</td>
<td class="n">${p(d.outcome.filled, d.makes)}</td><td class="n">${p(d.outcome.hint, d.makes)}</td><td class="n">${p(d.outcome.unclear, d.makes)}</td><td class="n">${p(d.outcome.error, d.makes)}</td>
<td>${hints || '-'}</td>
<td class="n">${p(added, d.outcome.filled)}</td><td class="n">${p(d.edited, added)}</td><td class="n">${d.decision.cancelled}</td><td class="n">${d.decision.abandoned}</td><td class="n">${d.decision.remade}</td>
${STEPS.map((k) => `<td class="n">${d.installs[k] ?? 0}</td>`).join('')}
<td class="n">${d.avgCalls ? d.avgCalls.toFixed(1) : '-'}</td><td class="n">${d.avgMs ? `${(d.avgMs / 1000).toFixed(1)}초` : '-'}</td></tr>`;
    }).join('');
    return `<section class="panel wide">${head(`${ago(j.at)} 갱신`)}
${desc('만들기 결과와 채운 필터를 어떻게 했는지, 하루에 몇 번 쓰는지(ADR 0003). 날짜는 중계 서버의 하루라 한국 9시에 바뀐다. 통계를 켠 Chrome, Edge에서 중계 서버로 만든 것만. 판단 기준: 4주 뒤 채움이 절반에 못 미치거나 채운 것 중 추가가 절반에 못 미치면 질문을 다시 다듬거나 접을지 본다.')}
<div style="overflow-x:auto"><table><thead><tr><th>날</th><th class="n">만들기</th><th class="n">채움</th><th class="n">만들지 않음</th><th class="n">조건 없음</th><th class="n">오류</th><th>만들지 않은 이유</th>
<th class="n">추가</th><th class="n">고쳐서</th><th class="n">취소</th><th class="n">떠남</th><th class="n">다시 만듦</th>
${STEPS.map((k) => `<th class="n">${k}번 이상</th>`).join('')}<th class="n">호출</th><th class="n">시간</th></tr></thead><tbody>${rows}</tbody></table></div>
${desc('추가는 채운 것 중 추가한 비율, 고쳐서는 추가 중 AI가 채운 것을 바꾼 비율. "k번 이상"은 그날 k번 이상 만든 설치 수(20은 하루 한도). 호출과 시간은 만들기 한 번 평균.')}
</section>`;
}

function usageTab(u: UsageSummary | Err | undefined, storeUsers: number | null): string {
    if (!u) return '<p class="meta">아직 통계를 읽지 않음 (usage 작업, 5분마다)</p>';
    if (isErr(u)) return `<section class="panel"><div class="panel-head"><h2>확장 사용</h2></div><p class="err">${esc(u.error)}</p></section>`;
    const guide = `<section class="panel guide"><h2>이 탭의 숫자</h2><ul>
<li><b>무엇을</b>: Chrome, Edge 확장이 쓴 날마다 그날 어떤 기능을 썼는지, 주에 한 번 설정을 기본값에서 바꿨는지를 0과 1로만 보낸다. 몇 번 썼는지, 채널, 닉네임, 설정값은 없다.</li>
<li><b>언제</b>: 하루 기록은 다음 날 들어오고 최대 7일까지 늦게 온다. 최근 며칠 숫자는 더 늘 수 있다. 설정 기록은 그 주에 처음 쓴 날 바로 온다.</li>
<li><b>빠지는 사람</b>: Firefox, 통계를 끈 사람, v2.27.0 전 버전. 같은 사람이 PC 두 대에서 쓰면 두 명으로 센다.</li>
<li><b>주황 표시</b>: 4주 평균이 ${pct(u.review)} 미만이면 접을지 검토할 후보다(ADR 0001). 기능은 ${u.minDays}일치, 설정은 ${u.minWeeks}주치가 모여야 표시한다.</li>
</ul></section>`;

    const y = u.daily.at(-1);
    const empty = !u.daily.some((d) => d.users > 0);
    const st = u.settings;
    const active = st && storeUsers ? `${pct(st.chrome / storeUsers)}` : '-';
    const users = `<section class="panel wide chart usage-chart"><div class="panel-head"><h2>사용자</h2><span class="meta">${ago(u.at)} 갱신</span></div>
${desc('통계를 켠 Chrome, Edge 사용자 중 그날 방송 화면(모아보기), 팝업, 설정 중 하나라도 연 사람 수. 설치만 해 두고 안 쓰는 사람은 세지 않는다.')}
<div class="bigs">
${big(`어제 (${esc(u.yesterday.slice(5))})`, String(y?.users ?? 0), `Chrome ${y?.chrome ?? 0}, Edge ${y?.edge ?? 0}`)}
${big('이번 주', String(u.week), '월요일부터 한 번이라도 쓴 사람')}
${big('이번 달', String(u.month), '1일부터 한 번이라도 쓴 사람')}
${big('실제로 쓰는 비율', active, st ? `${esc(st.range)}${st.partial ? '(진행 중)' : ''} Chrome 사용자 ${st.chrome} ÷ 스토어 사용자 ${storeUsers ?? '-'}(어림값)` : '설정 기록이 오면 계산')}
</div>
${empty ? '<p class="meta">아직 하루 기록 없음 (배포 다음 날부터)</p>' : (() => {
        const rows = u.daily.map((d) => ({ date: d.date, value: d.users, title: `${d.date} 사용자 ${d.users} (Chrome ${d.chrome}, Edge ${d.edge})` }));
        // 넓은 화면은 넓은 비율, 휴대폰은 좁은 비율로 따로 그린다 (하나를 줄이면 글자와 막대가 너무 작아진다)
        return `<div class="only-wide">${barChart(rows, '날짜별 확장 사용자', 1100, 220)}</div><div class="only-narrow">${barChart(rows, '날짜별 확장 사용자')}</div>`;
    })()}</section>`;

    const judgedDays = u.days >= u.minDays;
    const features = () => `<section class="panel wide"><div class="panel-head"><h2>기능</h2><span class="meta">${u.days}일치</span></div>
${desc('어제 사용자 중 그 기능을 한 번이라도 쓴 사람의 비율과 추정 인원. 4주 칸은 최근 28일의 비율과 하루 평균 인원. 몇 번 썼는지는 세지 않는다.')}
${empty ? '<p class="meta">아직 하루 기록 없음 (배포 다음 날부터)</p>' : featureCols}</section>`;

    // 설정은 기본값이 무엇이냐에 따라 읽는 법이 달라 네 묶음으로 나눈다
    const GROUPS: { title: string; keys: string[]; text: string; judged: boolean; label: string }[] = [
        { title: '켜서 쓰는 기능', keys: ['advancedFilter', 'floating', 'template', 'chatTime', 'archiveOn', 'channelOff'], judged: true, label: '켠 비율',
          text: '기본이 꺼진 기능을 지금 켜 두고 있는 사람. 이 숫자가 곧 그 기능을 쓰는 사람의 비율이다. 낮으면 모르거나 필요 없다는 뜻이라 접을지 판단하는 주 대상.' },
        { title: '직접 만든 필터', keys: ['filterBadge', 'filterName', 'filterKeyword', 'filterExclude', 'filterSleep', 'filterChannel', 'filterPerson', 'filterMarker', 'filterNote'], judged: true, label: '있는 비율',
          text: '설치 때 들어가는 기본 필터 말고, 그런 필터를 직접 하나 이상 만든 사람. 그 종류의 필터를 쓰는 사람의 비율이다.' },
        { title: '꺼 둔 기본 기능', keys: ['markerOff', 'persistOff', 'jumpBottomOff', 'pointBoxOff', 'copyIdOff'], judged: false, label: '끈 비율',
          text: '기본으로 켜진 기능을 꺼 둔 사람. 쓰는 사람은 100%에서 뺀 값이다. 낮을수록 기본값이 잘 맞는다는 뜻이라 접을 대상이 아니다.' },
        { title: '값을 바꾼 설정', keys: ['maxChats', 'theme', 'positionDown', 'chatSideLeft', 'archiveDays', 'floatingBg'], judged: false, label: '바꾼 비율',
          text: '기본과 다른 값을 쓰는 사람. 높으면 기본값을 바꿀지 고민할 후보다. 언제 바꿨는지는 모른다(최대 개수는 예전 빌드 시절 값이 많다).' },
    ];
    const groups = st ? GROUPS.map((g) => {
        const items = g.keys.map((k) => st.items.find((i) => i.key === k)).filter((i): i is Ratio => !!i);
        return `<div class="group"><h3>${g.title}</h3>${desc(g.text)}${ratioTable(items, g.label, g.judged && st.weeks >= u.minWeeks, u.review, '4주', st.current ? '이번 주' : '')}</div>`;
    }).join('') : '';
    const settings = `<section class="panel wide"><div class="panel-head"><h2>설정</h2><span class="meta">${st ? `${esc(st.range)}${st.partial ? ' (진행 중)' : ''}, 사용자 ${st.users}명${st.current ? `. 이번 주 ${esc(st.current.range)} 진행 중, ${st.current.users}명` : ''}` : '기록 없음'}</span></div>
${desc(`그 주에 확장을 쓴 사람 중 해당하는 사람의 비율과 추정 인원. 4주 칸은 주 평균. 인원은 Cloudflare 표본 배율을 반영한 추정치라 몇 명 차이는 날 수 있다. 주에 한 번, 그 주에 처음 쓴 날의 설정 상태를 본다. ${st?.partial ? '배포 첫 주라 진행 중인 이번 주를 보여 준다.' : '첫 칸은 끝난 지난주. 이번 주 칸은 지금까지 온 기록이라 주 초반엔 자주 쓰는 사람 위주로 잡힌다. 판정은 지난주와 4주로만 한다.'}`)}
${st ? `<div class="groups">${groups}</div>
<p class="figure-line" style="margin-top:16px"><span class="label">브라우저 언어</span><span class="mono">${st.langs.slice(0, 8).map((l) => `${esc(l.lang)} ${pct(l.ratio)} (${l.n}명)`).join(', ')}</span></p>` : ''}</section>`;

    // 기능은 두 단으로 — 아래로 길어지지 않게
    const half = Math.ceil(u.features.length / 2);
    const sorted = [...u.features].sort((a, b) => b.avg - a.avg || b.now - a.now);
    const featureCols = `<div class="cols2">${ratioTable(sorted.slice(0, half), '어제', judgedDays, u.review)}${ratioTable(sorted.slice(half), '어제', judgedDays, u.review)}</div>`;
    return `${guide}<div class="grid two">${users}${settings}${features()}</div>`;
}

/** 시간별 막대. 몰림 칸은 주황 */
function hourChart(hours: TrafficReport['store']['hours'], W = 1100, H = 200): string {
    const L = 44, R = 20, T = 12, B = 28;
    const max = Math.max(1, ...hours.map((d) => d.sessions));
    const top = Math.ceil(max / 10) * 10;
    const step = (W - L - R) / Math.max(1, hours.length);
    const bw = Math.min(14, step * 0.62);
    const y = (v: number) => T + (H - T - B) * (1 - v / top);
    const grid = [0, top / 2, top].map((v) => `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
    const bars = hours.map((d, i) => {
        const x = L + i * step + (step - bw) / 2;
        const h = Math.max(d.sessions > 0 ? 2 : 0, y(0) - y(d.sessions));
        return `<g class="bar${d.surge ? ' surge' : ''}"><rect class="hit" x="${L + i * step}" y="${T}" width="${step}" height="${H - T - B}"/><rect x="${x}" y="${y(0) - h}" width="${bw}" height="${h}" rx="2"/><title>${esc(`${d.key.slice(5)}시 세션 ${d.sessions}, 설치 ${d.installs}${d.surge ? ', 몰림' : ''}`)}</title></g>`;
    }).join('');
    const labels = hours.map((d, i) => (d.key.endsWith(' 00') || d.key.endsWith(' 12') ? `<text class="axis" x="${L + i * step + step / 2}" y="${H - 8}" text-anchor="middle">${d.key.slice(5, 10)} ${d.key.slice(11)}시</text>` : '')).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="시간별 스토어 페이지 방문">${grid}${bars}${labels}</svg>`;
}

const link = (url: string | undefined, text: string) => (url ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text));

/** "스토어와 유입" 탭 위쪽: 오늘 비교, 경로, 시간별, 몰림과 후보, 방송 언급 */
function trafficStore(t: TrafficReport | undefined): string {
    if (!t) return '<p class="meta">아직 유입 보고서 없음 (traffic 작업, 30분마다)</p>';
    const s = t.store;
    const until = s.until ? `${s.until.slice(11)}시` : '-';
    const today = `<section class="panel"><div class="panel-head"><h2>오늘 스토어</h2><span class="meta">GA ${until}까지, ${ago(t.at)} 갱신</span></div>
${desc('스토어 상세 페이지 세션과 설치. GA는 3~4시간 늦게 들어오므로 어제와 지난 7일도 같은 시각까지만 더했다.')}
<table><thead><tr><th></th><th class="n">세션</th><th class="n">설치</th><th class="n">전환</th></tr></thead><tbody>
${s.compare.map((c) => `<tr><td>${esc(c.label)}</td><td class="n">${c.sessions}</td><td class="n">${c.installs}</td><td class="n">${c.sessions ? pct(c.installs / c.sessions) : '-'}</td></tr>`).join('')}
</tbody></table>
<p class="figure-line" style="margin-top:12px"><span class="label">최근 30분 (실시간, 경로 없음)</span><span class="mono">세션 ${s.realtime.sessions}, 설치 ${s.realtime.installs}</span></p></section>`;

    const sources = `<section class="panel"><div class="panel-head"><h2>스토어 유입 경로</h2><span class="meta">${until}까지</span></div>
${desc('괄호는 설치. ext_sidebar, ext_app_menu는 크롬 확장 메뉴, item-share-cb는 스토어 공유 버튼.')}
<table><thead><tr><th></th><th class="n">오늘</th><th class="n">어제</th><th class="n">7일 평균</th></tr></thead><tbody>
${s.sources.map((r) => `<tr><td class="mono">${esc(r.source)}</td><td class="n">${r.today[0]} <span class="meta">(${r.today[1]})</span></td><td class="n">${r.yesterday[0]} <span class="meta">(${r.yesterday[1]})</span></td><td class="n">${r.avg7}</td></tr>`).join('')}
</tbody></table></section>`;

    const hours = `<section class="panel chart wide"><div class="panel-head"><h2>시간별 스토어 방문</h2><span class="meta">최근 48시간</span></div>
${desc('한국 시각 한 시간마다의 세션. 주황은 몰림(6세션 이상이고 같은 시각 7일 평균과 시간 평균 중 큰 값의 3배 이상).')}
${hourChart(s.hours)}</section>`;

    const surgeItem = (g: TrafficReport['store']['surges'][number]) => `<li>${lamp('risk')}<div class="name">
<div>${esc(`${g.key.slice(5, 10)} ${g.key.slice(11)}시`)} 세션 ${g.sessions}, 설치 ${g.installs} <span class="meta">기준 ${g.threshold}</span></div>
<div class="meta mono">${esc(g.sources.map(([src, a, b]) => `${src} ${a}(${b})`).join(', '))}</div>
${g.candidates.length ? `<ul class="cands">${g.candidates.map((c) => `<li><span class="meta mono">${time(c.at)}</span> ${link(c.link, c.title)}<div class="meta">${esc(c.detail)}</div></li>`).join('')}</ul>` : '<p class="meta">방송 언급 없음</p>'}
${g.lives.length ? `<details><summary>그 시각 인기 라이브</summary><ul class="cands">${g.lives.map((l) => `<li>${esc(l.name)} <span class="meta">${l.viewers.toLocaleString()}명, ${esc(l.category)}</span><div class="meta">${esc(l.title)}</div></li>`).join('')}</ul></details>` : ''}
</div></li>`;
    const surges = `<section class="panel wide"><div class="panel-head"><h2>몰림과 원인 후보</h2><span class="meta">최근 48시간</span></div>
${desc('몰린 시간마다 그 앞 1시간의 방송 채팅 언급(약한 언급은 Jev가 채팅 수집 확장 얘기로 본 것만), 그 시각 치지직 인기 라이브.')}
${s.surges.length ? `<ul class="rows tall">${s.surges.map(surgeItem).join('')}</ul>` : '<p class="meta">몰림 없음</p>'}</section>`;

    const { mentions } = t.community;
    const broadcast = `<section class="panel wide"><div class="panel-head"><h2>방송 언급</h2><span class="meta">최근 24시간, <a href="/mentions">앞뒤 채팅</a></span></div>
${desc('확장 이름이 나온 치지직 방송 채팅.')}
${mentions.length ? `<ul class="cands">${mentions.map((m) => `<li>${link(m.link, m.channel)} <span class="meta">이름 ${m.strong}, 확프 ${m.weak}, 마지막 ${time(m.last)}</span><div class="meta">${esc(m.text)}</div></li>`).join('')}</ul>` : '<p class="meta">없음</p>'}</section>`;
    return `<div class="grid two" style="margin-bottom:16px">${today}${sources}${hours}${surges}${broadcast}</div>`;
}

/** "badgecollector.dev" 탭 위쪽: 오늘 유입, 페이지, 검색어, 클릭 */
function trafficSite(t: TrafficReport | undefined): string {
    if (!t) return '';
    const s = t.site;
    if (isErr(s)) return `<section class="panel"><div class="panel-head"><h2>오늘 사이트</h2></div><p class="err">${esc(s.error)}</p></section>`;
    const until = s.until ? `${s.until.slice(11)}시` : '-';
    const two = (rows: { name: string; today: number | string; yesterday: number | string }[]) => `<table><thead><tr><th></th><th class="n">오늘</th><th class="n">어제</th></tr></thead><tbody>
${rows.map((r) => `<tr><td class="mono">${esc(r.name)}</td><td class="n">${r.today}</td><td class="n">${r.yesterday}</td></tr>`).join('')}</tbody></table>`;
    const list = (rows: { name: string; n: number; sub?: string }[]) => rows.length ? `<table><tbody>${rows.map((r) => `<tr><td style="overflow-wrap:anywhere">${r.sub ? `${esc(r.sub)}<div class="meta mono">${esc(r.name)}</div>` : `<span class="mono">${esc(r.name)}</span>`}</td><td class="n">${r.n}</td></tr>`).join('')}</tbody></table>` : '<p class="meta">없음</p>';
    return `<div class="grid two" style="margin-bottom:16px">
<section class="panel"><div class="panel-head"><h2>오늘 사이트 유입</h2><span class="meta">GA ${until}까지, 어제도 같은 시각까지</span></div>
${desc('머문 방문이고 괄호는 전체 방문. extension은 확장 팝업과 설정의 링크. /chat/ 시험 방문, 스캐너, 확인된 봇은 뺐다.')}${two(s.sources.map((r) => ({ name: r.source, today: visitsText(...r.today), yesterday: visitsText(...r.yesterday) })))}</section>
<section class="panel"><div class="panel-head"><h2>많이 본 페이지</h2><span class="meta">조회수</span></div>${two(s.pages.map((r) => ({ name: r.path, today: r.today, yesterday: r.yesterday })))}</section>
<section class="panel"><div class="panel-head"><h2>치지직 채널로 넘어간 클릭</h2><span class="meta">최근 7일</span></div>
${desc('채널 페이지의 치지직 링크 클릭을 그 채널 페이지에 오기 전 페이지별로 나눴다. 홈에는 최근 바뀐 구독 배지 8개가 있다.')}
${s.toChzzk.length ? `<table><thead><tr><th></th><th class="n">클릭</th><th class="n">채널</th></tr></thead><tbody>${s.toChzzk.map((r) => `<tr><td>${esc(r.from)}</td><td class="n">${r.clicks}</td><td class="n">${r.channels}</td></tr>`).join('')}</tbody></table>` : '<p class="meta">없음</p>'}</section>
<section class="panel"><div class="panel-head"><h2>사이트 검색어</h2><span class="meta">최근 3일</span></div>${list(s.searches.map((r) => ({ name: r.term, n: r.n })))}</section>
<section class="panel"><div class="panel-head"><h2>나가는 링크 클릭</h2><span class="meta">최근 3일</span></div>${list(s.clicks.map((r) => ({ name: r.url.replace(/^https?:\/\/(www\.)?/, ''), n: r.n, sub: r.title })))}</section>
</div>`;
}

function render(live: LiveResult | undefined, bundle: BundleResult | undefined, info: Info | undefined, extra: Extra, reasons: Reason[]): string {
    const level = levelOf(reasons);
    const ga = info && !isErr(info.ga) ? info.ga : [];
    const stores = info && !isErr(info.stores) ? info.stores : undefined;
    const github = info && !isErr(info.github) ? info.github : undefined;
    const issues = github && !isErr(github.issues) ? github.issues : [];
    const today = ga.at(-1);
    const yesterday = ga.at(-2);
    const chrome = stores && !isErr(stores.chrome) ? stores.chrome : undefined;
    const firefox = stores && !isErr(stores.firefox) ? stores.firefox : undefined;

    // 모든 탭 위에 고정: 판정과 스토어 숫자
    const storeUsers = chrome?.users ? Number(String(chrome.users).replace(/[^\d]/g, '')) || null : null;
    const past = ga.slice(0, -1).slice(-7);
    const avg7 = past.length ? past.reduce((n, d) => n + d.installs, 0) / past.length : null;
    const stat = (label: string, value: string, sub: string) => `<div class="stat"><div class="label">${label}</div><div class="figure">${value}</div><div class="sub">${sub}</div></div>`;
    const strip = `<section class="strip">
<a class="verdict ${level}" href="#health">${lamp(level)}<div><div class="v-level">${LEVEL_LABEL[level]}</div><div class="v-why">${reasons.length ? `${esc(humanError(reasons[0].text))}${reasons.length > 1 ? ` 외 ${reasons.length - 1}건` : ''}` : '모든 검사 통과'}</div></div></a>
${stat('Chrome 스토어 사용자', esc(chrome?.users ?? '-'), `스토어 표시 어림값(주간), Firefox ${esc(firefox?.users ?? '-')}`)}
${stat('오늘 설치', today ? String(today.installs) : '-', '스토어 GA, 오늘은 진행 중')}
${stat('어제 설치', yesterday ? String(yesterday.installs) : '-', yesterday ? `스토어 페이지 방문 ${yesterday.visits}` : '')}
${stat('지난 7일 평균 설치', avg7 != null ? avg7.toFixed(1) : '-', '오늘 빼고')}
</section>`;

    // 주인공 차트와 감시 작업
    const chart = ga.length ? `<section class="panel chart wide"><div class="panel-head"><h2>스토어 설치</h2><span class="meta">최근 ${ga.length}일, 오늘은 진행 중</span></div>${desc('Chrome 웹 스토어 상세 페이지의 GA로 센 날짜별 설치. 막대에 마우스를 올리면 그날 스토어 페이지 방문과 사이트 방문도 보인다.')}${mainChart(ga)}
<details><summary>날짜별 표</summary><table><thead><tr><th>날짜</th><th class="n">설치</th><th class="n">스토어 페이지 방문</th><th class="n">badgecollector.dev 머문 방문(전체)</th><th class="n">페이지뷰</th></tr></thead><tbody>
${[...ga].reverse().map((d) => `<tr><td class="mono">${d.date.slice(5)}</td><td class="n">${d.installs}</td><td class="n">${d.visits}</td><td class="n">${visitsText(d.siteStayed, d.siteVisits)}</td><td class="n">${d.siteViews}</td></tr>`).join('')}
</tbody></table></details></section>` : `<section class="panel chart"><h2>스토어 설치</h2><p class="meta">GA 결과 없음</p></section>`;

    const hb = extra.heartbeat;
    const jobs = hb ? `<section class="panel"><div class="panel-head"><h2>감시 작업</h2><span class="meta">${time(hb.at)}</span></div><ul class="rows">
${hb.jobs.map((j) => `<li>${lamp(j.stale ? 'risk' : 'off', j.stale ? '멈춤' : '정상')}<span class="name">${esc(j.label)}</span><span class="when">${j.lastOk ? ago(j.lastOk) : '아직 안 돎'}</span></li>`).join('')}
${hb.services.map((s) => `<li>${lamp(s.state === 'active' ? 'off' : 'risk', s.state)}<span class="name">서비스 ${esc(s.name)}</span><span class="when">${s.state === 'active' ? '실행 중' : esc(s.state)}</span></li>`).join('')}
</ul></section>` : '';

    // 치지직 배포
    const d = extra.deploy;
    const deploy = d ? `<section class="panel"><div class="panel-head"><h2>치지직 배포</h2><span class="meta">${time(d.checkedAt)} 확인</span></div>
${d.error ? `<p class="err">${esc(d.error)}</p>` : ''}
<p class="figure-line"><span class="label">지금 HTML</span><span class="mono">${d.lastModified ? time(d.lastModified) : '-'}</span></p>
${d.history.length ? `<ul class="rows">${d.history.slice(0, 6).map((h) => `<li>${lamp('off')}<span class="name">${esc([...h.changed, ...h.added.map((x) => `+${x}`), ...h.removed.map((x) => `-${x}`)].join(', '))}</span><span class="when">${time(h.at)}</span></li>`).join('')}</ul>` : '<p class="meta">이 감시를 켠 뒤 배포 없음</p>'}
<details><summary>지금 파일 ${d.files.length}</summary><pre>${esc(d.files.join('\n'))}</pre></details></section>` : '';

    // 카나리
    const CANARY_TEXT = { ok: '정상', warn: '처음 보는 값', broken: '깨짐', error: '실행 실패' } as const;
    const canaryLevel = (s: CanaryResult['status']): Level | 'off' => (s === 'ok' ? 'off' : s === 'broken' ? 'broken' : 'risk');
    const canary = extra.canaries.length ? `<section class="panel"><div class="panel-head"><h2>카나리</h2></div><ul class="rows tall">
${extra.canaries.map((c) => `<li>${lamp(canaryLevel(c.status))}<div class="name"><div>${CANARY_LABEL[c.kind]}${c.status !== 'ok' ? ` <span class="${c.status === 'broken' ? 'err' : 'warn'}">${CANARY_TEXT[c.status]}, ${ago(c.since)}부터</span>` : ''}</div><div class="history">${[...c.history].reverse().slice(-12).map((h) => lamp(canaryLevel(h.status), `${time(h.at)} ${CANARY_TEXT[h.status]}`)).join('')}</div>${c.problems.length ? `<pre>${esc(c.problems.slice(0, 6).join('\n'))}</pre>` : ''}</div><span class="when">${ago(c.at)}</span></li>`).join('')}
</ul>${extra.canaries.some((c) => c.autofix) ? `<details><summary>자동 수정 후보</summary><pre>${esc(JSON.stringify(extra.canaries.find((c) => c.autofix)?.autofix, null, 2))}</pre></details>` : ''}</section>` : '';

    // 확장 동작
    const liveLevel = (v: string): Level | 'off' => (v === 'ok' ? 'off' : v === 'broken' ? 'broken' : 'risk');
    // 기능 전수 시험
    const feat = extra.features;
    const featRuns = feat ? [{ name: '실제 방송', r: feat.live, at: feat.at }, { name: '가짜 페이지', r: feat.full, at: feat.fullAt ?? feat.at }].filter((x) => x.r) : [];
    const featSec = `<section class="panel"><div class="panel-head"><h2>기능 전수 시험</h2><span class="meta">${feat ? `${esc(feat.commit)}, ${ago(feat.at)}` : '결과 없음'}</span></div>
${featRuns.length ? `<table><thead><tr><th>시험</th><th class="n">통과</th><th class="n">실패</th><th class="n">확인 못 함</th></tr></thead><tbody>
${featRuns.map(({ name, r, at }) => `<tr><td>${lamp(r!.failed ? 'risk' : 'off')} ${name} <span class="meta">${ago(at)}</span></td><td class="n">${r!.passed}</td><td class="n">${r!.failed}</td><td class="n">${r!.unknown}</td></tr>`).join('')}
</tbody></table>` : ''}${featRuns.some(({ r }) => r!.findings.length) ? `<ul>${featRuns.flatMap(({ r }) => r!.findings).map((f) => `<li>${esc(f.title)}</li>`).join('')}</ul>` : ''}</section>`;
    const liveSec = `<section class="panel"><div class="panel-head"><h2>확장 실제 시험</h2><span class="meta">${live ? `v${esc(live.version)}, ${ago(live.at)}` : '결과 없음'}</span></div>
${live?.error ? `<p class="err">${esc(humanError(live.error))}</p>` : ''}
${live?.runs.length ? `<table><thead><tr><th>시험</th><th class="n">방송 채팅</th><th class="n">모아보기</th><th class="n">배지</th></tr></thead><tbody>
${live.runs.map((r) => `<tr><td>${lamp(liveLevel(r.verdict))} ${r.url ? `<a href="${esc(r.url)}">${esc(r.name)}</a>` : esc(r.name)}${r.error ? `<div class="err">${esc(humanError(r.error))}</div>` : ''}</td><td class="n">${r.host}</td><td class="n">${r.pane}</td><td class="n">${r.paneWithBadge}</td></tr>`).join('')}
</tbody></table>` : ''}</section>`;

    // 번들
    let bundleSec = '';
    if (bundle) {
        const by = (s: Dependency['status']) => bundle.dependencies.filter((x) => x.status === s);
        const row = (x: Dependency) => `<tr><td>${esc(x.kind)}</td><td><code>${esc(x.name)}</code></td><td class="meta">${esc(x.where)}${x.detail ? `, ${esc(x.detail)}` : ''}</td></tr>`;
        const hist = bundle.history;
        const s = bundle.signals;
        bundleSec = `<section class="panel wide"><div class="panel-head"><h2>치지직 번들</h2><span class="meta">${ago(bundle.at)} 확인</span></div>
<div class="split">
<div><h3>확장이 기대는 이름</h3><p class="figure-line"><span class="label">있음</span><span class="mono">${by('ok').length} / ${bundle.dependencies.length}</span></p>
${by('gone').length ? `<p class="err">사라짐 ${by('gone').length}</p><table><tbody>${by('gone').map(row).join('')}</tbody></table>` : ''}
${by('absent').length ? `<details><summary>처음부터 못 찾음 ${by('absent').length}</summary><table><tbody>${by('absent').map(row).join('')}</tbody></table></details>` : ''}
<details><summary>있음 ${by('ok').length}</summary><table><tbody>${by('ok').map(row).join('')}</tbody></table></details>
${copyButton('prompt-risk', riskPrompt(reasons, live, bundle))}</div>
<div><h3>새 기능 흔적</h3><p class="meta mono">메시지 타입 ${Object.keys(s.msgTypes).length}, 소켓 cmd ${Object.keys(s.socketCmds).length}, 이벤트 ${s.eventTypes.length}, 경로 ${s.apiPaths.length}, CSS 이름 ${s.cssNames.length}</p>
${hist.length ? hist.slice(0, 5).map((h) => `<div class="change"><div class="meta mono">${time(h.at)}</div><pre>${esc(diffLines(h.diff).join('\n'))}</pre></div>`).join('') + copyButton('prompt-feature', featurePrompt(bundle)) : '<p class="meta">기록된 변화 없음</p>'}
<details><summary>메시지 타입, 소켓 cmd</summary><pre>${esc(Object.entries(s.msgTypes).map(([k, v]) => `${k} ${v}`).join('\n'))}\n\n${esc(Object.entries(s.socketCmds).map(([k, v]) => `${k} ${v}`).join('\n'))}</pre></details></div>
</div></section>`;
    }

    // 배지
    let badges = '';
    if (info && !isErr(info.badges)) {
        const b = info.badges;
        const badgeNames = readJson<Record<string, BadgeName>>('badge-names') ?? {};
        const card = (x: BadgeView) => `<li><img src="${esc(x.imageUrl)}" alt="" loading="lazy" width="32" height="32"><div>${badgeNames[x.imageUrl] ? `${esc(badgeNames[x.imageUrl].title)} ` : ''}<code>${esc(x.badgeId)}</code><div class="meta">${badgeNames[x.imageUrl]?.description ? `${esc(badgeNames[x.imageUrl].description)}, ` : ''}${esc(x.scope)}, ${time(x.firstSeen)} 처음, 채널 ${x.channels}</div></div></li>`;
        badges = `<section class="panel"><div class="panel-head"><h2>배지</h2></div>
<p class="figure-line"><span class="label">목록</span><span class="mono">${b.listed}</span></p>
<p class="figure-line"><span class="label">harvester 공통 배지</span><span class="mono">${b.common}</span></p>
<p class="figure-line"><span class="label">오늘 새 구독 배지</span><span class="mono">${b.subscriptionRecent}</span></p>
<p class="figure-line"><span class="label">목록에 없음</span><span class="mono${b.unlisted.length ? ' warn' : ''}">${b.unlisted.length}</span></p>
${b.unlisted.length ? `<ul class="badges">${b.unlisted.map(card).join('')}</ul>` : ''}
${b.recent.length ? `<details><summary>최근 14일 처음 보임 ${b.recent.length}</summary><ul class="badges">${b.recent.map(card).join('')}</ul></details>` : ''}</section>`;
    }

    // 스토어
    let store = '';
    if (stores) {
        const rel = isErr(stores.release) ? undefined : stores.release.version;
        const row = (name: string, x: typeof stores.chrome | typeof stores.firefox) => isErr(x)
            ? `<tr><td>${name}</td><td colspan="4" class="err">${esc(x.error)}</td></tr>`
            : `<tr><td>${name}</td><td class="n">${esc(x.users ?? '-')}</td><td class="n">${x.rating != null ? x.rating.toFixed(2) : '-'} <span class="meta">(${x.ratingCount ?? '-'})</span></td><td class="mono${rel && x.version && x.version !== rel ? ' warn' : ''}">${esc(x.version ?? '-')}</td><td class="mono">${day(x.updated)}</td></tr>`;
        store = `<section class="panel"><div class="panel-head"><h2>스토어</h2></div><table><thead><tr><th></th><th class="n">사용자</th><th class="n">평점</th><th>버전</th><th>갱신</th></tr></thead><tbody>
${row('Chrome', stores.chrome)}${row('Firefox', stores.firefox)}
<tr><td>GitHub 릴리스</td><td></td><td></td><td class="mono">${esc(rel ?? '-')}</td><td class="mono">${isErr(stores.release) ? '' : day(stores.release.published)}</td></tr>
</tbody></table></section>`;
    }

    // GitHub 열린 이슈
    let gh = '';
    if (github) {
        gh = `<section class="panel"><div class="panel-head"><h2>GitHub</h2></div>
<details><summary>열린 이슈 ${issues.length}</summary><ul class="issues">${issues.map((i) => `<li><a href="${esc(i.url)}"><span class="mono">#${i.number}</span> ${esc(i.title)}</a>${i.labels.map((l) => ` <span class="tag">${esc(l)}</span>`).join('')}</li>`).join('')}</ul></details></section>`;
    }

    // 사이트 방문
    const siteSec = ga.length ? `<section class="panel chart"><div class="panel-head"><h2>사이트 방문</h2><span class="meta">최근 ${ga.length}일</span></div>
${desc('badgecollector.dev의 날짜별 머문 방문(GA). 10초 넘게 보거나 2쪽 이상 본 방문이고, 괄호는 전체 방문. 확인된 봇은 뺐다. 둘의 차이가 갑자기 커지면 새 봇이 온 것일 수 있다. 오늘은 진행 중.')}
${barChart(ga.map((d) => ({ date: d.date, value: d.siteStayed, title: `${d.date} 머문 방문(전체) ${visitsText(d.siteStayed, d.siteVisits)}, 페이지뷰 ${d.siteViews}` })), '날짜별 사이트 머문 방문')}
<p class="figure-line"><span class="label">오늘 머문 방문(전체)</span><span class="mono">${today ? visitsText(today.siteStayed, today.siteVisits) : '-'} <span class="meta">어제 ${yesterday ? visitsText(yesterday.siteStayed, yesterday.siteVisits) : '-'}</span></span></p>
<p class="figure-line"><span class="label">오늘 페이지뷰</span><span class="mono">${today?.siteViews ?? '-'} <span class="meta">(어제 ${yesterday?.siteViews ?? '-'})</span></span></p></section>` : '';

    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="300"><title>Badge Collector 현황</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>
:root{color-scheme:light dark;
--page:#f5f5f4;--card:#ffffff;--raised:#efefee;--ink:#171717;--ink2:#525252;--muted:#737373;--line:rgba(23,23,23,.08);
--accent:#f2c200;--lamp-off:#d4d4d2;--ok:#16a34a;--risk:#c27a00;--broken:#dc2626;--shadow:0 1px 2px rgba(0,0,0,.05)}
@media (prefers-color-scheme:dark){:root{
--page:#141415;--card:#19191b;--raised:#232325;--ink:#ededed;--ink2:#a1a1a6;--muted:#85858b;--line:rgba(237,237,237,.08);
--accent:#f2c200;--lamp-off:#3a3a3d;--ok:#4cc38a;--risk:#f0a020;--broken:#e5484d;--shadow:none}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:14px/20px "Pretendard Variable",Pretendard,system-ui,sans-serif;font-variant-numeric:tabular-nums}
.mono,code,pre,.axis{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;font-size:12px}
td.mono{white-space:nowrap}
a{color:inherit;text-decoration:none;border-bottom:1px solid var(--line)}a:hover{border-color:var(--ink2)}
main{max-width:1440px;margin:0 auto;padding:24px 32px 48px}
.top{display:flex;align-items:baseline;gap:12px;margin-bottom:16px}
.brand{font-size:16px;font-weight:600}.brand span{color:var(--muted);font-weight:400}
.top .spacer{flex:1}
h1{font-size:32px;line-height:1;font-weight:500;margin:0}
h2{font-size:15px;line-height:20px;font-weight:500;margin:0}
h3{font-size:13px;font-weight:500;color:var(--ink2);margin:0 0 8px}
.meta{color:var(--muted);font-size:12px;line-height:16px}
.err{color:var(--broken);font-size:13px}.warn{color:var(--risk)}
/* 탈리 램프 */
.lamp{display:inline-block;flex:none;width:8px;height:8px;border-radius:50%;background:var(--lamp-off);vertical-align:middle}
.lamp.ok{background:var(--ok)}.lamp.risk{background:var(--risk)}.lamp.broken{background:var(--broken)}
.lamp.ok,.lamp.risk,.lamp.broken{box-shadow:inset 0 -1px 0 rgba(0,0,0,.2)}
/* 판정 띠 */
.verdict{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px;box-shadow:var(--shadow);margin-bottom:16px}
.verdict-head{display:flex;align-items:center;gap:12px}
.verdict-head .lamp{width:16px;height:16px}
.verdict-head .meta{margin-left:auto}
.verdict.risk h1{color:var(--risk)}.verdict.broken h1{color:var(--broken)}
.reasons{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:8px}
.reasons li{display:flex;align-items:baseline;gap:12px;color:var(--ink2);font-size:15px;line-height:22px}
.reasons .lamp{position:relative;top:-1px}
.calm{color:var(--ink2);margin:12px 0 0}
/* 숫자 */
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-bottom:16px}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;box-shadow:var(--shadow)}
.stat .label{color:var(--ink2);font-size:13px}
.stat .figure{font-size:32px;line-height:1;font-weight:500;margin:12px 0 8px}
.stat .sub{color:var(--muted);font-size:12px}
/* 패널 */
.layout{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:16px;align-items:start;margin-bottom:16px}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;align-items:start}
.panel{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;box-shadow:var(--shadow);min-width:0}
.panel.wide{grid-column:span 2}
.panel-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:16px}
.split{display:grid;grid-template-columns:1fr 1fr;gap:24px}
.figure-line{display:flex;justify-content:space-between;margin:0 0 8px;font-size:13px}.figure-line .label{color:var(--ink2)}
.rows{list-style:none;margin:0;padding:0}
.rows li{display:flex;align-items:center;gap:12px;min-height:36px;border-top:1px solid var(--line)}
.rows li:first-child{border-top:0}
.rows.tall li{align-items:flex-start;padding:12px 0}.rows.tall .lamp{margin-top:6px}
.rows .name{flex:1;min-width:0}
.rows .when{color:var(--muted);white-space:nowrap;font-size:12px}
.history{display:flex;gap:4px;margin-top:8px}.history .lamp{width:6px;height:6px}
table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:8px 12px 8px 0;border-top:1px solid var(--line);vertical-align:top;font-size:13px}
thead th{white-space:nowrap;border-top:0;color:var(--muted);font-weight:400;font-size:12px;padding-top:0}
.n{text-align:right;white-space:nowrap}
pre{white-space:pre-wrap;word-break:break-all;margin:8px 0 0;color:var(--ink2);font-size:12px;line-height:16px}
details{margin-top:12px}summary{cursor:pointer;color:var(--ink2);font-size:13px}summary:hover{color:var(--ink)}
.change{border-left:2px solid var(--line);padding-left:12px;margin-bottom:12px}
.badges{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}.badges li{display:flex;gap:12px;align-items:center}.badges img{width:32px;height:32px;object-fit:contain}
.issues{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:8px}.issues a{border:0}.issues a:hover{color:var(--ink2)}
.tag{font-size:11px;color:var(--muted);border:1px solid var(--line);border-radius:4px;padding:0 4px}
/* 차트 */
.chart svg{width:100%;height:auto;display:block}
.chart .gl{stroke:var(--line)}.chart .axis{fill:var(--muted);font-size:11px}
.chart .bar rect:not(.hit){fill:var(--lamp-off);transition:fill .15s cubic-bezier(.22,1,.36,1)}
.chart .bar.today rect:not(.hit){fill:var(--accent)}.chart .bar.surge rect:not(.hit){fill:var(--risk)}
.cands{list-style:none;margin:8px 0 0;padding:0;display:grid;gap:8px;font-size:13px}.cands li,.rows.tall .cands li{display:block;min-height:0;border-top:0;padding:0;min-width:0;overflow-wrap:anywhere}.cands .meta{font-size:12px}
.chart .bar:hover rect:not(.hit){fill:var(--ink2)}.chart .hit{fill:transparent}
/* 고정 띠와 탭 */
.strip{display:grid;grid-template-columns:minmax(0,1.5fr) repeat(4,minmax(0,1fr));gap:12px;margin-bottom:8px}
.strip .stat{padding:16px}.strip .stat .figure{font-size:26px;margin:10px 0 6px}
a.verdict{display:flex;align-items:center;gap:14px;margin:0;padding:16px 20px;border-radius:12px;border:1px solid var(--line);color:inherit}
a.verdict .lamp{width:14px;height:14px}
.v-level{font-size:22px;line-height:28px;font-weight:500}.verdict.risk .v-level{color:var(--risk)}.verdict.broken .v-level{color:var(--broken)}
.v-why{color:var(--ink2);font-size:13px;line-height:18px}
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin:8px 0 20px;overflow-x:auto}
.tabs a{border:0;border-bottom:2px solid transparent;margin-bottom:-1px;padding:12px 14px;color:var(--ink2);white-space:nowrap;display:inline-flex;align-items:center;gap:8px}
.tabs a:hover{color:var(--ink)}.tabs a[aria-selected="true"]{color:var(--ink);border-bottom-color:var(--accent);font-weight:500}
.tab[hidden]{display:none}
.desc{color:var(--ink2);font-size:13px;line-height:20px;margin:-6px 0 16px}
.tab>.desc{margin:0 0 16px;font-size:14px}
.grid.two{grid-template-columns:repeat(2,minmax(0,1fr))}.grid.two .panel.wide{grid-column:span 2}
.guide{margin-bottom:16px}.guide ul{margin:10px 0 0;padding-left:18px;color:var(--ink2);display:grid;gap:6px;font-size:13px;line-height:20px}.guide b{color:var(--ink);font-weight:500}
.bigs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}
.big{background:var(--raised);border-radius:10px;padding:14px 16px}.big .label{color:var(--ink2);font-size:13px}
.big .figure{font-size:28px;line-height:1;font-weight:500;margin:10px 0 6px}.big .sub{color:var(--muted);font-size:12px;line-height:16px}
.item{display:flex;gap:10px;align-items:flex-start}.item .lamp{margin-top:6px}
.reasons-panel{margin-bottom:16px}
.groups{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px}
.group h3{font-size:14px;color:var(--ink);margin:0 0 6px}.group .desc{margin:0 0 8px;font-size:12px;line-height:18px;min-height:54px}
.group td,.cols2 td{padding:7px 8px 7px 0}.group .item .meta,.cols2 .item .meta{font-size:11px;line-height:15px}
.cols2{display:grid;grid-template-columns:1fr 1fr;gap:24px}
.only-narrow{display:none}
@media (max-width:1100px){.groups{grid-template-columns:1fr 1fr}}
@media (max-width:760px){.groups,.cols2{grid-template-columns:1fr}.group .desc{min-height:0}.only-wide{display:none}.only-narrow{display:block}}
@media (max-width:1100px){.strip{grid-template-columns:repeat(3,minmax(0,1fr))}.strip .verdict{grid-column:span 3}}
@media (max-width:760px){.strip{grid-template-columns:1fr 1fr}.strip .verdict{grid-column:span 2}.bigs{grid-template-columns:1fr 1fr}.grid.two{grid-template-columns:1fr}.grid.two .panel.wide{grid-column:auto}}
@media (max-width:760px){.usage-chart .axis{font-size:15px}}
.prompt{position:absolute;left:-9999px;width:1px;height:1px}
button.copy{margin-top:12px;font:inherit;font-size:12px;height:32px;padding:0 12px;border-radius:8px;border:1px solid var(--line);background:var(--raised);color:var(--ink);cursor:pointer;transition:background-color .15s cubic-bezier(.22,1,.36,1)}
button.copy:hover{background:var(--line)}button.copy:active{transform:scale(.98)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
footer{margin-top:24px}
@media (max-width:1100px){.grid{grid-template-columns:1fr 1fr}.panel.wide{grid-column:span 2}}
@media (max-width:760px){main{padding:16px}.stats{grid-template-columns:1fr 1fr}.layout,.grid,.split{grid-template-columns:1fr}.panel.wide{grid-column:auto}h1{font-size:28px}.chart .axis{font-size:22px}}
</style></head><body><main>
<header class="top"><div class="brand">Badge Collector <span>현황</span></div><span class="spacer"></span><span class="meta">${time(Date.now())} 갱신</span><a class="meta" href="https://github.com/${REPO}/blob/master/docs/monitoring.md">docs/monitoring.md</a></header>
${strip}
<nav class="tabs" role="tablist">
<a href="#health" data-tab="health" role="tab">${level !== 'ok' ? lamp(level) : ''}확장 상태</a>
<a href="#usage" data-tab="usage" role="tab">확장 사용</a>
<a href="#store" data-tab="store" role="tab">스토어와 유입</a>
<a href="#site" data-tab="site" role="tab">badgecollector.dev</a>
<a href="#ops" data-tab="ops" role="tab">운영</a>
<a href="/screens">방송 화면</a>
<a href="/looks">원본 비교</a>
</nav>
<section class="tab" id="tab-health">
${desc('확장이 지금 트위치, 치지직 화면에서 제대로 도는지 보는 탭. 위 판정이 위험이나 깨짐이면 여기서 원인을 찾는다.')}
${reasons.length ? `<section class="panel reasons-panel"><h2>판정 근거</h2><ul class="reasons">${reasons.map((r) => `<li>${lamp(r.level)}<span>${esc(humanError(r.text))}</span></li>`).join('')}</ul></section>` : ''}
<div class="grid">
${withDesc(liveSec, 'ovm이 실제 Chromium에 스토어 최신 확장을 올려 방송을 열고, 모아보기에 채팅이 모이는지 6시간마다 본다. 방송 채팅은 있는데 모아보기가 0이면 깨짐.')}
${withDesc(featSec, '확장의 기능을 하나씩 실제로 조작해 본다. 실제 방송은 6시간마다와 치지직 배포 직후, 가짜 페이지는 하루 한 번과 코드가 바뀐 뒤.')}
${withDesc(canary, '선택자 카나리는 치지직 라이브와 다시보기 화면에서 확장이 찾는 요소(채팅창 등)가 그대로인지 6시간마다, 소켓 카나리는 치지직 채팅 소켓 메시지 형식이 그대로인지 1시간마다 본다.')}
${withDesc(deploy, '치지직 웹이 새로 배포되면 1분 안에 알아채고 카나리와 실제 시험을 바로 돌린다. 지금 HTML은 치지직 페이지가 마지막으로 바뀐 시각.')}
${withDesc(bundleSec, '치지직 웹 코드(번들)에 확장이 기대는 이름이 아직 있는지와, 새로 생긴 메시지 종류 같은 새 기능 흔적.')}
</div>
</section>
<section class="tab" id="tab-usage" hidden>
${jevPanel(extra.jevUsage)}
${usageTab(extra.usage, storeUsers)}
</section>
<section class="tab" id="tab-store" hidden>
${desc('스토어에서 얼마나 설치되고 어디서 들어오는지. 스토어별 사용자 수와 올라가 있는 버전도 여기 있다.')}
${trafficStore(extra.traffic)}
<div class="grid two">${chart}${withDesc(store, '스토어 공개 페이지에서 읽은 사용자, 평점, 버전. GitHub 릴리스보다 버전이 낮으면 아직 심사나 배포 중.')}</div>
</section>
<section class="tab" id="tab-site" hidden>
${desc('badgecollector.dev 사이트와 배지 수집. 확장과는 따로 돈다.')}
${trafficSite(extra.traffic)}
<div class="grid two">${siteSec}${withDesc(badges, '확장이 jsDelivr로 받는 치지직 배지 목록과, harvester가 채팅에서 본 배지를 견준다. 목록에 없는 배지는 추가 후보.')}</div>
</section>
<section class="tab" id="tab-ops" hidden>
${desc('ovm 감시 작업이 제때 도는지와 GitHub 열린 이슈.')}
<div class="grid two">${withDesc(jobs, 'ovm crontab 작업이 정해진 간격 안에 성공했는지. 멈춤이면 ovm의 ~/.local/state/badge-collector/logs 확인.')}${withDesc(gh, '리포에 열려 있는 이슈.')}</div>
</section>
<footer class="meta">ovm 192.168.1.162, 5분마다 새로고침</footer>
</main>
<script>
// 탭: 주소의 #이름으로 고른다(새로고침해도 같은 탭)
const tabLinks = [...document.querySelectorAll('[data-tab]')];
function showTab() {
  const want = location.hash.slice(1);
  const id = document.getElementById('tab-' + want) ? want : 'health';
  for (const s of document.querySelectorAll('.tab')) s.hidden = s.id !== 'tab-' + id;
  for (const a of tabLinks) a.setAttribute('aria-selected', String(a.dataset.tab === id));
}
addEventListener('hashchange', showTab);
showTab();
// http(LAN)라 navigator.clipboard가 없을 수 있다. 숨긴 textarea를 골라 execCommand로 복사한다
for (const b of document.querySelectorAll('button.copy')) b.addEventListener('click', async () => {
  const t = document.getElementById(b.dataset.target);
  try { await navigator.clipboard.writeText(t.value); } catch { t.select(); document.execCommand('copy'); }
  b.textContent = '복사됨'; setTimeout(() => (b.textContent = '프롬프트 복사'), 1500);
});
</script></body></html>`;
}

async function main(): Promise<void> {
    const live = readJson<LiveResult>('live');
    const bundle = readJson<BundleResult>('bundle');
    const info = readJson<Info>('info');
    const extra: Extra = {
        deploy: readJson<DeployState>('deploy'),
        canaries: (['selector', 'vod', 'socket'] as const).map((k) => readJson<CanaryResult>(`canary-${k}`)).filter((c): c is CanaryResult => !!c),
        features: readJson<FeaturesState>('features'),
        heartbeat: readJson<Heartbeat>('heartbeat'),
        usage: readJson<UsageSummary | Err>('usage'),
        jevUsage: readJson<JevUsage | Err>('jev-usage'),
        traffic: readJson<TrafficReport>('traffic'),
    };
    const reasons = reasonsOf(readJson<Ledger>('incidents'));

    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, render(live, bundle, info, extra, reasons));

    console.log(`[render] ${new Date().toISOString()} ${levelOf(reasons)} ${reasons.length}`);
}

main().catch((err) => {
    console.error(`[render] ${new Date().toISOString()}`, err);
    process.exit(1);
});
