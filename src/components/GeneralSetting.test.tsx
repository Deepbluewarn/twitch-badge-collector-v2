// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { fakeBrowser } from '@webext-core/fake-browser';
import ko from '@/translate/ko/ko.json';
import en from '@/translate/en/en.json';

vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => k } });
const { generalGroups, searchGeneral } = await import('./GeneralSetting');

const keys = (id: string) => generalGroups().find(g => g.id === id)?.items.map(i => i.key);

describe('일반 설정 묶음', () => {
    it('수집 창 설정과 원본 채팅창 설정을 나눈다', () => {
        expect(keys('collect')).toEqual(['maximumNumberChats', 'chatTime', 'chzzkCleanbot', 'jumpToBottomButton', 'jumpToOriginal', 'captureChatsPerImage', 'collectTabPicker', 'chatPersistence']);
        expect(keys('origin')).toEqual(['collectedChatMarker', 'chzzkScramble', 'slimChat', 'chzzkProfileCopyId']);
    });

    it('묶음마다 제목이 있고, 같은 항목이 두 묶음에 나오지 않는다', () => {
        const groups = generalGroups();
        for (const { id } of groups) {
            expect(ko.general).toHaveProperty(`group_${id}`);
            expect(en.general).toHaveProperty(`group_${id}`);
        }
        const all = groups.flatMap(g => g.items.map(i => i.key));
        expect(new Set(all).size).toBe(all.length);
    });

    it('묶음 이름으로 검색하면 그 묶음의 항목이 나온다', () => {
        const hits = searchGeneral('원본 채팅창', id => (ko.general as Record<string, string>)[`group_${id}`]);
        expect(hits.map(h => h.item.key)).toEqual(keys('origin'));
    });
});
