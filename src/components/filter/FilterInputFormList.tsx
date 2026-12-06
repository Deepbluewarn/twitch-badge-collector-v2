/**
 * 필터 고급 모드를 위한 컴포넌트입니다.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Divider, Field, Icon, IconButton, TextInput } from '@/ui';
import { EMPTY_CHANNEL, type ChannelValue } from './ChannelInput';
import { NicknameInput } from './NicknameInput';
import {
    AtomicFilterElement,
    FilterCategory,
    FilterType
} from "../../interfaces/filter";
import { useFilterGroupContext } from '../../context/FilterGroup';
import { nanoid } from 'nanoid';
import { AdvancedFilterCategorySelector, FilterSelectorType, FilterTypeSegmented, FilterTypeSelector } from './FilterComponents';
import { useGlobalSettingContext } from '../../context/GlobalSetting';
import { getAdapter, getBadgeSrcSet } from '@/platform';
import { useAlertContext } from '@/context/Alert';
import s from './FilterAddDialog.module.css';
import { KindValueInput, kindValues } from './KindInput';

export default function FilterInputFormList(
    props: {
        afInputRow: AtomicFilterElement[],
        setAfInputRow: React.Dispatch<React.SetStateAction<AtomicFilterElement[]>>,
        filterInputListRef: React.MutableRefObject<AtomicFilterElement[]>,
        onAddSuccess?: () => void,
        /** 적용 채널. 칸은 대화상자가 폼 밖에 그리고, 폼은 저장과 초기화에만 쓴다 */
        channelState: [ChannelValue, React.Dispatch<React.SetStateAction<ChannelValue>>],
    }
) {
    const { globalSetting } = useGlobalSettingContext();
    const { addCompositeFilters } = useFilterGroupContext();
    const { addAlert } = useAlertContext();
    const [filterGroupType, setFilterGroupType] = React.useState<FilterType>('include');
    const [filterGroupNote, setFilterGroupNote] = useState('');
    const [nameFilterAvail, setNameFilterAvail] = React.useState(false);
    const [channel, setChannel] = props.channelState;

    const { t } = useTranslation();

    const addFilterInputForm = () => {
        props.setAfInputRow(list => {
            return [...list, {
                category: nameFilterAvail ? 'keyword' : 'name',
                id: nanoid(),
                type: 'include',
                value: ''
            }]
        });
    }
    const onFilterTypeChanged = (value: FilterType) => {
        setFilterGroupType(value);
    }
    const onFilterNoteChanged = (event: React.ChangeEvent<HTMLInputElement>) => {
        setFilterGroupNote(event.target.value);
    }
    const addFilter = useCallback(() => {
        const added = addCompositeFilters([{
            filterType: filterGroupType,
            id: nanoid(),
            filterNote: filterGroupNote,
            filters: [...props.filterInputListRef.current],
            platform: globalSetting.platform,
            filterChannelId: channel.id,
            filterChannelName: channel.name,
            filterChannelImage: channel.image,
        }]);
        if (added) {
            resetFilterGroupInputList();
            setFilterGroupNote('');
            setChannel(EMPTY_CHANNEL);
            addAlert({ serverity: 'success', message: t('alert.filter_added') });
            props.onAddSuccess?.();
        }
    }, [filterGroupType, filterGroupNote, globalSetting.platform, channel, props.onAddSuccess]);

    const resetFilterGroupInputList = () => {
        props.setAfInputRow([]);
    }

    // 초기화 버튼 — 포함/제외, 목록, 메모, 채널까지 처음 상태로
    const resetAll = () => {
        resetFilterGroupInputList();
        setFilterGroupType('include');
        setFilterGroupNote('');
        setChannel(EMPTY_CHANNEL);
    }

    React.useEffect(() => {
        const rows = props.afInputRow;
        
        props.filterInputListRef.current = rows;

        setNameFilterAvail(rows.some(row => row.category === 'name'));
    }, [props.afInputRow]);

    useEffect(() => {
        resetFilterGroupInputList();
    }, [globalSetting.platform]);

    return (
        <Card className={s.advancedCard}>
            {/* 동작을 먼저 정하고 그 아래에 대상 목록 — "제외 / 아래 목록을 모두 만족하는 채팅" 순서로 읽힌다 */}
            <div className={s.cardTop}>
                <FilterTypeSegmented value={filterGroupType} onChange={onFilterTypeChanged} block />
            </div>
            <div className={s.cardContent}>
                {
                    props.afInputRow.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
                            {/* 요소끼리는 AND — 여러 개를 넣으면 "그중 하나"로 오해하기 쉬워 목록 위에 적는다 */}
                            <p className={s.allMatch}>{t('filter_dialog.all_must_match')}</p>
                            {
                                props.afInputRow.map((input, i) => {
                                    return (
                                        <AdvancedFilterInputForm
                                            key={input.id}
                                            value={input}
                                            setInputList={props.setAfInputRow}
                                            afInputListRef={props.filterInputListRef}
                                            nameFilterAvail={nameFilterAvail}
                                            labeled={i === 0}
                                        ></AdvancedFilterInputForm>
                                    )
                                })
                            }
                            <Button onClick={addFilterInputForm} size="sm" icon="add" style={{ alignSelf: 'flex-start' }}>
                                {t('common.add_filter_element')}
                            </Button>
                        </div>

                    ) : (
                        <div className={s.empty}>
                            <div className={s.emptyIcon}>
                                <Icon name="filter_list" />
                            </div>
                            <p className={s.emptyTitle}>
                                {t('common.add_filter_elements')}
                            </p>
                            <p className={s.emptyHint}>
                                {t('setting.filter.empty_hint')}
                            </p>
                            <Button onClick={addFilterInputForm} size="sm" icon="add">
                                {t('common.add_filter_element')}
                            </Button>
                        </div>
                    )
                }
            </div>

            <Divider />
            <div className={s.cardActions}>
                <Field label={t('common.note_optional')}>
                    <TextInput
                        value={filterGroupNote}
                        onChange={onFilterNoteChanged}
                    />
                </Field>


                {/* primary CTA: 우측 하단에 명확하게 */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <Button onClick={resetAll} variant="text">
                        {t('common.reset')}
                    </Button>
                    <Button
                        disabled={props.afInputRow.length === 0}
                        onClick={addFilter}
                        variant="primary"
                    >
                        {t('common.add_filter')}
                    </Button>
                </div>
            </div>
        </Card>
    )
}

function AdvancedFilterInputForm(props: {
    value: AtomicFilterElement,
    setInputList: React.Dispatch<React.SetStateAction<AtomicFilterElement[]>>,
    afInputListRef: React.MutableRefObject<AtomicFilterElement[]>,
    nameFilterAvail: boolean
    /** 이름표는 첫 줄에만 보인다 — 아래 줄은 같은 열이라 머리글 하나로 충분하다. */
    labeled: boolean
}) {
    const {globalSetting} = useGlobalSettingContext();
    const adapter = getAdapter(globalSetting.platform);
    const { t } = useTranslation();
    const inputChanged = (event: React.ChangeEvent<HTMLInputElement>) => {
        const newValue = event.target.value;
        const inputRef = props.afInputListRef.current;
        const newInputRef = inputRef.map(l => {
            if (l.id === props.value.id) {
                if (l.category === 'badge') {
                    l.badgeName = newValue;
                } else {
                    l.value = newValue;
                }
            }
            return l;
        });

        props.afInputListRef.current = newInputRef;
    }

    const selectorChanged = (newValue: FilterCategory | FilterType, selectorType: FilterSelectorType) => {

        props.setInputList(list => {
            return list.map(l => {
                if (l.id === props.value.id) {
                    if (selectorType === 'category') {
                        // 채팅 종류는 글자를 쓰지 않는다: 고르면 첫 종류로, 벗어나면 빈 칸으로
                        if (newValue === 'kind') l.value = kindValues(globalSetting.platform)[0];
                        else if (l.category === 'kind') l.value = '';
                        l.category = newValue as FilterCategory;
                        // 고른 사람은 닉네임 조건에만 붙는다
                        delete l.userId;
                        delete l.userImage;
                    } else if (selectorType === 'type') {
                        l.type = newValue as FilterType;
                    }
                }
                return l;
            });
        });
    }

    const removeList = (id: string) => {
        props.setInputList(list => list.filter(l => l.id !== id));
    }

    return (
        <div className={props.labeled ? undefined : s.unlabeled} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            {
                props.value.category === 'badge' ? (
                    <>
                        {/* 다른 줄과 열을 맞춘다: 배지 그림은 카테고리 칸, 배지 이름은 내용 칸 */}
                        <Field label={t('common.category')}>
                            <div className={s.badgeBox} style={{ minWidth: 104 }}>
                                <img
                                    style={{ width: '18px', height: '18px' }}
                                    src={adapter.getBadgeImageUrl(props.value.value, '1x')}
                                    srcSet={getBadgeSrcSet(adapter, props.value.value)}
                                />
                            </div>
                        </Field>

                        <Field label={t('common.value')} className={s.grow}>
                            <TextInput
                                defaultValue={props.value.badgeName}
                                onChange={inputChanged}
                            />
                        </Field>
                    </>
                ) : (
                    <>
                        <AdvancedFilterCategorySelector
                            value={props.value.category}
                            onChange={(v) => selectorChanged(v, 'category')}
                            nameFilterAvail={props.nameFilterAvail}
                        />

                        <Field label={<>{t('common.value')}<span className={s.req} aria-hidden="true">*</span></>} className={s.grow}>
                            {props.value.category === 'kind' ? (
                                <KindValueInput platform={globalSetting.platform} value={props.value.value}
                                    onChange={v => props.setInputList(list => list.map(l => l.id === props.value.id ? { ...l, value: v } : l))} />
                            ) : props.value.category === 'name' ? (
                                <NicknameInput
                                    platform={globalSetting.platform}
                                    value={props.value}
                                    onChange={v => props.setInputList(list => list.map(l => l.id === props.value.id ? { ...l, ...v } : l))}
                                />
                            ) : (
                                <TextInput
                                    defaultValue={props.value.value}
                                    onChange={inputChanged}
                                    placeholder={t('filter.keyword_placeholder')}
                                />
                            )}
                        </Field>
                    </>
                )
            }

            <FilterTypeSelector
                value={props.value.type}
                onChange={(v) => selectorChanged(v, 'type')}
            />

            <IconButton icon="close" size="sm" className={s.removeRow} label={t('common.remove')} onClick={() => removeList(props.value.id)} />
        </div>
    )
}
