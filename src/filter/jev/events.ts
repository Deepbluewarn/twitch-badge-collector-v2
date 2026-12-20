/**
 * 'AI로 만들기' 이용 기록(docs/adr/0003-jev-usage-events.md). 실패율과 결과를 실제로 쓰는지 보려고 중계 서버에 보낸다.
 *
 *  - make: 만들기 한 번의 결과. 채움, 만들지 않음(이유 코드), 조건 없음, 오류와 만든 필터, 조건 종류의 개수
 *  - decision: 채운 필터를 어떻게 했는지. 추가(그대로, 고쳐서), 확인 창에서 취소, 창을 닫음, 다시 만듦
 *
 * 문장, 값(닉네임, 글자, 배지 이름), 채널, 탭 이름은 보내지 않는다. 두 기록은 만들기마다 새로 만드는 번호로만 잇는다.
 * 중계 서버를 쓰는 만들기만(내 키로 바로 부르면 보내지 않는다), 익명 사용 통계를 켠 Chrome, Edge만.
 * 빼려면 이 파일을 부르는 곳(JevCard, FilterAddDialog, FilterInputFormList의 report*)을 지우면 된다.
 */
import type { AtomicFilterElement, FilterType } from '@/interfaces/filter';
import type { FilterDraft } from '../ai-json';
import { ANONYMOUS_STATS_KEY, statsEnabled } from '@/telemetry/usage-stats';
import type { Hint, Plan } from './plan';
import { RELAY_URL, clientId } from './client';

export type MakeOutcome = 'filled' | 'hint' | 'unclear' | 'error';
export type Decision = 'added' | 'cancelled' | 'abandoned' | 'remade';
type Cat = 'badge' | 'name' | 'keyword' | 'kind';

export interface MakeEvent {
    kind: 'make';
    id: string;
    platform: string;
    outcome: MakeOutcome;
    hints: Hint[];
    drafts: number;
    conds: Record<Cat, number>;
    /** Jev 호출 수 */
    calls: number;
    ms: number;
    /** 문장 길이 */
    length: number;
    /** 따옴표 없는 문장에서 값을 골랐다 */
    guessed: boolean;
    channel: boolean;
    tab: boolean;
}
export interface DecisionEvent {
    kind: 'decision';
    id: string;
    platform: string;
    decision: Decision;
    /** 추가할 때 AI가 채운 것에서 바꿨는지 */
    edited: boolean;
    /** 추가한 필터 수 */
    drafts: number;
    /** 만들기에서 결정까지 초 */
    secs: number;
}
export type JevEvent = MakeEvent | DecisionEvent;

const CATS: Cat[] = ['badge', 'name', 'keyword', 'kind'];

export function makeEvent(o: { id: string; platform: string; request: string; plan?: Plan; error?: boolean; calls: number; ms: number }): MakeEvent {
    const plan = o.plan;
    const rows = plan?.drafts.flatMap(d => d.rows) ?? [];
    // 지우기, 고치기 후보를 찾았으면 채운 것으로 센다(drafts는 0)
    const outcome: MakeOutcome = o.error || !plan ? 'error' : plan.drafts.length || plan.removals?.length ? 'filled' : plan.hints.length ? 'hint' : 'unclear';
    return {
        kind: 'make', id: o.id, platform: o.platform, outcome,
        hints: plan?.hints ?? [],
        drafts: plan?.drafts.length ?? 0,
        conds: Object.fromEntries(CATS.map(c => [c, rows.filter(r => r.category === c).length])) as Record<Cat, number>,
        calls: o.calls, ms: Math.round(o.ms), length: o.request.length,
        guessed: !!plan?.guessed, channel: !!plan?.channel, tab: !!plan?.drafts.some(d => d.tabId),
    };
}

/** 필터 목록이 AI가 채운 것과 같은지 보는 열쇠. 순서는 보지 않는다(폼에 띄운 것이 먼저 추가된다) */
export function draftsKey(list: { type: FilterType; rows: AtomicFilterElement[] }[]): string {
    const one = (d: { type: FilterType; rows: AtomicFilterElement[] }) =>
        `${d.type}:${d.rows.filter(r => r.value).map(r => `${r.category}|${r.type}|${r.value}|${r.userId ?? ''}`).sort().join(',')}`;
    return list.map(one).sort().join(';');
}

/** 보낼 수 있는지. 익명 사용 통계를 끈 사람과 Firefox는 보내지 않는다 */
async function allowed(): Promise<boolean> {
    if (import.meta.env.BROWSER === 'firefox') return false;
    try {
        return statsEnabled((await browser.storage.local.get(ANONYMOUS_STATS_KEY))[ANONYMOUS_STATS_KEY]);
    } catch { return false; }
}

/** 보내고 잊는다. 실패해도 화면에 아무 일도 없다 */
export async function sendJevEvent(ev: JevEvent, fetchImpl: typeof fetch = fetch): Promise<void> {
    if (!await allowed()) return;
    let v = '';
    try { v = browser.runtime.getManifest().version; } catch { /* 버전 없이도 보낸다 */ }
    try {
        await fetchImpl(RELAY_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ client: await clientId(), event: { ...ev, v } }),
            keepalive: true,
        });
    } catch { /* 기록일 뿐 */ }
}

/**
 * 추가 창 하나에서 AI로 채운 결과 하나를 따라간다. 결정은 마지막 것이 남는다(취소한 뒤 추가하면 둘 다 보낸다).
 * start: 채운 필터를 폼에 띄울 때, decide: 추가, 취소, 닫기, 다시 만들기
 */
export function createDecisionTracker(send: (ev: DecisionEvent) => void) {
    let cur: { id: string; platform: string; at: number; key: string; done: boolean } | null = null;
    const remade = (now: number) => {
        if (cur && !cur.done) send({ kind: 'decision', id: cur.id, platform: cur.platform, decision: 'remade', edited: false, drafts: 0, secs: Math.round((now - cur.at) / 1000) });
    };
    return {
        start(id: string, platform: string, list: FilterDraft[], now = Date.now()) {
            remade(now);
            cur = { id, platform, at: now, key: draftsKey(list), done: false };
        },
        /** 새로 만들었는데 결과가 비어 폼에서 앞 결과를 지웠다 */
        drop(now = Date.now()) { remade(now); cur = null; },
        decide(decision: Exclude<Decision, 'remade'>, list: { type: FilterType; rows: AtomicFilterElement[] }[] = [], now = Date.now()) {
            if (!cur || cur.done) return;
            const added = decision === 'added';
            send({ kind: 'decision', id: cur.id, platform: cur.platform, decision, edited: added && draftsKey(list) !== cur.key, drafts: added ? list.length : 0, secs: Math.round((now - cur.at) / 1000) });
            if (decision !== 'cancelled') cur.done = true;
        },
        /** JSON 붙여넣기처럼 만들기가 아닌 채우기. 따라가던 것은 놓는다 */
        reset() { cur = null; },
    };
}
export type DecisionTracker = ReturnType<typeof createDecisionTracker>;
