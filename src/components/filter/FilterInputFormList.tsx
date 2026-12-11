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
    CompositeFilterElement,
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
import type { FilterDrafts } from './AiDrafts';
import { KindValueInput, kindValues } from './KindInput';
import { InlineSummary, confirmBody, useSummaryVariant } from './SummaryPrototype';
import { useConfirm } from '@/ui/useConfirm';

export default function FilterInputFormList(
    props: {
        afInputRow: AtomicFilterElement[],
        setAfInputRow: React.Dispatch<React.SetStateAction<AtomicFilterElement[]>>,
        filterInputListRef: React.MutableRefObject<AtomicFilterElement[]>,
        onAddSuccess?: () => void,
        /** 적용 채널. 칸은 대화상자가 폼 밖에 그리고, 폼은 저장과 초기화에만 쓴다 */
        channelState: [ChannelValue, React.Dispatch<React.SetStateAction<ChannelValue>>],
        /** AI로 채운 필터가 있을 때. 수집/제외와 메모를 여기서 읽고 쓰고, 나머지 필터도 함께 추가한다 */
        drafts?: FilterDrafts,
        /** 이미 있는 필터를 고칠 때. 같은 id로 덮어쓰고 탭, 색 같은 나머지는 그대로 둔다 */
        edit?: CompositeFilterElement,
    }
) {
    const { globalSetting } = useGlobalSettingContext();
    const { addCompositeFilters, upsertCompositeFilter } = useFilterGroupContext();
    const { addAlert } = useAlertContext();
    const drafts = props.drafts?.on ? props.drafts : undefined;
    const [ownType, setOwnType] = React.useState<FilterType>('include');
    const [ownNote, setOwnNote] = useState('');
    const filterGroupType = drafts ? drafts.type : ownType;
    const setFilterGroupType = drafts ? drafts.setType : setOwnType;
    const filterGroupNote = drafts ? drafts.note : ownNote;
    const setFilterGroupNote = drafts ? drafts.setNote : setOwnNote;
    const [nameFilterAvail, setNameFilterAvail] = React.useState(false);
    // 고칠 필터를 열면 수집/제외(꺼짐 포함)와 메모를 그 필터 것으로
    useEffect(() => {
        if (!props.edit) return;
        setOwnType(props.edit.filterType);
        setOwnNote(props.edit.filterNote ?? '');
    }, [props.edit]);
    const [channel, setChannel] = props.channelState;
    // PROTOTYPE f: AI로 채운 필터는 추가 전에 문장으로 확인
    const variant = useSummaryVariant();
    const [confirm, confirmDialog] = useConfirm();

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
        if (props.edit) {
            const saved = upsertCompositeFilter({
                ...props.edit,
                filterType: filterGroupType,
                filterNote: filterGroupNote,
                filters: [...props.filterInputListRef.current],
                filterChannelId: channel.id,
                filterChannelName: channel.name,
                filterChannelImage: channel.image,
            }, { checkDuplicate: true });
            if (saved) props.onAddSuccess?.();
            return;
        }
        const current = { type: filterGroupType, rows: [...props.filterInputListRef.current], note: filterGroupNote, tabId: drafts?.tabId };
        const added = addCompositeFilters([current, ...(drafts?.others() ?? [])].map(d => ({
            filterType: d.type,
            id: nanoid(),
            filterNote: d.note ?? '',
            filters: d.rows,
            ...(d.tabId ? { tabId: d.tabId } : {}),
            platform: globalSetting.platform,
            filterChannelId: channel.id,
            filterChannelName: channel.name,
            filterChannelImage: channel.image,
        })));
        if (added) {
            resetFilterGroupInputList();
            setOwnNote('');
            setChannel(EMPTY_CHANNEL);
            addAlert({ serverity: 'success', message: t('alert.filter_added') });
            props.onAddSuccess?.();
        }
    }, [filterGroupType, filterGroupNote, globalSetting.platform, channel, props.onAddSuccess, drafts, props.edit]);

    const resetFilterGroupInputList = () => {
        props.setAfInputRow([]);
    }

    // 초기화 버튼 — 포함/제외, 목록, 메모, 채널까지 처음 상태로
    const resetAll = () => {
        resetFilterGroupInputList();
        setOwnType('include');
        setOwnNote('');
        props.drafts?.clear();
        setChannel(EMPTY_CHANNEL);
    }

    React.useEffect(() => {
        const rows = props.afInputRow;
        
        props.filterInputListRef.current = rows;

        setNameFilterAvail(rows.some(row => row.category === 'name'));
    }, [props.afInputRow]);

    // 플랫폼이 바뀔 때만 비운다. 처음 그릴 때 비우면 AI로 미리 채운 목록이 지워진다.
    const prevPlatform = React.useRef(globalSetting.platform);
    useEffect(() => {
        if (prevPlatform.current === globalSetting.platform) return;
        prevPlatform.current = globalSetting.platform;
        resetFilterGroupInputList();
    }, [globalSetting.platform]);

    return (
        <Card className={s.advancedCard}>
            {/* 동작을 먼저 정하고 그 아래에 대상 목록 — "제외 / 아래 목록을 모두 만족하는 채팅" 순서로 읽힌다 */}
            <div className={s.cardTop}>
                <div data-ai={drafts?.aiType ? '' : undefined}>
                    <FilterTypeSegmented value={filterGroupType} onChange={onFilterTypeChanged} block withSleep={!!props.edit} />
                </div>
            </div>
            <div className={s.cardContent}>
                {
                    props.afInputRow.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
                            {/* 요소끼리는 AND — 여러 개를 넣으면 "그중 하나"로 오해하기 쉬워 목록 위에 적는다 */}
                            <InlineSummary className={s.allMatch} on={!!drafts} type={filterGroupType} rows={props.afInputRow} channel={channel} fallback={t('filter_dialog.all_must_match')} />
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
                                            ai={drafts?.aiIds.has(input.id)}
                                            onTouch={drafts?.touch}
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
                    <div data-ai={drafts?.aiNote ? '' : undefined}><TextInput
                        value={filterGroupNote}
                        onChange={onFilterNoteChanged}
                    /></div>
                </Field>


                {/* primary CTA: 우측 하단에 명확하게 */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    {!props.edit && <Button onClick={resetAll} variant="text">
                        {t('common.reset')}
                    </Button>}
                    <Button
                        disabled={props.afInputRow.length === 0}
                        onClick={async () => {
                            if (variant === 'f' && drafts) {
                                const list = [{ type: filterGroupType, rows: [...props.filterInputListRef.current] }, ...drafts.others()];
                                const ok = await confirm({ title: list.length > 1 ? `필터 ${list.length}개를 추가합니다` : '필터를 추가합니다', message: confirmBody(list, channel), confirmLabel: '추가', cancelLabel: '돌아가기' });
                                if (!ok) return;
                            }
                            addFilter();
                        }}
                        variant="primary"
                    >
                        {props.edit ? t('common.save') : drafts && drafts.drafts.length > 1 ? t('common.add_filter_n', { count: drafts.drafts.length }) : t('common.add_filter')}
                    </Button>
                </div>
            </div>
            {confirmDialog}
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
    ai?: boolean
    onTouch?: (id: string) => void
}) {
    const {globalSetting} = useGlobalSettingContext();
    const adapter = getAdapter(globalSetting.platform);
    const { t } = useTranslation();
    const inputChanged = (event: React.ChangeEvent<HTMLInputElement>) => {
        const newValue = event.target.value;
        props.onTouch?.(props.value.id);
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
        props.onTouch?.(props.value.id);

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
        // AI로 채운 줄은 칸 테두리가 보라(AiDrafts.module.css)
        <div className={props.labeled ? undefined : s.unlabeled} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }} data-ai={props.ai ? '' : undefined} data-row-id={props.value.id}>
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
                                    onChange={v => { props.onTouch?.(props.value.id); props.setInputList(list => list.map(l => l.id === props.value.id ? { ...l, value: v } : l)); }} />
                            ) : props.value.category === 'name' ? (
                                <NicknameInput
                                    platform={globalSetting.platform}
                                    value={props.value}
                                    onChange={v => { props.onTouch?.(props.value.id); props.setInputList(list => list.map(l => l.id === props.value.id ? { ...l, ...v } : l)); }}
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
