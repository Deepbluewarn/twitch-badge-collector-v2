import { useTranslation } from 'react-i18next';
import { Field, Segmented, Select } from '@/ui';
import {
    FilterCategory,
    FilterType
} from "../../interfaces/filter";
import s from './FilterAddDialog.module.css';

export type FilterSelectorType = 'category' | 'type';

type SelectorProps<T> = {
    value: T;
    onChange: (value: T) => void;
};

export function FilterTypeSelector({ value, onChange }: SelectorProps<FilterType>) {
    const { t } = useTranslation();

    return (
        <Field label={t('common.condition')}>
            <Select<FilterType>
                value={value}
                onChange={onChange}
                style={{ minWidth: 96 }}
                options={[
                    { value: 'include', label: t('filter.category.include') },
                    { value: 'exclude', label: t('filter.category.exclude') },
                ]}
            />
        </Field>
    )
}

export function FilterCategorySelector({ value, onChange }: SelectorProps<FilterCategory>) {
    const { t } = useTranslation();

    return (
        <Field label={t('common.category')}>
            <Select<FilterCategory>
                className="filter-category"
                value={value}
                onChange={onChange}
                style={{ minWidth: 104 }}
                options={[
                    { value: 'name', label: t('common.nickname') },
                    { value: 'keyword', label: t('common.keyword') },
                    { value: 'kind', label: t('filter.type.kind') },
                ]}
            />
        </Field>
    )
}

/** 고급 모드: 닉네임 요소는 하나만. 다른 줄에 이미 닉네임이 있으면 닉네임 항목을 비활성으로. */
export function AdvancedFilterCategorySelector({ value, onChange, nameFilterAvail }: SelectorProps<FilterCategory> & {
    nameFilterAvail?: boolean;
}) {
    const { t } = useTranslation();
    const options: { value: FilterCategory; label: string; disabled?: boolean }[] = [
        { value: 'name', label: t('common.nickname'), disabled: nameFilterAvail && value !== 'name' },
        { value: 'keyword', label: t('common.keyword') },
        { value: 'kind', label: t('filter.type.kind') },
    ];

    return (
        <Field label={t('common.category')}>
            <Select<FilterCategory>
                className="filter-category"
                value={value}
                onChange={onChange}
                style={{ minWidth: 104 }}
                options={options}
            />
        </Field>
    )
}

/** 포함 / 제외 토글 묶음 (필터 추가) — 고른 칸은 상태 색. 꺼짐은 목록에서 켜고 끄므로 추가할 때는 고르지 않는다. */
/** withSleep: 이미 있는 필터를 고칠 때. 목록의 수집, 제외, 꺼짐 표시와 같은 세 칸 */
export function FilterTypeSegmented({ value, onChange, block, withSleep }: SelectorProps<FilterType> & { block?: boolean; withSleep?: boolean }) {
    const { t } = useTranslation();
    const seg = (
        <Segmented<FilterType>
            className={block ? `${s.typeSeg} ${s.typeSegBlock}` : s.typeSeg}
            label={t('common.condition')}
            value={value}
            onChange={onChange}
            options={[
                { value: 'include', icon: 'check', label: t('filter.action.include') },
                { value: 'exclude', icon: 'block', label: t('filter.action.exclude') },
                ...(withSleep ? [{ value: 'sleep' as const, icon: 'pause', label: t('filter.category.sleep') }] : []),
            ]}
        />
    );
    // 카드 맨 위에 폭 가득 놓을 때는 이름표 없이 — 바로 아래 문장과 목록이 뜻을 설명한다
    return block ? seg : <Field label={t('common.condition')}>{seg}</Field>;
}
