import { nanoid } from 'nanoid';
import { AtomicFilterElement, ChatKindArr, CompositeFilterElement, FilterCategoryArr, TypeArr } from '@/interfaces/filter';
import { atomicFiltersEqual } from '@/utils/utils-common';
import { migrateVerifiedMarkFilters } from './verified-migration';
import { CollectTab, tabIdOf } from './tabs';

export type ParsedFilterImport =
    | { ok: true; list: CompositeFilterElement[]; skipped: number }
    | { ok: false };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmptyString = (v: unknown): v is string => typeof v === 'string' && v !== '';

function toAtomic(v: unknown): AtomicFilterElement | null {
    if (!isObject(v)) return null;
    if (!FilterCategoryArr.includes(v.category as never) || !TypeArr.includes(v.type as never)) return null;
    if (!nonEmptyString(v.value)) return null;
    // 채팅 종류는 정해진 값만. 모르는 값은 어떤 채팅에도 맞지 않아, 불일치로 걸면 전원이 맞는다
    if (v.category === 'kind' && !ChatKindArr.includes(v.value as never)) return null;
    return { ...v, id: nonEmptyString(v.id) ? v.id : nanoid() } as AtomicFilterElement;
}

function toComposite(v: unknown): CompositeFilterElement | null {
    if (!isObject(v)) return null;
    if (!nonEmptyString(v.id) || !TypeArr.includes(v.filterType as never)) return null;
    if (v.platform !== 'chzzk' && v.platform !== 'twitch') return null;
    if (!Array.isArray(v.filters) || v.filters.length === 0) return null;
    const filters = v.filters.map(toAtomic);
    if (filters.some(f => f === null)) return null;
    return { ...v, filterNote: typeof v.filterNote === 'string' ? v.filterNote : '', filters } as CompositeFilterElement;
}

/**
 * 필터 백업 파일(.tbc)을 읽는다. JSON 배열이 아니면 실패. 형식이 틀린 항목은 버리고 개수만 센다 —
 * 그대로 넣으면 채팅마다 판정에서 던지거나(값이 문자열이 아닐 때) 엉뚱한 채팅이 걸린다.
 */
export function parseFilterImport(text: string): ParsedFilterImport {
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return { ok: false }; }
    if (!Array.isArray(raw)) return { ok: false };
    const valid = raw.map(toComposite).filter((c): c is CompositeFilterElement => c !== null);
    // 예전 백업의 "인증 마크"(종류 구분 전)는 파트너 마크로 바꿔 넣는다
    return { ok: true, list: migrateVerifiedMarkFilters(valid).list, skipped: raw.length - valid.length };
}

/** 지금 플랫폼의 필터를 가져온 것으로 바꾼다. 다른 플랫폼 필터는 그대로, 가져온 것끼리 겹치면 하나만. */
export function replacePlatformFilters(current: CompositeFilterElement[], imported: CompositeFilterElement[], platform: CompositeFilterElement['platform']): CompositeFilterElement[] {
    const next = current.filter(f => f.platform !== platform);
    for (const f of imported) {
        if (f.platform !== platform) continue;
        const dup = next.some(af =>
            af.platform === f.platform &&
            (af.filterChannelId ?? '') === (f.filterChannelId ?? '') &&
            (af.tabId ?? '') === (f.tabId ?? '') &&
            atomicFiltersEqual(af.filters, f.filters));
        if (!dup) next.push(f);
    }
    return next;
}

/** 백업 파일의 필터 한 줄. 탭 이름과 색을 같이 적어, 탭이 없는 곳에 가져와도 탭을 만든다 */
type ExportedFilter = CompositeFilterElement & { tabName?: string; tabColor?: string };

/**
 * 백업 파일 내용. 예전 버전도 읽게 필터 배열 그대로 두고, 필터마다 수집 창 탭(tabId, tabName, tabColor)을 적는다.
 * 예전 버전은 모르는 칸을 그대로 두므로 탭은 무시되고 필터는 모두 들어간다.
 */
export function exportFilters(filters: CompositeFilterElement[], tabs: CollectTab[]): ExportedFilter[] {
    return filters.map(f => {
        const tab = tabs.find(t => t.id === tabIdOf(f, tabs))!;
        return { ...f, tabId: tab.id, ...(tab.name ? { tabName: tab.name } : {}), ...(tab.color ? { tabColor: tab.color } : {}) };
    });
}

/**
 * 가져온 필터의 탭을 맞춘다. 지금 없는 탭은 백업에 적힌 이름과 색으로 끝에 만든다. 탭이 적히지 않은
 * 필터(예전 백업)는 첫 탭에 들어간다. 필터에서 탭 이름과 색은 뗀다.
 */
export function importTabs(current: CollectTab[], imported: CompositeFilterElement[]): { tabs: CollectTab[]; list: CompositeFilterElement[] } {
    const tabs = [...current];
    const list = (imported as ExportedFilter[]).map(({ tabName, tabColor, ...f }) => {
        if (typeof f.tabId !== 'string' || !f.tabId) {
            const { tabId: _, ...rest } = f;
            return rest;
        }
        if (!tabs.some(t => t.id === f.tabId)) {
            tabs.push({
                id: f.tabId,
                name: typeof tabName === 'string' ? tabName.slice(0, 40) : '',
                ...(typeof tabColor === 'string' && tabColor ? { color: tabColor } : {}),
            });
        }
        return f;
    });
    return { tabs, list };
}
