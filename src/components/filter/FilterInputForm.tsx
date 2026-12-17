/**
 * 필터 기본(simple) 모드 — 단일 atomic 필터로 composite 그룹 하나 추가.
 * advanced 모드(FilterInputFormList)와 layout 통일:
 *   - 본문: atomic 필터 입력 (카테고리/배지 + 값)
 *   - 액션: 메모 → 초기화, 필터 추가 (수집/제외는 맨 위, 적용 채널은 대화상자가 폼 밖에)
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Divider, Field, IconButton, TextInput } from '@/ui';
import {
    AtomicFilterElement,
    CompositeFilterElement,
    FilterCategory,
    FilterType
} from "../../interfaces/filter";
import { useFilterGroupContext } from '../../context/FilterGroup';
import { nanoid } from 'nanoid';
import { FilterSelectorType, FilterCategorySelector, FilterTypeSegmented } from './FilterComponents';
import { useGlobalSettingContext } from '../../context/GlobalSetting';
import { defaultAtomicFilter } from '@/utils/utils-common';
import { getAdapter, getBadgeSrcSet } from '@/platform';
import { EMPTY_CHANNEL, type ChannelValue } from './ChannelInput';
import { NicknameInput } from './NicknameInput';
import { useAlertContext } from '@/context/Alert';
import s from './FilterAddDialog.module.css';
import { KindValueInput, kindValues } from './KindInput';
import { useAddConfirm } from './FilterSentence';

export default function FilterInputForm(
    props: {
        filterInput: AtomicFilterElement | undefined,
        setFilterInput: React.Dispatch<React.SetStateAction<AtomicFilterElement | undefined>>,
        onAddSuccess?: () => void,
        /** 적용 채널. 칸은 대화상자가 폼 밖에 그리고, 폼은 저장과 초기화에만 쓴다 */
        channelState: [ChannelValue, React.Dispatch<React.SetStateAction<ChannelValue>>],
        /** 고른 배지 여러 개. 있으면 입력 줄 대신 칩으로 보이고, 저장은 배지마다 필터 하나 */
        picked: [AtomicFilterElement[], React.Dispatch<React.SetStateAction<AtomicFilterElement[]>>],
    }
) {
    const { t } = useTranslation();
    const { globalSetting } = useGlobalSettingContext();
    const { run } = useFilterGroupContext();
    const addCompositeFilters = (filters: CompositeFilterElement[]) => run({ type: 'add', filters }).ok;
    const { addAlert } = useAlertContext();
    const [filterGroupNote, setFilterGroupNote] = useState('');
    const filterContentValue = useRef<HTMLInputElement>(null);
    const [channel, setChannel] = props.channelState;
    const [picked, setPicked] = props.picked;
    const adapter = getAdapter(globalSetting.platform);

    // 폼 전체(카테고리, 내용, 채널)를 비운다. 배지를 고른 뒤 닉네임이나 키워드로 돌아가는 길도 이것뿐이다.
    const resetFilterInput = useCallback(() => {
        props.setFilterInput(defaultAtomicFilter());
        if (filterContentValue.current !== null) filterContentValue.current.value = '';
        setChannel(EMPTY_CHANNEL);
        setPicked([]);
        setFilterGroupNote('');
    }, []);

    useEffect(() => {
        resetFilterInput();
    }, [globalSetting.platform]);

    const onFilterNoteChanged = (event: React.ChangeEvent<HTMLInputElement>) => {
        setFilterGroupNote(event.target.value);
    }

    const onConditionChange = (value: FilterType) => {
        props.setFilterInput(l => l ? { ...l, type: value } : l);
    }

    // 추가하기 전에 하는 일을 문장으로 확인받는다. 배지 이름과 키워드는 아직 칸에만 있어 여기서 읽어 넣는다
    const [confirmAdd, confirmDialog] = useAddConfirm(channel, globalSetting.platform);
    const preview = () => {
        const input = props.filterInput;
        if (!input) return [];
        if (picked.length > 0) return picked.map(b => ({ type: input.type, rows: [{ ...b, type: 'include' as const }] }));
        const typed = filterContentValue.current?.value;
        const row = { ...input, type: 'include' as const,
            ...(input.category === 'keyword' && typed !== undefined ? { value: typed } : {}),
            ...(input.category === 'badge' && typed !== undefined ? { badgeName: typed } : {}) };
        return [{ type: input.type, rows: [row] }];
    };

    const addFilter = useCallback(() => {
        if (typeof props.filterInput === 'undefined') return;
        if (picked.length > 0) {
            const added = addCompositeFilters(picked.map(b => ({
                filterType: props.filterInput!.type,
                id: nanoid(),
                filterNote: filterGroupNote,
                filters: [{ ...b, type: 'include' as const }],
                platform: globalSetting.platform,
                filterChannelId: channel.id,
                filterChannelName: channel.name,
                filterChannelImage: channel.image,
            })));
            if (added) {
                setFilterGroupNote('');
                setPicked([]);
                props.setFilterInput(defaultAtomicFilter());
                setChannel(EMPTY_CHANNEL);
                addAlert({ serverity: 'success', message: t('alert.filter_added') });
                props.onAddSuccess?.();
            }
            return;
        }
        // 닉네임 칸은 filterInput에 바로 쓴다. 배지 이름과 키워드 칸만 ref로 읽는다.
        const contentValueRef = filterContentValue.current;
        if (props.filterInput.category === 'badge') {
            if (contentValueRef === null) return;
            props.filterInput.badgeName = contentValueRef.value;
        } else if (props.filterInput.category === 'keyword') {
            if (contentValueRef === null) return;
            props.filterInput.value = contentValueRef.value;
        }

        // 기본 모드에서 atomic 필터 type은 include로 고정. 사용자가 고른 type은 composite filterType.
        const filterType = props.filterInput.type;
        props.filterInput.type = 'include';

        const added = addCompositeFilters([{
            filterType: filterType,
            id: nanoid(),
            filterNote: filterGroupNote,
            filters: [props.filterInput],
            platform: globalSetting.platform,
            filterChannelId: channel.id,
            filterChannelName: channel.name,
            filterChannelImage: channel.image,
        }]);
        if (added) {
            setFilterGroupNote('');
            props.setFilterInput(defaultAtomicFilter());
            if (contentValueRef) contentValueRef.value = '';
            setChannel(EMPTY_CHANNEL);
            addAlert({ serverity: 'success', message: t('alert.filter_added') });
            props.onAddSuccess?.();
        }
    }, [props.filterInput, filterGroupNote, props.onAddSuccess, channel, picked])

    return (
        <Card className={s.simpleCard}>
            {/* 고급 화면과 같이 동작을 맨 위에 */}
            <div className={s.cardTop}>
                <FilterTypeSegmented value={props.filterInput?.type ?? 'include'} onChange={onConditionChange} block />
            </div>
            <div className={s.cardContent}>
                {picked.length > 0 ? (
                    <Field label={<>{t('common.value')}<span className={s.req} aria-hidden="true">*</span></>}>
                        <div className={s.badgeChips}>
                            {picked.map(b => (
                                <span key={b.value} className={s.badgeChip}>
                                    <img src={adapter.getBadgeImageUrl(b.value, '1x')} srcSet={getBadgeSrcSet(adapter, b.value)} alt="" />
                                    {b.badgeName}
                                    <IconButton icon="close" size="sm" label={t('common.remove')}
                                        onClick={() => setPicked(list => list.filter(x => x.value !== b.value))} />
                                </span>
                            ))}
                        </div>
                    </Field>
                ) : (
                    <BasicFilterInputForm
                        filterInput={props.filterInput}
                        setFilterInput={props.setFilterInput}
                        filterContentValue={filterContentValue}
                    />
                )}
            </div>

            <Divider />

            <div className={s.cardActions}>
                {/* 메모 (선택) */}
                <Field label={t('common.note_optional')}>
                    <TextInput
                        value={filterGroupNote}
                        onChange={onFilterNoteChanged}
                    />
                </Field>


                {/* primary CTA, 그 왼쪽에 폼 전체 초기화 */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <Button onClick={resetFilterInput} variant="text">
                        {t('common.reset')}
                    </Button>
                    <Button onClick={async () => { if (await confirmAdd(preview())) addFilter(); }} variant="primary">
                        {picked.length > 1 ? t('common.add_filter_n', { count: picked.length }) : t('common.add_filter')}
                    </Button>
                </div>
            </div>

            {confirmDialog}
        </Card>
    )
}

function BasicFilterInputForm(
    props: {
        filterInput: AtomicFilterElement | undefined,
        setFilterInput: React.Dispatch<React.SetStateAction<AtomicFilterElement | undefined>>,
        filterContentValue: React.RefObject<HTMLInputElement | null>,
    }
) {
    const { globalSetting } = useGlobalSettingContext();
    const adapter = getAdapter(globalSetting.platform);
    const { t } = useTranslation();

    const selectorChanged = (newValue: FilterCategory | FilterType, selectorType: FilterSelectorType) => {

        props.setFilterInput(l => {
            if (!l) return l;
            const newL = { ...l };
            if (selectorType === 'category') {
                newL.category = newValue as FilterCategory;
                // 키워드 칸에 적던 글자는 이어 가고, 고른 사람은 닉네임 조건에만 붙는다
                // 채팅 종류는 글자를 쓰지 않는다: 고르면 첫 종류로, 벗어나면 빈 칸으로
                newL.value = newValue === 'kind' ? kindValues(globalSetting.platform)[0]
                    : l.category === 'kind' ? '' : props.filterContentValue.current?.value ?? newL.value;
                delete newL.userId;
                delete newL.userImage;
            } else if (selectorType === 'type') {
                newL.type = newValue as FilterType;
            }
            return newL;
        });
    }

    useEffect(() => {
        if (!props.filterInput) return;
        if (props.filterInput.category === 'badge') {
            props.filterContentValue.current!.value = props.filterInput.badgeName ?? '';
        }
    }, [props.filterInput]);

    return (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            {
                props.filterInput && props.filterInput.category === 'badge' ? (
                    <>
                        <div className={s.badgeBox}>
                            <img
                                style={{ width: '20px', height: '20px' }}
                                src={adapter.getBadgeImageUrl(props.filterInput.value, '1x')}
                                srcSet={getBadgeSrcSet(adapter, props.filterInput.value)}
                            />
                        </div>
                        <Field label={t('common.badge_name')} className={s.grow}>
                            <TextInput
                                defaultValue={props.filterInput.badgeName}
                                ref={props.filterContentValue}
                            />
                        </Field>
                    </>
                ) : (
                    <>
                        <FilterCategorySelector
                            value={props.filterInput?.category ?? 'name'}
                            onChange={(v) => selectorChanged(v, 'category')}
                        />
                        <Field label={<>{t('common.value')}<span className={s.req} aria-hidden="true">*</span></>} className={s.grow}>
                            {props.filterInput?.category === 'kind' ? (
                                <KindValueInput platform={globalSetting.platform} value={props.filterInput.value}
                                    onChange={v => props.setFilterInput(l => l ? { ...l, value: v } : l)} />
                            ) : props.filterInput?.category === 'name' ? (
                                <NicknameInput
                                    platform={globalSetting.platform}
                                    value={props.filterInput}
                                    onChange={v => props.setFilterInput(l => l ? { ...l, ...v } : l)}
                                />
                            ) : (
                                <TextInput
                                    defaultValue={props.filterInput?.value}
                                    ref={props.filterContentValue}
                                    placeholder={t('filter.keyword_placeholder')}
                                />
                            )}
                        </Field>
                    </>
                )
            }
        </div>
    )
}
