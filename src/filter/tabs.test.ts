import { describe, it, expect } from 'vitest';
import { activeTabOf, evaluateTabs, moveToTab, normalizeTabs, tabIdOf, visibleTabs, DEFAULT_TABS, CollectTab } from './tabs';
import { evaluateFilterGroup } from './evaluate';
import { CompositeFilterElement, AtomicFilterElement } from '@/interfaces/filter';
import { ChatInfo } from '@/interfaces/chat';

const chat = (over: Partial<ChatInfo> = {}): ChatInfo => ({ badges: [], textContents: [], loginName: '', nickName: '', ...over });
const kw = (value: string, type: AtomicFilterElement['type'] = 'include'): AtomicFilterElement => ({ id: value, category: 'keyword', type, value });
const kind = (value: string): AtomicFilterElement => ({ id: value, category: 'kind', type: 'include', value });
const f = (over: Partial<CompositeFilterElement>): CompositeFilterElement => ({
    id: Math.random().toString(36), filterType: 'include', filterNote: '', filters: [], platform: 'chzzk', ...over,
});
const tabs: CollectTab[] = [{ id: 'default', name: '' }, { id: 'don', name: '후원' }];

describe('normalizeTabs', () => {
    it('없거나 비었으면 기본 탭 하나', () => {
        expect(normalizeTabs(undefined)).toEqual(DEFAULT_TABS);
        expect(normalizeTabs([])).toEqual(DEFAULT_TABS);
        expect(normalizeTabs('x')).toEqual(DEFAULT_TABS);
    });
    it('모양이 틀린 항목과 겹친 id는 버린다', () => {
        expect(normalizeTabs([{ id: 'a', name: 'A', color: '#fff' }, { id: 'a', name: 'B' }, { name: 'C' }, null, { id: 'b' }]))
            .toEqual([{ id: 'a', name: 'A', color: '#fff' }, { id: 'b', name: '' }]);
    });
});

describe('tabIdOf', () => {
    it('없거나 지워진 탭이면 첫 탭', () => {
        expect(tabIdOf(f({}), tabs)).toBe('default');
        expect(tabIdOf(f({ tabId: 'gone' }), tabs)).toBe('default');
        expect(tabIdOf(f({ tabId: 'don' }), tabs)).toBe('don');
    });
});

describe('evaluateTabs', () => {
    it('탭이 하나면 evaluateFilterGroup과 같다', () => {
        const filters = [f({ filters: [kw('a')], markerColor: '#111' }), f({ filterType: 'exclude', filters: [kw('광고')] })];
        for (const c of [chat({ textContents: ['a'] }), chat({ textContents: ['a 광고'] }), chat({ textContents: ['b'] })]) {
            const r = evaluateTabs(c, filters, DEFAULT_TABS);
            const old = evaluateFilterGroup(c, filters);
            expect(r.pass).toBe(old.pass);
            expect(r.markerColor).toBe(old.markerColor);
        }
    });

    it('한 탭의 제외는 다른 탭을 막지 않는다', () => {
        const filters = [
            f({ filters: [kw('질문')] }),
            f({ filterType: 'exclude', filters: [kw('광고')] }),
            f({ tabId: 'don', filters: [kind('donation')] }),
        ];
        const r = evaluateTabs(chat({ textContents: ['광고 질문'], kinds: ['donation'] }), filters, tabs);
        expect(r).toMatchObject({ pass: true, tabIds: ['don'] });
    });

    it('여러 탭에 걸리면 모두 표시한다', () => {
        const filters = [f({ filters: [kw('질문')] }), f({ tabId: 'don', filters: [kind('donation')] })];
        expect(evaluateTabs(chat({ textContents: ['질문'], kinds: ['donation'] }), filters, tabs).tabIds).toEqual(['default', 'don']);
        expect(evaluateTabs(chat({ textContents: ['x'] }), filters, tabs)).toMatchObject({ pass: false, tabIds: [] });
    });

    it('마커 색: 색을 정한 첫 탭, 없으면 통과한 첫 탭의 필터 색', () => {
        const filters = [f({ filters: [kw('질문')], markerColor: '#f00' }), f({ tabId: 'don', filters: [kind('donation')], markerColor: '#0f0' })];
        const both = chat({ textContents: ['질문'], kinds: ['donation'] });
        expect(evaluateTabs(both, filters, tabs).markerColor).toBe('#f00');
        expect(evaluateTabs(both, filters, [tabs[0], { ...tabs[1], color: '#00f' }]).markerColor).toBe('#00f');
        expect(evaluateTabs(chat({ kinds: ['donation'] }), filters, tabs).markerColor).toBe('#0f0');
    });
});

describe('visibleTabs', () => {
    const three: CollectTab[] = [...tabs, { id: 'ch', name: '채널 가' }];
    const filters = [
        f({ filters: [kw('a')] }),
        f({ tabId: 'don', platform: 'twitch', filters: [kind('bits')] }),
        f({ tabId: 'ch', filterChannelId: 'A', filters: [kw('b')] }),
    ];
    it('이 플랫폼, 이 채널에 쓰이는 필터가 있는 탭만', () => {
        expect(visibleTabs(three, filters, 'chzzk', 'A').map(t => t.id)).toEqual(['default', 'ch']);
        expect(visibleTabs(three, filters, 'chzzk', 'B').map(t => t.id)).toEqual(['default']);
        expect(visibleTabs(three, filters, 'twitch', 'A').map(t => t.id)).toEqual(['don']);
    });
    it('하나도 없으면 첫 탭', () => {
        expect(visibleTabs(three, [], 'chzzk', 'A').map(t => t.id)).toEqual(['default']);
    });
    it('고른 탭이 안 보이면 첫 보이는 탭', () => {
        const v = visibleTabs(three, filters, 'chzzk', 'B');
        expect(activeTabOf(v, 'ch').id).toBe('default');
        expect(activeTabOf(visibleTabs(three, filters, 'chzzk', 'A'), 'ch').id).toBe('ch');
    });
});

describe('moveToTab', () => {
    const rows = () => [f({ id: 'a' }), f({ id: 'b', tabId: 't2' }), f({ id: 'c', tabId: 't2' })];

    it('고른 필터만 옮기고 센다', () => {
        const m = moveToTab(rows(), new Set(['a', 'b', 'x']), 't3');
        expect(m.count).toBe(2);
        expect(m.apply(rows()).map(r => r.tabId)).toEqual(['t3', 't3', 't2']);
    });

    it('되돌리면 원래 탭으로, tabId가 없던 필터는 없는 채로', () => {
        const m = moveToTab(rows(), new Set(['a', 'b']), 't3');
        const back = m.undo(m.apply(rows()));
        expect(back.map(r => r.tabId)).toEqual([undefined, 't2', 't2']);
        expect('tabId' in back[0]).toBe(false);
    });

    it('되돌리기 전에 고친 다른 필터는 그대로 둔다', () => {
        const m = moveToTab(rows(), new Set(['a']), 't3');
        const edited = m.apply(rows()).map(r => r.id === 'c' ? { ...r, filterNote: '메모' } : r);
        expect(m.undo(edited).find(r => r.id === 'c')!.filterNote).toBe('메모');
    });
});
