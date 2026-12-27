import { JevError, clientId, getJevState, postJev, postRelay, updateJevState } from '@/filter/jev/client';
import { STYLE_STORAGE_KEY, sanitizeStyle } from '../chzzk-style';
import { TEMPLATE_STORAGE_KEY, sanitizeStoredTemplates } from '../template-store';
import { MAX_CLAUSES, clausesOf, detailQuestions, firstQuestions, type StyleDetail, type StyleProp, type StyleTarget } from './questions';
import { applyPlan, detailsOf, readTargets, sameState, undoChange, type Change, type StyleAnswers, type StyleState, type StyleTargets } from './plan';
import { STYLE_HISTORY_KEY, localAction, type StyleAskResult, type StyleExample, type StyleUndoResult } from './message';

/**
 * 'AI로 스타일 변경' 한 번. 백그라운드에서 돈다: 수집 창에서 직접 부르면 출처가 치지직이라 중계 서버가 받지 않고,
 * 팝업은 바깥을 누르면 닫혀 요청이 끊긴다. 저장하면 열려 있는 수집 창과 설정 화면이 따라 바뀐다.
 * 내 키는 필터의 'AI로 만들기'와 함께 쓰고, 횟수와 쿨타임은 따로 센다(하나씩 여러 번 보내기 쉽게 스타일이 더 넉넉하다).
 */
async function readState(): Promise<StyleState> {
    const v = await browser.storage.local.get([STYLE_STORAGE_KEY, TEMPLATE_STORAGE_KEY, 'chzzkCustomTemplate', 'chatTime']);
    return {
        style: sanitizeStyle(v[STYLE_STORAGE_KEY]),
        templates: sanitizeStoredTemplates(v[TEMPLATE_STORAGE_KEY]),
        custom: v.chzzkCustomTemplate === 'on' ? 'on' : 'off',
        chatTime: v.chatTime === 'on' ? 'on' : 'off',
    };
}

/** 한 번에 써서 화면이 중간 상태를 그리지 않게 한다 */
const writeState = (s: StyleState) => browser.storage.local.set({
    [STYLE_STORAGE_KEY]: s.style, [TEMPLATE_STORAGE_KEY]: s.templates, chzzkCustomTemplate: s.custom, chatTime: s.chatTime,
});

/** 되돌릴 수 있는 변경 수 */
const HISTORY_LIMIT = 10;
/** "더 크게"를 직전 요청에 이어 붙이는 시간 */
const RECENT_MS = 30 * 60_000;
interface Entry extends Change { targets: StyleTarget[]; at: number }
const readHistory = async (): Promise<Entry[]> => {
    const v = (await browser.storage.local.get(STYLE_HISTORY_KEY))[STYLE_HISTORY_KEY];
    return Array.isArray(v) ? v : [];
};
const writeHistory = (list: Entry[]) => browser.storage.local.set({ [STYLE_HISTORY_KEY]: list.slice(-HISTORY_LIMIT) });

/** 읽고 쓰는 일은 한 번에 하나씩. 두 화면에서 거의 동시에 눌러도 변경이 서로를 덮지 않게 */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
    const run = turn.then(fn, fn);
    turn = run.catch(() => {});
    return run;
}

/** details가 없으면 1차, 있으면 2차 */
export type AskStyle = (request: string, clauses: string[], details?: StyleDetail[]) => Promise<StyleAnswers>;
const ask: AskStyle = async (request, clauses, details) => {
    const { apiKey } = await getJevState();
    if (apiKey) return postJev(apiKey, request, details ? detailQuestions(request, clauses, details) : firstQuestions(request, clauses));
    return postRelay({ client: await clientId(), step: details ? 2 : 1, platform: 'chzzk', request, style: clauses, ...(details ? { details } : {}) },
        q => updateJevState(x => ({ ...x, styleQuota: q })));
};

/** keepTemplate: 저장하지 않은 HTML을 편집하는 중이라 템플릿을 바꾸는 변경은 하지 않는다 */
const change = (plan: StyleTargets, answers: StyleAnswers, keepTemplate = false) => inTurn(async (): Promise<StyleAskResult> => {
    // 답을 기다리는 동안 설정에서 바꿨을 수 있어 지금 값을 읽는다
    const before = await readState();
    const r = applyPlan(plan, answers, before);
    if (!r.ok) return r;
    if (keepTemplate && JSON.stringify(r.state.templates) !== JSON.stringify(before.templates)) return { ok: false, why: 'html' };
    await writeState(r.state);
    await writeHistory([...await readHistory(), { before, after: r.state, targets: r.targets, at: Date.now() }]);
    return { ok: true };
});

export async function runStyleAsk(text: string, askJev: AskStyle = ask, keepTemplate = false): Promise<StyleAskResult> {
    const request = text.trim();
    const local = localAction(request);
    if (local === 'undo') return (await undoStyleAsk()).ok ? { ok: true, undone: true } : { ok: false, why: 'same' };
    if (local === 'reset') return (await readState()).custom === 'on' ? change({ preset: 'default', clauses: [] }, {}, keepTemplate) : { ok: false, why: 'same' };
    const clauses = clausesOf(request);
    if (!clauses.length) return { ok: false, why: 'unclear' };
    if (clauses.length > MAX_CLAUSES) return { ok: false, why: 'long' };
    try {
        const last = (await readHistory()).at(-1);
        const recent = last && Date.now() - last.at < RECENT_MS ? last.targets : [];
        const plan = readTargets(clauses, await askJev(request, clauses), recent);
        const details = detailsOf(plan);
        return await change(plan, details.length ? await askJev(request, clauses, details) : {}, keepTemplate);
    } catch (e) {
        if (e instanceof JevError) {
            if (e.reason === 'limit') await updateJevState(x => ({ ...x, styleQuota: { ...x.styleQuota, ...e.quota } }));
            return { ok: false, why: e.reason };
        }
        console.warn("[tbcv2] style ask failed", e);
        return { ok: false, why: 'failed' };
    }
}

/** 예시 버튼이 하는 일. 같은 말을 Jev에 물었을 때와 같은 길로 적용한다 */
const EXAMPLES: Record<StyleExample, [target: StyleTarget, prop: StyleProp, answers: Record<string, string>]> = {
    nick: ['nick', 'size', { go: 'up' }],
    badge: ['badge', 'show', { go: 'hide' }],
    dark: ['window', 'bg', { hue: 'black' }],
    bubble: ['window', 'layout', { go: 'bubble' }],
};
export function runStyleExample(id: StyleExample, keepTemplate = false): Promise<StyleAskResult> {
    const [target, prop, a] = EXAMPLES[id];
    return change({ clauses: [{ clause: '', targets: [target], props: [prop], reset: false }] },
        Object.fromEntries(Object.entries(a).map(([k, v]) => [`c0${prop}_${k}`, { choice: v }])), keepTemplate);
}

/** 가장 최근 변경을 되돌린다. 이미 직접 다 바꿔 되돌릴 것이 없는 변경은 건너뛴다 */
export const undoStyleAsk = () => inTurn(async (): Promise<StyleUndoResult> => {
    const list = await readHistory();
    const now = await readState();
    while (list.length) {
        const next = undoChange(now, list.pop()!);
        if (sameState(next, now)) continue;
        await writeState(next);
        await writeHistory(list);
        return { ok: true };
    }
    await writeHistory([]);
    return { ok: false };
});
