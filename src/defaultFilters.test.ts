import { describe, expect, it } from 'vitest';
import defaultFilter, { DONATION_TAB_ID, defaultTabs, installDefaults } from './defaultFilters';
import { evaluateTabs } from './filter/tabs';
import type { ChatInfo } from './interfaces/chat';

const tabs = () => defaultTabs('후원');

describe('installDefaults (새 설치 기본 필터와 탭)', () => {
    it('빈 저장소면 기본 탭과 후원 탭, 모든 기본 필터', () => {
        const next = installDefaults({}, tabs)!;
        expect(next.collectTabs).toEqual([{ id: 'default', name: '' }, { id: DONATION_TAB_ID, name: '후원' }]);
        expect(next.filter).toBe(defaultFilter);
    });

    it('후원 탭에는 치지직 후원, 트위치 비트 필터만', () => {
        const donation = defaultFilter.filter(f => f.tabId === DONATION_TAB_ID);
        expect(donation.map(f => [f.platform, f.filters[0].category, f.filters[0].value]))
            .toEqual([['chzzk', 'kind', 'donation'], ['twitch', 'kind', 'bits']]);
    });

    it('필터가 있으면 아무것도 바꾸지 않는다', () => {
        expect(installDefaults({ filter: [defaultFilter[0]] }, tabs)).toBeNull();
    });

    it('필터는 비었는데 탭이 남아 있으면 탭을 두고 후원 탭 필터는 넣지 않는다', () => {
        const next = installDefaults({ filter: [], collectTabs: [{ id: 'x', name: '내 탭' }] }, tabs)!;
        expect(next.collectTabs).toBeUndefined();
        expect((next.filter as typeof defaultFilter).some(f => f.tabId)).toBe(false);
    });

    it('후원 채팅은 후원 탭에만, 스트리머 채팅은 기본 탭에만 걸린다', () => {
        const chzzk = defaultFilter.filter(f => f.platform === 'chzzk');
        const chat = (over: Partial<ChatInfo>) => ({ badges: [], textContents: [], nickName: 'a', ...over }) as ChatInfo;
        expect(evaluateTabs(chat({ kinds: ['donation'] }), chzzk, tabs()).tabIds).toEqual([DONATION_TAB_ID]);
        const streamer = chzzk.find(f => f.filters[0].badgeName === '역할: 스트리머')!.filters[0].value;
        expect(evaluateTabs(chat({ badges: [streamer] }), chzzk, tabs()).tabIds).toEqual(['default']);
    });
});
