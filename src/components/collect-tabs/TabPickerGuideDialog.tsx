import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog } from '@/ui';
import type { CollectTab } from '@/filter/tabs';
import { useGlobalSettingContext } from '@/context/GlobalSetting';
import { useResolvedDarkMode } from '@/hooks/useResolvedDarkMode';
import { setCollectTabPicker } from '@/reducer/setting';
import { renderChzzkChat } from '@/render/chzzk-render';
import { TEMPLATE_SAMPLES } from '@/render/template-samples';
import { TabPickerButton } from '../Extension/CollectTabPicker';
import s from './TabPickerGuideDialog.module.css';

/** 소개 창을 띄운 적이 있는지. 설치 후 한 번만 띄운다 */
export const PICKER_GUIDE_SEEN_KEY = 'tabPickerGuideSeen';

/** 처음이면 본 것으로 저장하고 true. 저장소를 못 쓰면 띄우지 않는다(매번 뜨는 것보다 낫다) */
export async function claimPickerGuide(): Promise<boolean> {
    try {
        if ((await browser.storage.local.get(PICKER_GUIDE_SEEN_KEY))[PICKER_GUIDE_SEEN_KEY]) return false;
        await browser.storage.local.set({ [PICKER_GUIDE_SEEN_KEY]: true });
        return true;
    } catch {
        return false;
    }
}

const LINE = '2px solid #3a3a3a';
const sampleOf = (label: string) => TEMPLATE_SAMPLES.chat.find(x => x.label === label)!.chat;
const COLLECTED = ['streamer', 'manager', 'verified'].map(sampleOf);
const DONATIONS = TEMPLATE_SAMPLES.donation.slice(0, 1).map(x => x.chat);
const ORIGIN = ['badge_emoji', 'nick_gradient'].map(sampleOf);

/** 예시 한 바퀴: 버튼을 누르고, 탭을 고르고, 채팅이 바뀐다. at은 커서가 가는 곳(없으면 그대로) */
const STEPS: { tab: 0 | 1; open: boolean; at?: 'button' | 0 | 1; ms: number }[] = [
    { tab: 0, open: false, ms: 1200 },
    { tab: 0, open: false, at: 'button', ms: 800 },
    { tab: 0, open: true, ms: 500 },
    { tab: 0, open: true, at: 1, ms: 800 },
    { tab: 1, open: false, ms: 2000 },
    { tab: 1, open: false, at: 'button', ms: 800 },
    { tab: 1, open: true, ms: 500 },
    { tab: 1, open: true, at: 0, ms: 800 },
];
/** 움직임 줄이기를 켠 사람에게는 목록이 열린 장면만 */
const STILL = 2;

/**
 * 처음 탭을 추가한 직후, 설치 후 한 번만: 수집 창 구분선의 탭 버튼(기본 꺼짐)을 예시 그림으로 보이고 그 자리에서 켜게 한다.
 * 그림은 사진이나 영상 파일이 아니라 실제 버튼과 채팅 렌더러로 그려 움직인다. 언어, 테마, 버튼 모양이 바뀌어도 낡지 않는다.
 */
export function TabPickerGuideDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { t } = useTranslation();
    const { globalSetting, dispatchGlobalSetting } = useGlobalSettingContext();
    const dark = useResolvedDarkMode(globalSetting.darkTheme);
    const enable = () => { dispatchGlobalSetting(setCollectTabPicker('on')); onClose(); };
    return (
        <Dialog open={open} onClose={onClose} title={browser.i18n.getMessage('collectTabPicker' as any)}
            actions={<>
                <Button onClick={onClose}>{t('common.close')}</Button>
                <Button variant="primary" onClick={enable}>{t('collect_tab.picker_enable')}</Button>
            </>}>
            <Example dark={dark} up={globalSetting.position === 'up'} />
            <p className={s.text}>{t('collect_tab.picker_guide')}</p>
        </Dialog>
    );
}

function Example({ dark, up }: { dark: boolean; up: boolean }) {
    const msg = (k: string) => browser.i18n.getMessage(k as any);
    const tabs: CollectTab[] = [{ id: 'default', name: '' }, { id: 'donation', name: msg('collectTabDonation'), color: '#a970ff' }];
    const [still] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
    const [i, setI] = useState(still ? STILL : 0);
    const step = STEPS[i];
    useEffect(() => {
        if (still) return;
        const timer = window.setTimeout(() => setI(n => (n + 1) % STEPS.length), step.ms);
        return () => window.clearTimeout(timer);
    }, [i, still, step.ms]);

    const box = useRef<HTMLDivElement>(null);
    const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
    useLayoutEffect(() => {
        if (step.at === undefined || !box.current) return;
        const target = step.at === 'button' ? box.current.querySelector('button[aria-expanded]') : box.current.querySelectorAll('[role=option]')[step.at];
        if (!target) return;
        const o = box.current.getBoundingClientRect(), r = target.getBoundingClientRect();
        setCursor({ x: r.left - o.left + r.width / 2, y: r.top - o.top + r.height / 2 });
    }, [i, step.at]);

    return (
        <div ref={box} className={`${s.example} ${dark ? `theme_dark ${s.dark}` : ''} tbcv2_chatTime_off`} data-up={up} aria-hidden="true" inert>
            <Chats chats={step.tab === 0 ? COLLECTED : DONATIONS} className={s.collected} />
            <div className={s.handle}>
                <div style={{ borderTop: LINE }} />
                <div className={s.button}>
                    <TabPickerButton tabs={tabs} value={tabs[step.tab]} onPick={() => {}} up={up} right open={step.open}
                        look={{ border: LINE, bg: 'var(--example-bg)' }} />
                </div>
            </div>
            <Chats chats={ORIGIN} className={s.origin} />
            {!still && (
                <svg className={s.cursor} viewBox="0 0 24 24" style={cursor ? { transform: `translate(${cursor.x}px, ${cursor.y}px)` } : { opacity: 0 }}>
                    <path d="M4 2l15 11-7 1-3.5 7z" fill="#fff" stroke="#111" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
            )}
        </div>
    );
}

function Chats({ chats, className }: { chats: typeof COLLECTED; className: string }) {
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => { box.current?.replaceChildren(...chats.map(c => renderChzzkChat(c))); }, [chats]);
    return <div ref={box} className={className} />;
}
