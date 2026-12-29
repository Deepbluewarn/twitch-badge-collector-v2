/**
 * Discord 알림의 문구. 감시 알림은 모두 여기서 만든 한 가지 모양으로 나간다.
 *
 *   🔴 어디: 무슨 일          첫 줄만 읽어도 된다. 색이 등급이다
 *   숫자나 이유 한 줄          있을 때만
 *   → 할 일이나 링크          있을 때만. 없으면 할 일이 없다
 *
 * 색: 🔴 지금 고쳐야 함, 🟡 지켜볼 문제, 🟢 해결, 🔵 소식
 *
 * 사건의 title, lines는 현황판과 이슈에 쓰는 기술 설명이라 여기 싣지 않는다. 사건을 새로 만들면 noticeOf에 한 줄을
 * 더한다. 안 더하면 notice.test.ts가 실패한다. 할 일이 없는 참고는 null을 돌려주면 보내지 않고 현황판에만 남는다.
 */
import type { Alert, Level } from './incidents.ts';

export interface Notice {
    where: string;
    what: string;
    /** 숫자, 이유 한 줄 */
    fact?: string;
    /** 할 일이나 링크 */
    todo?: string;
}

type Source = Pick<Alert, 'key' | 'title' | 'lines' | 'level' | 'evidence'>;

const PART: Record<string, string> = { displayName: '닉네임', messageText: '채팅 내용', donationText: '후원 내용', badge: '배지', blindText: '가려진 채팅', usernameContainer: '닉네임 영역' };
const BADGE: Record<string, string> = { role: '역할', rank: '후원 순위', fevertime: '피버타임', donation: '후원', subscription: '구독', cheatkey: '치트키', recap: '올타임 시청자', hall_of_fame: '명예의전당', popup: '팝업스토어', achievement: '스트리머 업적' };
const KIND: Record<string, string> = { 1: '일반 채팅', 10: '후원', 11: '구독', 12: '구독 선물', 13: '파티 후원', 15: '상점 구매', 30: '안내' };
const FIELD: Record<string, string> = { name: '닉네임', text: '채팅 내용', badges: '배지', verdict: '필터 결과' };

/** 감시 작업의 이름. 확인(check)과 작업(job) 이름이 섞여 있다 */
export const JOB_NAME: Record<string, string> = {
    deploy: '치지직 업데이트 감지', dispatch: '알림 발송', socket: '채팅 데이터 검사', badges: '새 배지 확인', canary: '라이브 화면 검사', selector: '라이브 화면 검사', vod: '다시보기 화면 검사',
    live: '실제 방송 수집 시험', main: '치지직 라이브 수집 시험', features: '기능 시험', 'store-features': '스토어 버전 기능 시험', update: '업데이트 시험', background: '숨긴 탭 수집 시험', look: '원본 비교', card: '새 카드 정리', bundle: '치지직 코드 검사',
    info: '스토어 정보 수집', usage: '사용 통계 수집', pull: '감시 코드 갱신', ota: '원격 수정 전달 확인', spike: '스토어 방문 확인', traffic: '유입 보고서', stats: '하루 통계', contact: '익명 문의',
    channels: '구독 배지 페이지 갱신', publish: '스토어 배포 시작', 'publish-result': '스토어 배포 결과 확인', screens: '방송 화면 수집', mentions: '방송 언급 확인', mention: '방송 언급 확인',
    collect: '사용자 수집 비율 확인', jev: 'AI로 만들기 확인', issues: '감시 이슈', heartbeat: '감시 작업 확인',
};
const SOURCE: Record<string, string> = { '(direct)': '직접', google: '구글', ext_sidebar: '스토어 추천', 'fmkorea.com': '에펨코리아', 'cafe.naver.com': '네이버 카페' };

/** 채팅 수집에 영향을 줄 수 있는 변화의 종류 (bundle.ts diffSignals) */
const CHAT_CHANGE: Record<string, string> = { '메시지 타입': '채팅 종류', '소켓 cmd': 'SOCKET 신호', '이벤트 타입': '이벤트', '후원 카드 갈래': '후원 종류', '채팅 번역 키': '채팅 문구' };

const url = (lines: string[]) => lines.map((l) => /https?:\/\/\S+/.exec(l)?.[0]).find(Boolean);
const link = (text: string, to?: string) => (to ? `[${text}](<${to}>)` : undefined);
const LOOKS = link('비교 화면', 'http://192.168.1.162:3400/looks');
/** 받침에 맞는 이/가 */
export const subject = (w: string) => {
    const c = w.charCodeAt(w.length - 1) - 0xac00;
    return `${w}${c >= 0 && c < 11172 && c % 28 ? '이' : '가'}`;
};
/** 받침에 맞는 을/를 */
const object = (w: string) => `${w}${subject(w).endsWith('이') ? '을' : '를'}`;

/** "type 10 3건, type 11 2건" → "후원, 구독" */
const kinds = (lines: string[]) => [...(lines[0] ?? '').matchAll(/type (\d+) /g)].map((m) => KIND[m[1]] ?? '새 종류').filter((k, i, all) => all.indexOf(k) === i).join(', ');
const outOf = (title: string) => {
    const m = /(\d+)건 중 (\d+)건/.exec(title);
    return m ? `${m[1]}건 중 ${m[2]}건` : undefined;
};
const join = (...xs: (string | undefined)[]) => xs.filter(Boolean).join(', ') || undefined;

const SOCKET: [RegExp, string][] = [
    [/^후원 extras/, '후원 금액을 읽지 못함'],
    [/^profile\.nickname/, '닉네임을 읽지 못함'],
    [/배지/, '배지를 읽지 못함'],
    [/^블라인드/, '가려진 채팅을 구분하지 못함'],
    [/^접속 완료|^채팅 채널/, '채팅 서버에 연결하지 못함'],
];

function main(key: string, a: Source): Notice | null {
    const store = key.startsWith('store:');
    const id = store ? key.slice(6) : key;
    const where = `치지직 라이브${store ? ' (스토어 버전)' : ''}`;
    const [group, field, badge] = id.split(':');
    if (id === 'no-pane') return { where, what: '수집 창이 표시되지 않음' };
    if (id === 'empty-pane') return { where, what: '채팅이 수집되지 않음', fact: /방송 채팅 \d+줄/.exec(a.lines.join(' '))?.[0] };
    if (id === 'socket-path') return { where, what: 'SOCKET 수집이 동작하지 않음', fact: a.title.includes('대체') ? 'DOM으로 수집은 계속됨' : undefined };
    if (id === 'dom-silent') return { where, what: 'DOM 수집이 동작하지 않음', fact: 'SOCKET으로 수집은 계속됨' };
    if (id === 'ota-rev') return { where, what: '배포한 선택자가 확장에 적용되지 않음' };
    if (id === 'compare:html-only') return { where, what: '일부 채팅이 수집되지 않음', fact: /원래 채팅에만 (\d+)건/.exec(a.title)?.[1].concat('건') };
    if (group === 'compare' && field === 'missing') return { where, what: `${BADGE[badge] ? `${BADGE[badge]} ` : '일부 '}배지가 필터에 걸리지 않음`, fact: outOf(a.title) };
    // DOM 쪽만의 차이라 할 일이 없다
    if (group === 'compare' && field === 'extra') return null;
    if (group === 'compare') return { where, what: field === 'verdict' ? '일부 채팅에 필터가 다르게 적용됨' : `일부 채팅의 ${subject(FIELD[field] ?? '내용')} 화면과 다름`, fact: join(outOf(a.title), kinds(a.lines)) };
    if (group === 'render') return { where: `치지직 수집 창${store ? ' (스토어 버전)' : ''}`, what: `일부 채팅에 ${subject(FIELD[field] ?? '내용')} 표시되지 않음`, fact: join(outOf(a.title), kinds(a.lines)) };
    return undefined as never;
}

function selector(vod: boolean, rest: string, a: Source): Notice | null {
    const where = vod ? '치지직 다시보기' : '치지직 라이브';
    const [name, kind] = rest.split(':');
    if (name === 'notice') return null;
    if (/^chatRoom/.test(name)) return { where, what: kind ? '일부 방송에서 채팅창을 찾지 못함' : '채팅창을 찾지 못해 수집 창을 표시할 수 없음' };
    const part = PART[name] ?? '채팅 화면 일부';
    if (kind === 'missed') return { where, what: 'DOM 수집이 일부 배지를 읽지 못함', fact: /\d+\/\d+장/.exec(a.title)?.[0].replace(/(\d+)\/(\d+)장/, '$2개 중 $1개') };
    if (kind === 'channels') return { where, what: `일부 방송에서 DOM 수집이 ${object(part)} 읽지 못함` };
    if (kind === 'branch') return { where, what: `DOM 수집이 ${object(part)} 읽는 방법 중 하나가 동작하지 않음`, fact: '다른 방법으로 수집은 계속됨' };
    return a.level === 'broken' ? { where, what: `${object(part)} 읽지 못함` } : { where, what: `DOM 수집이 ${object(part)} 읽지 못함`, fact: 'SOCKET으로 수집은 계속됨' };
}

const LIVE: Record<string, string> = { 'no-pane': '수집 창이 표시되지 않음', 'empty-pane': '채팅이 수집되지 않음', low: '채팅이 일부만 수집됨', 'no-name': '수집한 채팅에 닉네임이 없음', 'no-badge': '수집한 채팅에 배지가 없음' };
const UPDATE: Record<string, string> = { version: '새 버전으로 업데이트되지 않음', pane: '업데이트 뒤 수집 창이 사라지거나 둘이 됨', lost: '업데이트하면 수집한 채팅이 사라짐', notice: '업데이트가 끝났는데 새로고침 안내가 표시됨', stopped: '업데이트 뒤 채팅이 수집되지 않음', gap: '업데이트하는 동안 수집한 채팅이 사라짐', 'gap-notice': '업데이트 뒤 새로고침 안내가 표시되지 않음' };
const BACKGROUND: Record<string, string> = { pane: '탭을 숨긴 동안 일부 채팅이 수집되지 않음', archive: '탭을 숨긴 동안 일부 채팅이 보관함에 저장되지 않음', stopped: '숨겼던 탭으로 돌아온 뒤 채팅이 수집되지 않음' };
const TOKEN = '새 토큰을 발급해 ovm의 ops.env에 입력';

/** 사건 하나의 문구. null이면 Discord로 보내지 않는다. 모르는 사건이면 undefined */
export function noticeOf(a: Source): Notice | null | undefined {
    const [check, ...tail] = a.key.split(':');
    const rest = tail.join(':');
    const last = tail.at(-1) ?? '';
    switch (check) {
        case 'main': return main(rest, a);
        case 'selector':
        case 'vod': return selector(check === 'vod', rest, a);
        case 'live': {
            const part = rest.slice(0, -last.length - 1);
            return { where: part === '치지직 (소켓 끔)' ? '치지직 라이브 (DOM 수집)' : part, what: LIVE[last] ?? '채팅 수집에 문제가 있음', fact: /방송 채팅 \d+줄, 수집 창 \d+줄/.exec(a.lines.join(' '))?.[0].replace('수집 창', '수집') };
        }
        case 'socket':
            if (tail[0] === 'warn') return null;
            return { where: '치지직 라이브', what: SOCKET.find(([re]) => re.test(rest))?.[1] ?? '채팅 데이터를 읽지 못함', fact: /(\d+)\/(\d+)/.exec(a.title)?.[0].replace(/(\d+)\/(\d+)/, '$2건 중 $1건') };
        case 'mirror': return { where: '치지직 수집 창', what: '카드 모양이 치지직과 달라짐' };
        case 'bundle': return { where: '치지직', what: '확장이 사용하던 항목이 치지직에서 사라짐', fact: rest.replace(/^gone:/, '') };
        case 'features': return { where: { live: '기능 시험 (실제 방송)', full: '기능 시험', store: '기능 시험 (스토어 버전)' }[tail[0]] ?? '기능 시험', what: `${a.title.split(': ').slice(1).join(': ')} 실패`, fact: /(?:조합 \d+|시나리오): [^@(]+/.exec(a.lines.join('\n'))?.[0].trim() };
        case 'update': return { where: '업데이트 시험', what: UPDATE[tail[0]] ?? '문제가 있음', fact: tail[1]?.replace('소켓', 'SOCKET') };
        // 화면 경로의 유실은 며칠 모아 보는 중이라 현황판에만 (background-judge.ts)
        case 'background': return a.level === 'info' ? null : { where: '숨긴 탭 수집 시험', what: BACKGROUND[tail[0]] ?? '문제가 있음', fact: a.lines[0] };
        case 'collect': {
            const [now, base] = [...a.title.matchAll(/([\d.]+)%/g)].map((m) => m[1]);
            return { where: `${{ chrome: 'Chrome', edge: 'Edge' }[rest] ?? rest} 사용자`, what: '채팅이 수집된 사용자 비율이 떨어짐', fact: base && `${base}% → ${now}%` };
        }
        case 'jev': {
            const n = [...a.title.matchAll(/(\d+)건/g)].map((m) => m[1]);
            if (rest === 'error') return { where: 'AI로 만들기', what: '요청이 실패함', fact: n[1] && `최근 1시간 실패 ${n[0]}건, 성공 ${n[1]}건` };
            if (rest === 'global') return { where: 'AI로 만들기', what: '하루 사용 한도에 도달해 모두 사용할 수 없음', fact: join(n[0] && `거절 ${n[0]}건`, '오전 9시에 초기화') };
            return null;
        }
        case 'ota': return last === 'selectors-old' ? null : { where: '원격 수정', what: `${last === 'badges' ? '배지 목록이' : '새 선택자가'} 사용자에게 전달되지 않음`, fact: /\d+분째/.exec(a.title)?.[0] };
        case 'issues':
            if (rest === 'token-expiring') return { where: '감시 서버', what: '감시 이슈 토큰 만료 예정', fact: /\d+일 뒤/.exec(a.title)?.[0], todo: TOKEN };
            return { where: '감시 서버', what: '감시 이슈를 열지 못함', fact: rest === 'permission' ? '토큰 권한 부족' : '토큰 만료 또는 삭제', todo: TOKEN };
        case 'publish':
            if (rest === 'token-expiring') return { where: '스토어 배포', what: '배포 토큰 만료 예정', fact: /\d+일 뒤/.exec(a.title)?.[0], todo: TOKEN };
            return { where: '스토어 배포', what: '새벽 4시 배포를 시작하지 못함', fact: '오전 중에 GitHub 예약이 대신 실행' };
        case 'publish-result': return { where: '스토어 배포', what: '배포 작업 실패', todo: link('실행 기록', url(a.lines)) };
        case 'heartbeat': {
            if (tail[0] === 'job') return { where: '감시 서버', what: `${JOB_NAME[last] ?? last} 멈춤` };
            return { where: '감시 서버', what: `${{ 'badge-harvester': '배지 수집', 'badge-dashboard': '현황판', 'badge-mentions': '방송 언급 확인' }[last] ?? last} 멈춤` };
        }
        case 'blind': return { where: '감시 서버', what: `${JOB_NAME[tail[0]] ?? tail[0]} 실패${tail[1] ? ` (${tail.slice(1).join(':').replace('소켓 끔', 'DOM 수집')})` : ''}`, fact: /\d+번 연달아/.exec(a.title)?.[0].replace('번 연달아', '번 연속') };
        case 'badge': {
            const b = a.evidence as { name?: string; imageUrl?: string } | undefined;
            return { where: '새 배지', what: b?.name?.replace(/\s+:\s*/g, ': ').trim() || '이름 확인 필요', todo: join('목록에 추가', link('그림', b?.imageUrl)) };
        }
        case 'mention': {
            const m = /언급: (.+) \((\d+)시, 시청 ([\d,]+)명, (\d+)건\)$/.exec(a.title);
            return { where: '방송 언급', what: m ? m[1] : a.title, fact: a.lines[0]?.startsWith('"') ? a.lines[0] : undefined, todo: link('방송', url(a.lines)) };
        }
        case 'spike': return { where: '스토어 방문 증가', what: /최근 30분 \d+명/.exec(a.title)?.[0] ?? '최근 30분' };
        case 'traffic': {
            const m = /몰림 (\d+)-(\d+) (\d+)시: 세션 (\d+), 설치 (\d+)/.exec(a.title);
            const from = /^경로: (.+)$/.exec(a.lines[0] ?? '')?.[1].split(', ').slice(0, 3).map((s) => s.replace(/\(\d+\)$/, '').replace(/^\S+/, (x) => SOURCE[x] ?? x)).join(', ');
            return { where: '스토어 방문 증가', what: m ? `${Number(m[1])}월 ${Number(m[2])}일 ${Number(m[3])}시` : a.title, fact: m ? join(`방문 ${m[4]}, 설치 ${m[5]}`, from) : undefined, todo: link('원인 후보', url(a.lines.filter((l) => l.startsWith('후보')))) };
        }
        case 'bundle-change': {
            // 이벤트 페이지처럼 채팅과 무관한 변화가 대부분이다. 채팅에 새 종류가 생긴 것만 알린다 (bundle.ts diffLines)
            const chat = a.lines.flatMap((l) => {
                const m = /^([+-]) ([^:]+): (.+)$/.exec(l);
                return m && CHAT_CHANGE[m[2]] ? [{ sign: m[1], kind: CHAT_CHANGE[m[2]], items: m[3] }] : [];
            });
            if (!chat.length) return null;
            const what = [...new Set(chat.map((c) => `${subject(c.kind)} ${c.sign === '+' ? '추가됨' : '사라짐'}`))].join(', ');
            return { where: '치지직 채팅 변경', what, fact: chat.map((c) => c.items).join(', ').slice(0, 200) };
        }
        // 기준을 맞추는 동안은 참고로만 온다 (look-check.ts ALERT_FROM)
        case 'look':
            if (a.level === 'info') return null;
            if (rest === 'missing') return { where: '원본 비교', what: '일부 채팅 종류를 확인하지 못함', fact: a.title.split(': ')[1], todo: LOOKS };
            return { where: '치지직 수집 창', what: `${a.title.split('의 모양이')[0]}의 모양이 원본과 다름`, fact: a.title.split(': ')[1], todo: LOOKS };
        case 'card':
            if (/뽑지 못함/.test(a.title)) return { where: '치지직 채팅', what: '새 카드 발견, 모양은 확인하지 못함', fact: rest };
            return { where: '치지직 채팅', what: '새 카드를 이슈로 정리함', fact: rest, todo: link('카드 그림', url(a.lines)) };
        case 'card-hidden': return { where: '치지직 채팅', what: '새 데이터가 채팅창에는 표시되지 않음', fact: rest };
        case 'socket-rare':
            // mirror:는 이미 따라 그리는 장식을 처음 본 것이다
            return tail[0] === 'mirror' ? null : { where: '치지직 채팅', what: '처음 보는 종류의 채팅', fact: rest };
        case 'deploy': return null;
    }
    return undefined;
}

const COLOR: Record<Level, string> = { broken: '🔴', risk: '🟡', info: '🔵' };

export function duration(ms: number): string {
    const m = Math.max(1, Math.round(ms / 60_000));
    if (m < 60) return `${m}분`;
    const h = Math.round(m / 60);
    return h < 48 ? `${h}시간` : `${Math.round(h / 24)}일`;
}

/** 알림 하나의 줄들. 보내지 않을 것이면 빈 배열 */
export function noticeLines(a: Alert, now: number): string[] {
    // 모르는 사건도 잃지 않는다. 문구가 없다는 것은 시험이 먼저 알려 준다
    const n = noticeOf(a) ?? (noticeOf(a) === null && a.level === 'info' ? null : { where: '감시', what: a.title });
    if (!n) return [];
    const head = `${n.where}: ${n.what}`;
    if (a.state === 'resolved') return [`**🟢 해결, ${head}**`, `${duration(now - a.firstSeen)} 만`];
    const age = a.state === 'recur' ? ` (${duration(now - a.firstSeen)}째)` : '';
    const issue = a.issue && link(`이슈 #${a.issue.split('/').at(-1)}`, a.issue);
    const todo = join(n.todo, issue);
    return [`**${COLOR[a.level]} ${head}${age}**`, ...(n.fact ? [n.fact] : []), ...(todo ? [`→ ${todo}`] : [])];
}
