import { nanoid } from "nanoid";
import type { CompositeFilterElement } from "@/interfaces/filter";
import type { FilterState } from "./store";
import { CollectTab, tabIdOf } from "./tabs";
import { duplicateOf } from "./duplicate";
import { FilterValidationError, validateFilterList } from "./validate";
import { importTabs } from "./import";

/**
 * Filter Group 명령. 필터와 탭을 바꾸는 일은 모두 여기를 지난다. 순수 함수라 React, 저장소와 상관없이 시험한다
 * (저장과 알림은 useFilterGroup이 한다).
 *
 * 지키는 규칙
 * - 같은 필터는 duplicate.ts의 한 가지 기준(플랫폼, 채널, 조건이 순서와 상관없이 같고 같은 탭)으로 본다.
 * - 조건이 없는 필터는 남지 않는다. 마지막 조건을 빼면 필터를 지운다.
 * - 탭을 지우면 그 탭 필터도 함께 지운다. 첫 탭으로 옮기면 그 탭의 제외 필터와 섞여 수집 결과가 말없이 바뀐다.
 */
export type FilterCommand =
    /** 새 필터. tabId가 없는 필터는 tab에 넣는다. 형식이 틀린 필터가 하나라도 있으면 아무것도 넣지 않고, 같은 필터는 건너뛴다 */
    | { type: 'add'; filters: CompositeFilterElement[]; tab?: string }
    /** 같은 id 필터를 바꾼다(없으면 끝에 넣는다). checkDuplicate면 다른 필터와 같아질 때 거절한다 */
    | { type: 'save'; filter: CompositeFilterElement; checkDuplicate?: boolean }
    /** 칸 몇 개만 바꾼다. undefined는 칸을 지운다 */
    | { type: 'patch'; id: string; patch: Partial<Omit<CompositeFilterElement, 'id' | 'filters'>> }
    | { type: 'removeCondition'; id: string; conditionId: string }
    | { type: 'delete'; ids: Set<string> }
    | { type: 'move'; ids: Set<string>; to: string }
    /** 같은 id 탭은 바꾸고, 없으면 끝에 넣는다 */
    | { type: 'saveTab'; tab: CollectTab }
    | { type: 'deleteTab'; id: string }
    /**
     * 백업 파일에서 읽은 이 플랫폼 필터를 넣는다. add는 지금 필터에 더하고(같은 필터는 건너뜀), replace는 이 플랫폼 필터를 모두 바꾼다.
     * 백업에 적힌 탭 중 없는 것은 만든다
     */
    | { type: 'import'; filters: CompositeFilterElement[]; platform: CompositeFilterElement['platform']; mode: 'add' | 'replace' }
    /** 채널 사진이 없는 치지직 필터에 사진을 채운다 */
    | { type: 'channelImages'; images: Map<string, string> };

export type FilterRejection = FilterValidationError | 'duplicate' | 'not_found' | 'last_tab';

export type FilterCommandResult =
    | {
        ok: true;
        state: FilterState;
        /** 바뀐 필터 수(추가, 삭제, 옮기기) */
        count: number;
        /** 같은 필터라 건너뛴 수(추가, 가져오기) */
        skipped: number;
        /** 마지막 조건을 빼서 필터를 지웠다 */
        removedFilter?: boolean;
        /** 그 사이 다른 변경은 두고 이 명령만 되돌린다. 되돌릴 수 있는 명령(삭제, 옮기기, 탭 지우기, 마지막 조건 빼기, 가져오기)만 */
        undo?: (state: FilterState) => FilterState;
    }
    | { ok: false; reason: FilterRejection };

const done = (state: FilterState, extra: Partial<Extract<FilterCommandResult, { ok: true }>> = {}): FilterCommandResult =>
    ({ ok: true, state, count: 0, skipped: 0, ...extra });

/** 지운 필터를 원래 자리에 다시 끼운다(앞 번호부터 넣어야 뒤 번호가 맞는다). 그사이 같은 필터가 다시 생겼으면 건너뛴다 */
function restoreAt(rows: CompositeFilterElement[], removed: (readonly [number, CompositeFilterElement])[]) {
    const next = [...rows];
    for (const [i, r] of removed) if (!next.some(x => x.id === r.id)) next.splice(Math.min(i, next.length), 0, r);
    return next;
}

function removeFilters(state: FilterState, pick: (f: CompositeFilterElement) => boolean) {
    const removed = state.filters.map((r, i) => [i, r] as const).filter(([, r]) => pick(r));
    return {
        removed,
        filters: state.filters.filter(r => !pick(r)),
        undo: (s: FilterState): FilterState => ({ ...s, filters: restoreAt(s.filters, removed) }),
    };
}

export function runFilterCommand(state: FilterState, cmd: FilterCommand): FilterCommandResult {
    const { filters, tabs } = state;
    switch (cmd.type) {
        case 'add': {
            const list = cmd.filters.map(f => (f.tabId || !cmd.tab ? f : { ...f, tabId: cmd.tab }));
            for (const f of list) {
                const v = validateFilterList(f);
                if (!v.valid) return { ok: false, reason: v.error };
            }
            const next = [...filters];
            let skipped = 0;
            for (const f of list) {
                if (duplicateOf(next, f, tabs)) skipped++;
                else next.push(f);
            }
            if (skipped === list.length) return { ok: false, reason: 'duplicate' };
            return done({ ...state, filters: next }, { count: list.length - skipped, skipped });
        }
        case 'save': {
            const v = validateFilterList(cmd.filter);
            if (!v.valid) return { ok: false, reason: v.error };
            if (cmd.checkDuplicate && duplicateOf(filters, cmd.filter, tabs)) return { ok: false, reason: 'duplicate' };
            const exists = filters.some(f => f.id === cmd.filter.id);
            return done({ ...state, filters: exists ? filters.map(f => (f.id === cmd.filter.id ? cmd.filter : f)) : [...filters, cmd.filter] }, { count: 1 });
        }
        case 'patch': {
            if (!filters.some(f => f.id === cmd.id)) return { ok: false, reason: 'not_found' };
            return done({
                ...state,
                filters: filters.map(f => {
                    if (f.id !== cmd.id) return f;
                    const next: Record<string, unknown> = { ...f, ...cmd.patch };
                    for (const [k, v] of Object.entries(cmd.patch)) if (v === undefined) delete next[k];
                    return next as unknown as CompositeFilterElement;
                }),
            }, { count: 1 });
        }
        case 'removeCondition': {
            const target = filters.find(f => f.id === cmd.id);
            if (!target || !target.filters.some(a => a.id === cmd.conditionId)) return { ok: false, reason: 'not_found' };
            if (target.filters.length === 1) {
                const r = removeFilters(state, f => f.id === cmd.id);
                return done({ ...state, filters: r.filters }, { count: 1, removedFilter: true, undo: r.undo });
            }
            return done({
                ...state,
                filters: filters.map(f => (f.id === cmd.id ? { ...f, filters: f.filters.filter(a => a.id !== cmd.conditionId) } : f)),
            });
        }
        case 'delete': {
            const r = removeFilters(state, f => cmd.ids.has(f.id));
            if (!r.removed.length) return { ok: false, reason: 'not_found' };
            return done({ ...state, filters: r.filters }, { count: r.removed.length, undo: r.undo });
        }
        case 'move': {
            if (!tabs.some(t => t.id === cmd.to)) return { ok: false, reason: 'not_found' };
            // 되돌리기는 옮긴 필터만 원래 탭으로(원래 tabId가 없던 필터는 없는 채로)
            const before = new Map(filters.filter(f => cmd.ids.has(f.id)).map(f => [f.id, f.tabId] as const));
            if (!before.size) return { ok: false, reason: 'not_found' };
            return done({ ...state, filters: filters.map(f => (cmd.ids.has(f.id) ? { ...f, tabId: cmd.to } : f)) }, {
                count: before.size,
                undo: s => ({
                    ...s,
                    filters: s.filters.map(r => {
                        if (!before.has(r.id)) return r;
                        const { tabId: _, ...rest } = r;
                        const prev = before.get(r.id);
                        return prev ? { ...rest, tabId: prev } : rest;
                    }),
                }),
            });
        }
        case 'saveTab': {
            const tab = { id: cmd.tab.id, name: cmd.tab.name, ...(cmd.tab.color ? { color: cmd.tab.color } : {}) };
            const exists = tabs.some(t => t.id === tab.id);
            return done({ ...state, tabs: exists ? tabs.map(t => (t.id === tab.id ? tab : t)) : [...tabs, tab] });
        }
        case 'deleteTab': {
            if (!tabs.some(t => t.id === cmd.id)) return { ok: false, reason: 'not_found' };
            if (tabs.length < 2) return { ok: false, reason: 'last_tab' };
            const prevTabs = tabs;
            const r = removeFilters(state, f => tabIdOf(f, tabs) === cmd.id);
            return done({ filters: r.filters, tabs: tabs.filter(t => t.id !== cmd.id) }, {
                count: r.removed.length,
                undo: s => ({ ...r.undo(s), tabs: prevTabs }),
            });
        }
        case 'import': {
            const { tabs: allTabs, list } = importTabs(tabs, cmd.filters.filter(f => f.platform === cmd.platform));
            // 비우고 하나씩 넣으면 중간에 멈췄을 때 지운 필터가 그대로 사라진다. 한 번에 바꾼다
            const old = cmd.mode === 'replace' ? removeFilters(state, f => f.platform === cmd.platform) : null;
            const next = old ? old.filters : [...filters];
            const added = new Set<string>();
            let skipped = 0;
            for (const f of list) {
                // 백업한 뒤 고친 필터는 id가 같고 내용이 다르다. 같은 id가 둘이면 하나를 고칠 때 둘 다 바뀐다.
                // duplicateOf는 같은 id를 자기 자신으로 보고 넘기므로 id부터 바꾼 뒤 견준다
                const row = next.some(x => x.id === f.id) ? { ...f, id: nanoid() } : f;
                if (duplicateOf(next, row, allTabs)) { skipped++; continue; }
                next.push(row);
                added.add(row.id);
            }
            if (cmd.mode === 'add' && !added.size) return { ok: false, reason: 'duplicate' };
            // 넣은 필터가 없는 새 탭은 만들지 않는다
            const isNew = (id: string) => !tabs.some(t => t.id === id);
            const nextTabs = allTabs.filter(t => !isNew(t.id) || next.some(f => f.tabId === t.id));
            return done({ filters: next, tabs: nextTabs.length === tabs.length ? tabs : nextTabs }, {
                count: added.size,
                skipped,
                undo: s => {
                    const rest = { ...s, filters: s.filters.filter(f => !added.has(f.id)) };
                    const back = old ? old.undo(rest) : rest;
                    // 가져오며 만든 탭은 지운다. 그사이 다른 필터를 넣었으면 둔다
                    const made = new Set(nextTabs.filter(t => isNew(t.id)).map(t => t.id));
                    return { ...back, tabs: s.tabs.filter(t => !made.has(t.id) || back.filters.some(f => f.tabId === t.id)) };
                },
            });
        }
        case 'channelImages': {
            let count = 0;
            const next = filters.map(r => {
                if (r.platform !== 'chzzk' || !r.filterChannelId || r.filterChannelImage || !cmd.images.has(r.filterChannelId)) return r;
                count++;
                return { ...r, filterChannelImage: cmd.images.get(r.filterChannelId) };
            });
            return done(count ? { ...state, filters: next } : state, { count });
        }
    }
}
