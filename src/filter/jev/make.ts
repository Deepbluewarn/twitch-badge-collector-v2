import type { AiContext } from '../ai-json';
import type { CollectTab } from '../tabs';
import type { CompositeFilterElement } from '@/interfaces/filter';
import { contextOf, planRequest, type Ask, type Plan } from './plan';
import { JevError, directAsk, relayAsk, updateJevState, type JevFailure } from './client';
import { makeEvent, sendJevEvent } from './events';

/**
 * AI로 만들기 한 번(#53 영역 5). 문장을 Jev로 필터 초안으로 바꾸고, 그 사이의 규칙을 여기서 지킨다.
 * 화면(JevCard)은 결과를 그리기만 한다.
 *
 * - 내 키가 있으면 바로 Jev, 없으면 중계 서버(남은 횟수를 받을 때마다 저장).
 * - 이용 기록(ADR 0003): 중계 서버로 만들 때만, Jev 호출이 하나라도 지나간 뒤에만 보낸다. 한도 거절은
 *   중계 서버가 따로 세므로 보내지 않는다.
 * - 한도 거절은 한도를 저장한다(화면은 저장된 한도로 입력을 막는다).
 */
export type MakeResult =
    /** makeId: 중계 서버로 만든 결과일 때 이용 기록의 만들기 번호 */
    | { ok: true; plan: Plan; makeId?: string }
    | { ok: false; failure: JevFailure };

export interface MakeDeps {
    plan: typeof planRequest;
    direct: typeof directAsk;
    relay: typeof relayAsk;
    send: typeof sendJevEvent;
    update: typeof updateJevState;
    newId: () => string;
    now: () => number;
}

const realDeps: MakeDeps = {
    plan: planRequest, direct: directAsk, relay: relayAsk, send: sendJevEvent, update: updateJevState,
    newId: () => crypto.randomUUID(), now: () => performance.now(),
};

export async function makeFilters(
    request: string,
    apiKey: string,
    tabs: CollectTab[],
    getContext: () => Promise<AiContext>,
    deps: Partial<MakeDeps> = {},
    /** 있는 필터(모든 플랫폼). 지우기 요청에 이 플랫폼 것만 넘긴다 */
    existing: CompositeFilterElement[] = [],
): Promise<MakeResult> {
    const d = { ...realDeps, ...deps };
    const relayed = !apiKey;
    const makeId = d.newId();
    const started = d.now();
    let calls = 0;
    let platform = '';
    const report = (o: { plan?: Plan; error?: boolean }) => {
        if (relayed && calls > 0) void d.send(makeEvent({ id: makeId, platform, request, calls, ms: d.now() - started, ...o }));
    };
    try {
        const ai = await getContext();
        platform = ai.platform;
        // 구독자는 질문 사전(questions.ts, 사이트와 같은 파일)에 없어 보내면 요청이 거절된다. 질문 문장을 정하면 푼다(notes #73)
        const input = {
            request, platform: ai.platform, badges: ai.badges, kinds: ai.kinds.filter(k => k !== 'subscriber'), tabs, defaultTabName: ai.defaultTabName,
            existing: existing.filter(f => f.platform === ai.platform),
        };
        const ctx = contextOf(input);
        const base = relayed ? d.relay(ctx, ai.platform, q => d.update(x => ({ ...x, quota: q }))) : d.direct(ctx, apiKey);
        const ask: Ask = (specs, req) => { calls++; return base(specs, req); };
        const plan = await d.plan(input, ask);
        report({ plan });
        return { ok: true, plan, ...(relayed ? { makeId } : {}) };
    } catch (e) {
        if (!(e instanceof JevError && e.reason === 'limit')) report({ error: true });
        if (e instanceof JevError) {
            if (e.reason === 'limit') await d.update(x => ({ ...x, quota: { ...x.quota, ...e.quota } }));
            return { ok: false, failure: e.reason };
        }
        console.warn('[tbcv2] jev failed', e);
        return { ok: false, failure: 'failed' };
    }
}
