/**
 * 필터 추가 전용 Dialog. 기존엔 Filter.tsx 페이지 안에 inline으로 폼+배지가 박혀있어
 * "이 폼이 추가용인지 위 항목 편집용인지" 헷갈렸음. 명시적 모달로 분리.
 * 좌: 입력 폼 / 우: 배지 picker (900px 미만에선 위아래).
 */
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Dialog, IconButton, Stack, Switch } from '@/ui';
import { AtomicFilterElement } from '@/interfaces/filter';
import { defaultAtomicFilter } from '@/utils/utils-common';
import { useGlobalSettingContext } from '@/context/GlobalSetting';
import { setAdvancedFilter } from '@/reducer/setting';
import FilterInputForm from './FilterInputForm';
import FilterInputFormList from './FilterInputFormList';
import BadgeList from './BadgeList';
import { ChannelInput, EMPTY_CHANNEL, type ChannelValue } from './ChannelInput';
import { siteUrl } from '@/utils/site-link';
import { badgeToFilter, setBadgeInSimpleFilter, setMultipleBadgesInFilterArray } from './utils/badge-utils';
import s from './FilterAddDialog.module.css';

interface Props {
    open: boolean;
    onClose: () => void;
}

export default function FilterAddDialog({ open, onClose }: Props) {
    const { t } = useTranslation();
    const { globalSetting, dispatchGlobalSetting } = useGlobalSettingContext();
    const advancedFilter = globalSetting.advancedFilter;

    // 키트 Dialog는 onClose가 바뀔 때마다 첫 입력에 초점을 다시 준다 — 바뀌지 않는 함수로 넘긴다.
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const close = useCallback(() => onCloseRef.current(), []);

    // Dialog가 열린 동안 쓰는 입력 상태.
    const [filterInput, setFilterInput] = useState<AtomicFilterElement | undefined>(defaultAtomicFilter());
    const [filterInputList, setFilterInputList] = useState<AtomicFilterElement[]>([]);
    const filterInputListRef = useRef<AtomicFilterElement[]>([]);
    // 채널은 필터 내용이 아니라 적용 범위라 두 폼 밖에서 들고, 모드를 바꿔도 그대로 둔다.
    const channelState = useState<ChannelValue>(EMPTY_CHANNEL);
    // 기본 모드에서는 배지를 여러 개 고를 수 있다. 누를 때마다 쌓이고, 다시 누르면 빠진다. 저장은 배지마다 필터 하나.
    const pickedState = useState<AtomicFilterElement[]>([]);
    const [picked, setPicked] = pickedState;
    const multiBadge = advancedFilter !== 'on';

    return (
        <Dialog
            open={open}
            onClose={close}
            width="lg"
            title={t('setting.filter.filter_add')}
            bodyClassName={`${s.body} ${s.bodyCapped}`}
            headerExtra={
                <Stack dir="row" align="center" gap={8}>
                    <Switch
                        checked={advancedFilter === 'on'}
                        onChange={(checked) => dispatchGlobalSetting(setAdvancedFilter(checked ? 'on' : 'off'))}
                        label={t('setting.filter_mode.advanced')}
                    />
                    <IconButton icon="close" label={t('common.close')} size="sm" onClick={close} />
                </Stack>
            }
            actions={<Button onClick={close}>{t('common.close')}</Button>}
        >
            <div className={s.split}>
                {/* 좌측: 폼 영역. 스크롤은 안쪽 카드 본문이 맡고, 채널 카드는 아래에 고정. */}
                <div className={`${s.left} ${s.leftGap}`}>

                    {advancedFilter === 'on' ? (
                        <FilterInputFormList
                            afInputRow={filterInputList}
                            setAfInputRow={setFilterInputList}
                            filterInputListRef={filterInputListRef}
                            onAddSuccess={close}
                            channelState={channelState}
                        />
                    ) : (
                        <FilterInputForm
                            filterInput={filterInput}
                            setFilterInput={setFilterInput}
                            onAddSuccess={close}
                            channelState={channelState}
                            picked={pickedState}
                        />
                    )}

                    <Card className={s.channelCard}>
                        <div className={s.channelLabel}>{t('common.channel_only')}</div>
                        <ChannelInput platform={globalSetting.platform} value={channelState[0]} onChange={channelState[1]} row />
                    </Card>
                </div>

                {/* 우측: 배지 picker */}
                <div className={s.right}>
                    <div className={s.sectionHead}>
                        <h3 className={s.sectionTitle}>{t('setting.filter.select_badges')}</h3>
                        {/* 배지 사이트의 배지 일람 — 치지직만 있다 */}
                        {globalSetting.platform === 'chzzk' && (
                            <a className={s.siteLink} href={siteUrl('/badges/', 'filter_badges')} target="_blank" rel="noreferrer">
                                {t('setting.filter.badge_catalog')} ↗
                            </a>
                        )}
                    </div>
                    <div style={{ flex: 1, minHeight: 0 }}>
                        <BadgeList
                            multiple={advancedFilter === 'on'}
                            picked={multiBadge ? picked.map(b => b.value) : undefined}
                            onBadgeSelect={(badge) => {
                                if (multiBadge) {
                                    const f = badgeToFilter(badge, globalSetting.platform);
                                    setPicked(list => list.some(b => b.value === f.value) ? list.filter(b => b.value !== f.value) : [...list, f]);
                                    return;
                                }
                                setBadgeInSimpleFilter(badge, globalSetting.platform, setFilterInput);
                            }}
                            onMultiBadgesSelect={(badges) => {
                                setMultipleBadgesInFilterArray(badges, globalSetting.platform, setFilterInputList);
                            }}
                        />
                    </div>
                </div>
            </div>
        </Dialog>
    );
}
