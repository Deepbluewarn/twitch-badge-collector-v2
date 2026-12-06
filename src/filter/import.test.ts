import { describe, it, expect } from 'vitest';
import { exportFilters, importTabs, parseFilterImport, replacePlatformFilters } from './import';
import { CompositeFilterElement } from '@/interfaces/filter';

const composite = (id: string, value: unknown, over: Record<string, unknown> = {}) => ({
    id,
    filterType: 'include',
    filterNote: '',
    platform: 'chzzk',
    filters: [{ id: `${id}-a`, category: 'keyword', type: 'include', value }],
    ...over,
});

describe('parseFilterImport', () => {
    it('JSON이 아니거나 배열이 아니면 실패', () => {
        expect(parseFilterImport('not json')).toEqual({ ok: false });
        expect(parseFilterImport('{"a":1}')).toEqual({ ok: false });
    });
    it('형식이 틀린 항목은 버리고 센다', () => {
        const text = JSON.stringify([
            composite('ok', 'hello'),
            composite('empty', ''),
            composite('number', 123),
            composite('nofilters', 'x', { filters: undefined }),
            composite('badcat', 'x', { filters: [{ category: 'regex', type: 'include', value: 'x' }] }),
            null,
        ]);
        const r = parseFilterImport(text);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.list.map(f => f.id)).toEqual(['ok']);
        expect(r.skipped).toBe(5);
    });
    it('채팅 종류는 아는 값만 받는다', () => {
        const kind = (value: string) => composite(value, 'x', { filters: [{ category: 'kind', type: 'exclude', value }] });
        const r = parseFilterImport(JSON.stringify([kind('donation'), kind('emote_only'), kind('superchat')]));
        expect(r.ok && r.list.map(f => f.id)).toEqual(['donation', 'emote_only']);
        expect(r.ok && r.skipped).toBe(1);
    });
    it('조건 id가 없으면 새로 만든다', () => {
        const r = parseFilterImport(JSON.stringify([composite('c', 'x', { filters: [{ category: 'name', type: 'include', value: 'x' }] })]));
        expect(r.ok && r.list[0].filters[0].id).toBeTruthy();
    });
});

describe('replacePlatformFilters', () => {
    const cur = [
        composite('t1', 'tw', { platform: 'twitch' }),
        composite('c1', 'old'),
    ] as CompositeFilterElement[];

    it('지금 플랫폼 필터만 바꾸고 다른 플랫폼은 그대로', () => {
        const next = replacePlatformFilters(cur, [composite('c2', 'new')] as CompositeFilterElement[], 'chzzk');
        expect(next.map(f => f.id)).toEqual(['t1', 'c2']);
    });
    it('가져온 것끼리 겹치면 하나만', () => {
        const dup = [composite('c2', 'same'), composite('c3', 'same')] as CompositeFilterElement[];
        dup[1].filters[0].id = dup[0].filters[0].id;
        expect(replacePlatformFilters(cur, dup, 'chzzk').map(f => f.id)).toEqual(['t1', 'c2']);
    });
});

describe('수집 창 탭 내보내기와 가져오기', () => {
    const tabs = [{ id: 'default', name: '' }, { id: 'don', name: '후원', color: '#f00' }];
    const f = (id: string, tabId?: string) => ({ ...composite(id, 'ㅋ'), ...(tabId ? { tabId } : {}) }) as CompositeFilterElement;

    it('필터마다 탭 id와 이름, 색을 적는다. 탭이 없거나 지워진 탭이면 첫 탭', () => {
        const out = exportFilters([f('a'), f('b', 'don'), f('c', 'gone')], tabs);
        expect(out.map(x => [x.tabId, x.tabName, x.tabColor])).toEqual([['default', undefined, undefined], ['don', '후원', '#f00'], ['default', undefined, undefined]]);
    });

    it('없는 탭은 적힌 이름과 색으로 만들고, 탭 이름과 색은 필터에서 뗀다', () => {
        const exported = exportFilters([f('a'), f('b', 'don')], tabs);
        const r = importTabs([{ id: 'default', name: '' }], exported);
        expect(r.tabs).toEqual(tabs);
        expect(r.list[1]).not.toHaveProperty('tabName');
        expect(r.list.map(x => x.tabId)).toEqual(['default', 'don']);
    });

    it('예전 백업(탭 없음)은 첫 탭으로', () => {
        const r = importTabs(tabs, [f('a')]);
        expect(r.tabs).toEqual(tabs);
        expect(r.list[0].tabId).toBeUndefined();
    });

    it('탭이 다르면 같은 필터도 중복이 아니다', () => {
        const merged = replacePlatformFilters([], [f('a'), f('b', 'don')], 'chzzk');
        expect(merged).toHaveLength(2);
    });
});
