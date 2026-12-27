/**
 * 'AI로 만들기'의 Jev 호출(#53 영역 5). 질문 순서는 plan.ts, 질문 사전은 questions.ts.
 *
 * 기본은 badgecollector.dev 중계 서버(사이트 리포 functions/api/filter-jev.ts). 서버는 질문 종류만 받아
 * 지시문과 보기를 직접 만들고(같은 questions.ts), 한 번의 만들기(1차 질문)를 한 번으로 센다.
 * 한도: 설치 ID마다 쿨타임 10초와 하루 20번, IP마다 하루 50번, 전체는 하루 토큰 예산.
 * 'AI로 스타일 변경'은 따로 세고 더 넉넉하다(쿨타임 3초, 하루 40번). 전체 토큰 예산만 함께 쓴다.
 * 고급 설정에 Jev API 키를 넣으면 그 키로 Jev를 바로 부른다. 키는 중계 서버로 보내지 않는다.
 * Jev API가 확장 출처의 CORS를 막아 JEV_ORIGINS 선택 권한이 필요하다(키를 저장할 때 묻는다).
 */
import { buildQuestions, type JevContext, type QuestionSpec } from './questions';
import type { Ask, JevAnswers } from './plan';

export const FILTER_JEV_KEY = 'filterJev';
/** 설치 ID. 중계 서버가 하루 한도를 세는 데만 쓴다(서버엔 날짜를 섞은 해시만 남는다). 처음 요청할 때 만든다 */
const CLIENT_KEY = 'filterJevClient';
export const RELAY_URL = import.meta.env.WXT_FILTER_JEV_URL || 'https://badgecollector.dev/api/filter-jev';
const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
export const JEV_MODEL = 'jev-latest';
export const JEV_ORIGINS = ['https://api.typesafe.ai/*'];
export const JEV_KEY_URL = 'https://console.typesafe.ai/keys';

/** 중계 서버가 마지막으로 알려 준 한도. 시각은 ms */
export interface JevQuota {
    remaining?: number;
    /** remaining이 맞는 마지막 시각(서버의 하루가 끝나는 때). 지나면 남은 횟수를 보이지 않는다 */
    resetAt?: number;
    cooldownUntil?: number;
    /** 한도에 걸렸을 때만. 이 시각까지 막힘. ip: 같은 네트워크(PC방 등)를 함께 쓰는 사람들의 합 */
    limit?: { kind: 'user' | 'ip' | 'global'; resetAt: number };
}

/** 지금 보일 남은 횟수. 날이 바뀌었으면 없다(어제 남은 횟수, 한도에 걸려 저장된 0) */
export function remainingNow(quota: JevQuota, now: number): number | undefined {
    return quota.remaining != null && quota.resetAt != null && quota.resetAt > now ? quota.remaining : undefined;
}

/** noticeSeen: 첫 이용 안내(추가만 함, 틀릴 수 있음, TypeSafe로 전송)를 확인했다 */
/** quota: 필터 'AI로 만들기', styleQuota: 'AI로 스타일 변경' */
export interface JevState { apiKey: string; quota: JevQuota; styleQuota: JevQuota; noticeSeen: boolean }

export async function getJevState(): Promise<JevState> {
    const v = (await browser.storage.local.get(FILTER_JEV_KEY))[FILTER_JEV_KEY] as Partial<JevState> | undefined;
    return {
        apiKey: typeof v?.apiKey === 'string' ? v.apiKey : '',
        quota: v?.quota && typeof v.quota === 'object' ? v.quota : {},
        styleQuota: v?.styleQuota && typeof v.styleQuota === 'object' ? v.styleQuota : {},
        noticeSeen: v?.noticeSeen === true,
    };
}

export async function updateJevState(fn: (s: JevState) => JevState) {
    await browser.storage.local.set({ [FILTER_JEV_KEY]: fn(await getJevState()) });
}

/** limit: 한도나 쿨타임(quota에 담김). bad_key: 내 키가 거절됨. failed: 네트워크, 서버 오류 */
export type JevFailure = 'limit' | 'bad_key' | 'failed';

export class JevError extends Error {
    constructor(public reason: JevFailure, public quota: JevQuota = {}) { super(reason); }
}

export async function clientId(): Promise<string> {
    const v = (await browser.storage.local.get(CLIENT_KEY))[CLIENT_KEY];
    if (typeof v === 'string') return v;
    const id = crypto.randomUUID();
    await browser.storage.local.set({ [CLIENT_KEY]: id });
    return id;
}

/** 내 키로 Jev API를 한 번 부른다 */
export async function postJev(apiKey: string, request: string, questions: object): Promise<JevAnswers> {
    let res: Response;
    try {
        res = await fetch(JEV_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ model: JEV_MODEL, state: { request }, questions }),
        });
    } catch { throw new JevError('failed'); }
    if (res.status === 401) throw new JevError('bad_key');
    if (!res.ok) throw new JevError('failed');
    return ((await res.json().catch(() => null))?.answers ?? {}) as JevAnswers;
}

/** 내 키로 Jev를 바로 부른다. 한도는 Jev 쪽 사정이라 quota는 비워 둔다. ctx의 문장은 질문마다 바뀐다(쪼갠 조각) */
export function directAsk(ctx: JevContext, apiKey: string): Ask {
    return async (specs, request) => postJev(apiKey, request, buildQuestions(specs, { ...ctx, request }));
}

/**
 * 중계 서버를 한 번 부른다. 필터 만들기와 스타일 변경(src/render/jev/run.ts)이 같이 쓴다.
 * 응답: 200 `{ answers, remaining?, cooldownUntil?, resetAt? }`(셋은 1차에만),
 * 429 `{ error: 'cooldown' | 'user_limit' | 'ip_limit' | 'global_limit', cooldownUntil?, resetAt? }`.
 */
export async function postRelay(body: { client: string; step: number; [k: string]: unknown }, onQuota: (q: JevQuota) => void): Promise<JevAnswers> {
    let res: Response;
    try {
        res = await fetch(RELAY_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new JevError('failed'); }
    const out = await res.json().catch(() => ({}));
    if (res.ok && out?.answers) {
        if (body.step === 1) onQuota({ remaining: out.remaining, resetAt: out.resetAt, cooldownUntil: out.cooldownUntil });
        return out.answers as JevAnswers;
    }
    if (res.status === 429) {
        const kind = ({ user_limit: 'user', ip_limit: 'ip', global_limit: 'global' } as const)[out?.error as string] ?? null;
        throw new JevError('limit', kind && out.resetAt
            ? { remaining: 0, resetAt: out.resetAt, limit: { kind, resetAt: out.resetAt } }
            : { cooldownUntil: out?.cooldownUntil });
    }
    throw new JevError('failed');
}

/**
 * 서버는 배지 목록을 직접 받으므로 문맥에서 배지는 보내지 않는다.
 * 한 번의 만들기마다 새로 만든다. 처음 부른 것이 step 1(서버가 횟수로 센다), 그 뒤는 이어지는 질문.
 * onQuota: 첫 응답의 남은 횟수와 쿨타임
 */
export function relayAsk(ctx: JevContext, platform: string, onQuota: (q: JevQuota) => void): Ask {
    let calls = 0;
    return async (specs: Record<string, QuestionSpec>, request: string) => {
        const step = ++calls;
        return postRelay({ client: await clientId(), step, platform, request, tabs: ctx.tabs, kinds: ctx.kinds, questions: specs }, onQuota);
    };
}
