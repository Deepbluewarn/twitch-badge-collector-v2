import { useGlobalSettingContext } from '@/context/GlobalSetting';
import type { SettingInterface } from '@/interfaces/setting';
import { Button, IconButton, Stack } from '@/ui';
import { generalGroups, type GeneralItem } from './GeneralSetting';

/** 방송을 보며 바꾸는 설정. 줄의 내용은 일반 설정(generalGroups)과 같은 것을 쓴다. */
const KEYS = ['displayMode', 'position', 'chzzkChatSide', 'chatTime'];

/** 트위치 방송에서는 치지직 전용 줄을 뺀다. 팝오버에는 위아래가 없어 수집 창 위치도 뺀다. */
export function popupSettingItems(s: SettingInterface, platform?: 'chzzk' | 'twitch'): GeneralItem[] {
    const all = generalGroups().flatMap(g => g.items);
    return KEYS.flatMap(k => all.find(i => i.key === k) ?? [])
        .filter(i => platform !== 'twitch' || i.platform !== 'chzzk')
        .filter(i => i.key !== 'position' || platform === 'twitch' || s.displayMode !== 'floating');
}

/** 팝업의 "설정" 화면. 방송 탭을 떠나지 않고 바꾼다. 나머지는 세부 설정(설정 페이지)에서. */
export function PopupSettings({ platform, onBack, onMore }: { platform?: 'chzzk' | 'twitch'; onBack: () => void; onMore: () => void }) {
    const msg = (k: string) => browser.i18n.getMessage(k as any);
    const { globalSetting, dispatchGlobalSetting } = useGlobalSettingContext();
    return (
        <Stack gap={8} style={{ padding: 12 }}>
            <Stack dir='row' align='center' gap={6}>
                <IconButton icon='arrow_back' size='sm' label={msg('back')} onClick={onBack} />
                <h1 className='tbc-popup-title'>{msg('settings')}</h1>
            </Stack>
            <div className='tbc-popup-settings'>
                {popupSettingItems(globalSetting, platform).map(i => (
                    <div key={i.key} className='tbc-popup-setting'>
                        <span>{i.label}</span>
                        {i.render(globalSetting, dispatchGlobalSetting)}
                    </div>
                ))}
            </div>
            <Button icon='settings' block className='tbc-popup-btn' onClick={onMore}>{msg('moreSettings')}</Button>
        </Stack>
    );
}
