// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from '@webext-core/fake-browser';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { initialState } from '@/reducer/setting';

vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => k } });
const { PopupSettings, popupSettingItems } = await import('./PopupSettings');
const { GlobalSettingContext } = await import('@/context/GlobalSetting');
const { default: useExtensionGlobalSetting } = await import('@/hooks/useGlobalSettingExtension');

const keys = (s: Partial<typeof initialState>, p?: 'chzzk' | 'twitch') => popupSettingItems({ ...initialState, ...s }, p).map(i => i.key);

function Harness({ onMore = () => {} }: { onMore?: () => void }) {
    const v = useExtensionGlobalSetting();
    return <GlobalSettingContext.Provider value={v}><PopupSettings platform='chzzk' onBack={() => {}} onMore={onMore} /></GlobalSettingContext.Provider>;
}

describe('팝업 안의 설정', () => {
    beforeEach(() => { cleanup(); fakeBrowser.reset(); });

    it('네 줄을 정해진 순서로 보인다', () => {
        expect(keys({})).toEqual(['displayMode', 'position', 'chzzkChatSide', 'chatTime']);
        expect(keys({}, 'chzzk')).toEqual(['displayMode', 'position', 'chzzkChatSide', 'chatTime']);
    });
    it('트위치에서는 치지직 전용 줄이 없다', () => {
        expect(keys({}, 'twitch')).toEqual(['position']);
        expect(keys({ displayMode: 'floating' }, 'twitch')).toEqual(['position']);
    });
    it('팝오버면 수집 창 위치가 없다', () => {
        expect(keys({ displayMode: 'floating' }, 'chzzk')).not.toContain('position');
    });
    it('바꾼 값만 저장한다: 저장값을 읽기 전에 눌러도 다른 설정을 덮지 않는다', async () => {
        await fakeBrowser.storage.local.set({ maximumNumberChats: 777, slimChat: 'on' });
        render(<Harness />);
        fireEvent.click(screen.getByRole('switch'));
        await waitFor(async () => expect((await fakeBrowser.storage.local.get('chatTime')).chatTime).toBe('on'));
        expect(await fakeBrowser.storage.local.get()).toEqual({ maximumNumberChats: 777, slimChat: 'on', chatTime: 'on' });
    });
    it('세부 설정 버튼', () => {
        const onMore = vi.fn();
        render(<Harness onMore={onMore} />);
        fireEvent.click(screen.getByRole('button', { name: /moreSettings/ }));
        expect(onMore).toHaveBeenCalledOnce();
    });
});
