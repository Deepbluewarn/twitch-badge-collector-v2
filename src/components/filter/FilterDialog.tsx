import React from 'react';
import { useTranslation } from 'react-i18next';
import { FilterCategory, AtomicFilterElement, CompositeFilterElement, FilterType } from '@/interfaces/filter';
import { Button, Card, Dialog, Field, Select, Stack, TextArea, TextInput } from '@/ui';
import BadgeList from './BadgeList';
import { ChannelInput } from './ChannelInput';
import { NicknameInput } from './NicknameInput';
import { useGlobalSettingContext } from '../../context/GlobalSetting';
import { defaultAtomicFilter } from '@/utils/utils-common';
import { getAdapter, getBadgeSrcSet } from '@/platform';
import { KindValueInput, kindValues } from './KindInput';

// 모달 타입 정의
export type DialogType = 'filter' | 'channel' | 'note' | null;
export type DialogMode = 'edit' | 'add' | null;

interface FilterDialogProps {
    open: boolean;
    onClose: () => void;
    type: DialogType;
    selectedFilterList?: CompositeFilterElement;
    filterId?: string; // type === 'filter' 일때 ArrayFilter 내 Filter 특정하기 위함. 
    mode?: DialogMode;
    onSave: (type: DialogType, updatedData: CompositeFilterElement | undefined) => void;
}

// 하위 필터 배열을 건드릴 필요 없는 타입을 상수 배열로 관리
const NON_SUBFILTER_TYPES: DialogType[] = ['channel', 'note'];

export default function FilterDialog(props: FilterDialogProps) {
    const {
        open,
        onClose,
        type,
        selectedFilterList,
        filterId,
        mode = 'edit',
        onSave
    } = props;
    const { globalSetting } = useGlobalSettingContext();
    const adapter = getAdapter(globalSetting.platform);
    const { t } = useTranslation();

    // 새 필터 추가를 위한 기본 필터 객체 생성
    const _defaultAtomicFilter = defaultAtomicFilter();
    // 편집 중인 데이터 상태
    const [filterGroupList, setFilterGroupList] = React.useState<CompositeFilterElement | undefined>(selectedFilterList);
    const [filterGroup, setFilterGroup] = React.useState<AtomicFilterElement | undefined>();

    // 모달이 열릴 때마다 편집 데이터 초기화
    React.useEffect(() => {
        if (mode === 'edit') {
            setFilterGroupList(selectedFilterList);
            setFilterGroup(type === 'filter' ? selectedFilterList?.filters.find(f => f.id === filterId) : undefined);
        } else if (mode === 'add') {
            setFilterGroupList(selectedFilterList);
            setFilterGroup(type === 'filter' ? _defaultAtomicFilter : undefined);
        }
    }, [selectedFilterList, filterId, type, mode]);

    // 저장 핸들러
    const handleSave = (_filterGroupList?: CompositeFilterElement) => {
        let saveData: CompositeFilterElement | undefined = _filterGroupList ?? filterGroupList;

        if (mode === 'add' && filterGroup && filterGroupList && !NON_SUBFILTER_TYPES.includes(type)) {
            const _afList: CompositeFilterElement = { ...filterGroupList };
            _afList.filters = [..._afList.filters, filterGroup];
            saveData = _afList;
        }
        onSave(type, saveData);
        onClose();
    };


    // 상위 필터(리스트) 속성 변경
    const handleListObjectChange = (updates: Partial<CompositeFilterElement>) => {
        setFilterGroupList(afList => {
            if (!afList) return afList;
            return {
                ...afList,
                ...updates
            };
        });
    };

    // 하위 필터(필터) 속성 변경
    const handleFilterObjectChange = (updates: Partial<AtomicFilterElement>, filterId: string) => {
        setFilterGroupList(afList => {
            if (!afList) return afList;
            return {
                ...afList,
                filters: afList.filters.map(filter =>
                    filter.id === filterId
                        ? { ...filter, ...updates }
                        : filter
                )
            };
        });

        setFilterGroup(current =>
            current ? { ...current, ...updates } : current
        );
    };

    // 타입에 따른 다이얼로그 타이틀
    const getDialogTitle = () => {
        switch (type) {
            case 'filter': return t(mode === 'add' ? 'filter_dialog.add_filter' : 'filter_dialog.edit_filter');
            case 'channel': return t(mode === 'add' ? 'filter_dialog.add_channel' : 'filter_dialog.edit_channel');
            case 'note': return t(mode === 'add' ? 'filter_dialog.add_note' : 'filter_dialog.edit_note');
            default: return t('common.edit');
        }
    };

    // 각 타입별 컨텐츠 렌더링
    const renderContent = () => {
        switch (type) {
            case 'filter':
                return renderFilterContent();
            case 'channel':
                return renderChannelContent();
            case 'note':
                return renderNoteContent();
            default:
                return <div>{t('filter_dialog.nothing_selected')}</div>;
        }
    };

    // 필터 수정/추가 폼
    const renderFilterContent = () => {
        if (!filterGroup) return null;

        const BadgeImage = () => {
            if (filterGroup.category !== 'badge') return null;
            return (
                <Card style={{ minWidth: 120, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {filterGroup.value && (
                        <img
                            style={{ width: '18px', height: '18px' }}
                            src={adapter.getBadgeImageUrl(filterGroup.value, '1x')}
                            srcSet={getBadgeSrcSet(adapter, filterGroup.value)}
                        />
                    )}
                </Card>
            );
        };

        return (
            <Stack gap={16}>
                <Field label={t('common.category')}>
                    <Select<FilterCategory>
                        value={filterGroup.category}
                        onChange={(category) => {
                            setFilterGroup(filter => {
                                if (!filter) return filter;
                                return {
                                    ...defaultAtomicFilter(filter.id, filter.category, filter.type),
                                }
                            });
                            // 고른 사람은 닉네임 조건에만 붙는다. 채팅 종류는 글자 대신 첫 종류로
                            handleFilterObjectChange({ category, userId: undefined, userImage: undefined,
                                ...(category === 'kind' ? { value: kindValues(globalSetting.platform)[0] } : {}) }, filterId!);
                        }}
                        options={[
                            { value: 'name', label: t('common.nickname') },
                            { value: 'keyword', label: t('common.keyword') },
                            { value: 'badge', label: t('common.badge') },
                            { value: 'kind', label: t('filter.type.kind') },
                        ]}
                    />
                </Field>
                <Stack dir="row" gap={16} align="flex-end">
                    <BadgeImage />
                    {
                        filterGroup.category === 'badge' ? (
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <Field label={t('common.badge_name')}>
                                    <TextInput
                                        value={filterGroup.badgeName || ''}
                                        onChange={e => {
                                            handleFilterObjectChange({ badgeName: e.target.value }, filterId!);
                                        }}
                                    />
                                </Field>
                            </div>
                        ) : filterGroup.category === 'kind' ? (
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <Field label={t('common.content')}>
                                    <KindValueInput platform={globalSetting.platform} value={filterGroup.value}
                                        onChange={value => handleFilterObjectChange({ value }, filterId!)} />
                                </Field>
                            </div>
                        ) : filterGroup.category === 'name' ? (
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <Field label={t('common.content')}>
                                    <NicknameInput platform={globalSetting.platform} value={filterGroup}
                                        onChange={v => handleFilterObjectChange(v, filterId!)} />
                                </Field>
                            </div>
                        ) : (
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <Field label={t('common.content')}>
                                    <TextInput
                                        value={filterGroup.value || ''}
                                        onChange={e => {
                                            handleFilterObjectChange({ value: e.target.value }, filterId!);
                                        }}
                                        placeholder={t('filter.keyword_placeholder')}
                                    />
                                </Field>
                            </div>
                        )
                    }

                    {/* 필터 조건 선택 추가 */}
                    <Field label={t('common.condition')}>
                        <Select<FilterType>
                            value={filterGroup.type || 'include'}
                            onChange={(type) => {
                                handleFilterObjectChange({ type }, filterId!);
                            }}
                            options={[
                                { value: 'include', label: t('filter.category.include') },
                                { value: 'exclude', label: t('filter.category.exclude') },
                                // 조건 하나가 꺼지면 필터 전체가 아무 채팅에도 걸리지 않는다. 예전에 그렇게 저장된 조건을 열 때만 보인다.
                                ...(filterGroup.type === 'sleep' ? [{ value: 'sleep' as const, label: t('filter.category.sleep') }] : []),
                            ]}
                        />
                    </Field>
                </Stack>

                {filterGroup.category === 'badge' && (
                    <div style={{ height: 420, display: 'flex', flexDirection: 'column' }}>
                        <BadgeList
                            onBadgeSelect={(selectedBadge) => {
                                const badgeUUID = adapter.getBadgeIdentity(selectedBadge.badgeImage.badge_img_url_1x);

                                const _badgeFilter: AtomicFilterElement = {
                                    badgeName: selectedBadge.badgeName,
                                    category: 'badge',
                                    id: selectedBadge.id,
                                    type: selectedBadge.filterType,
                                    value: badgeUUID,
                                }
                                handleFilterObjectChange(_badgeFilter, filterId!);
                            }}
                        />
                    </div>
                )}
            </Stack>
        );
    };

    // 채널 수정 폼
    const renderChannelContent = () => {
        if (!filterGroupList) return;

        return (
            <ChannelInput platform={globalSetting.platform}
                value={{ id: filterGroupList.filterChannelId || '', name: filterGroupList.filterChannelName || '', image: filterGroupList.filterChannelImage }}
                onChange={c => handleListObjectChange({ filterChannelId: c.id, filterChannelName: c.name, filterChannelImage: c.image })} />
        );
    };

    // 비고 수정 폼
    const renderNoteContent = () => {
        if (!filterGroupList) return;

        return (
            <Field label={t('common.note')}>
                <TextArea
                    value={filterGroupList.filterNote || ''}
                    onChange={e => {
                        handleListObjectChange({ filterNote: e.target.value });
                    }}
                    rows={4}
                />
            </Field>
        );
    };

    const saveDisabled = type === 'channel' && !filterGroupList?.filterChannelId?.trim();

    return (
        <Dialog
            open={open}
            onClose={onClose}
            title={getDialogTitle()}
            // 배지 조건만 배지 목록 때문에 넓게. 이름·키워드 조건은 좁게, 채널·메모는 더 좁게.
            width={type === 'filter' ? (filterGroup?.category === 'badge' ? 'lg' : 'sm') : 'xs'}
            actions={<>
                <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
                <Button variant="primary" disabled={saveDisabled} onClick={() => handleSave()}>
                    {
                        mode === 'edit' ? t('common.save') : t('common.add')
                    }
                </Button>
            </>}
        >
            {renderContent()}
        </Dialog>
    );
}
