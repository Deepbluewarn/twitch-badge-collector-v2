import { describe, expect, it } from 'vitest';
import defaultFilter, { DONATION_TAB_ID, defaultTabs, installDefaults } from './defaultFilters';
import { evaluateTabs } from './filter/tabs';
import type { ChatInfo } from './interfaces/chat';
import { migrateVerifiedMarkFilters } from './filter/verified-migration';
import { VERIFIED_MARK_URL } from './platform/chzzk-verified';

const tabs = () => defaultTabs('후원');

describe('installDefaults (새 설치 기본 필터와 탭)', () => {
    it('빈 저장소면 기본 탭과 후원 탭, 모든 기본 필터', () => {
        const next = installDefaults({}, tabs)!;
        expect(next.collectTabs).toEqual([{ id: 'default', name: '' }, { id: DONATION_TAB_ID, name: '후원' }]);
        expect(next.filter).toBe(defaultFilter);
    });

    it('후원 탭에는 치지직 후원과 구독, 트위치 비트와 구독 필터만', () => {
        const donation = defaultFilter.filter(f => f.tabId === DONATION_TAB_ID);
        expect(donation.map(f => [f.platform, f.filters[0].category, f.filters[0].value])).toEqual([
            ['chzzk', 'kind', 'donation'], ['chzzk', 'kind', 'subscription'],
            ['twitch', 'kind', 'bits'], ['twitch', 'kind', 'subscription'],
        ]);
    });

    it('필터가 있으면 아무것도 바꾸지 않는다', () => {
        expect(installDefaults({ filter: [defaultFilter[0]] }, tabs)).toBeNull();
    });

    it('필터는 비었는데 탭이 남아 있으면 탭을 두고 후원 탭 필터는 넣지 않는다', () => {
        const next = installDefaults({ filter: [], collectTabs: [{ id: 'x', name: '내 탭' }] }, tabs)!;
        expect(next.collectTabs).toBeUndefined();
        expect((next.filter as typeof defaultFilter).some(f => f.tabId)).toBe(false);
    });

    it('후원 채팅과 구독 알림은 후원 탭에만, 스트리머 채팅은 기본 탭에만 걸린다', () => {
        const chzzk = defaultFilter.filter(f => f.platform === 'chzzk');
        const chat = (over: Partial<ChatInfo>) => ({ badges: [], textContents: [], nickName: 'a', loginName: 'a', ...over }) as ChatInfo;
        expect(evaluateTabs(chat({ kinds: ['donation'] }), chzzk, tabs()).tabIds).toEqual([DONATION_TAB_ID]);
        expect(evaluateTabs(chat({ kinds: ['subscription'] }), chzzk, tabs()).tabIds).toEqual([DONATION_TAB_ID]);
        const twitch = defaultFilter.filter(f => f.platform === 'twitch');
        expect(evaluateTabs(chat({ kinds: ['subscription'] }), twitch, tabs()).tabIds).toEqual([DONATION_TAB_ID]);
        const streamer = chzzk.find(f => f.filters[0].badgeName === '역할: 스트리머')!.filters[0].value;
        expect(evaluateTabs(chat({ badges: [streamer] }), chzzk, tabs()).tabIds).toEqual(['default']);
    });

    it('치지직 놀러 온 스트리머는 파트너와 챌린저 마크 둘 다 기본 탭에 걸린다', () => {
        const chzzk = defaultFilter.filter(f => f.platform === 'chzzk');
        const chat = (badge: string) => ({ badges: [badge], textContents: [], nickName: 'a' }) as unknown as ChatInfo;
        for (const url of [VERIFIED_MARK_URL.PARTNER, VERIFIED_MARK_URL.CHALLENGER]) {
            expect(evaluateTabs(chat(url), chzzk, tabs()).tabIds).toEqual(['default']);
        }
        expect(evaluateTabs(chat(VERIFIED_MARK_URL.OFFICIAL), chzzk, tabs()).tabIds).toEqual([]);
    });

    it('옛 인증 마크 이전 처리는 기본 필터를 바꾸지 않는다', () => {
        expect(migrateVerifiedMarkFilters(defaultFilter).changed).toBe(false);
    });
});
