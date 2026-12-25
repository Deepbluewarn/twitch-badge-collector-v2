import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Field, TextInput } from '@/ui';
import type { CollectTab } from '@/filter/tabs';
import { DEFAULT_MARKER_COLOR, SWATCHES } from '../filter/FilterList';
import s from './TabEditDialog.module.css';

const COLORS = [DEFAULT_MARKER_COLOR, ...SWATCHES];

/**
 * 탭 추가, 이름과 색 바꾸기. 색은 정하지 않는 것이 기본이다 — 탭 색은 필터 색보다 앞서서,
 * 늘 있으면 필터 색이 보이지 않는다.
 * @param tab 고칠 탭. 없으면 새 탭
 * @param initialName 새 탭 이름 칸에 미리 넣을 값(AI로 만들기에서 말한 없는 탭)
 * @param intro 탭이 하나뿐인 사람에게 탭이 하는 일을 한 줄로 보인다
 */
export function TabEditDialog({ open, tab, initialName, intro, onClose, onSave }: {
    open: boolean;
    tab?: CollectTab;
    initialName?: string;
    intro?: boolean;
    onClose: () => void;
    onSave: (v: { name: string; color?: string }) => void;
}) {
    const { t } = useTranslation();
    const [name, setName] = useState('');
    const [color, setColor] = useState<string | undefined>();
    useEffect(() => {
        if (!open) return;
        setName(tab?.name ?? initialName ?? '');
        setColor(tab?.color);
    }, [open, tab, initialName]);
    // 처음부터 있던 탭은 이름이 비어 "기본"으로 보인다 — 비운 채로 둘 수 있다
    const canSave = !!name.trim() || (!!tab && !tab.name);
    const save = () => {
        if (!canSave) return;
        onSave({ name: name.trim(), ...(color ? { color } : {}) });
        onClose();
    };
    return (
        <Dialog open={open} onClose={onClose} width="xs" title={tab ? t('collect_tab.edit') : t('collect_tab.add')}
            actions={<>
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button variant="primary" disabled={!canSave} onClick={save}>{tab ? t('common.save') : t('collect_tab.add')}</Button>
            </>}>
            {intro && !tab && <p className={s.intro}>{t('collect_tab.intro')}</p>}
            <Field label={t('collect_tab.name')}>
                <TextInput value={name} maxLength={40} placeholder={tab && !tab.name ? t('collect_tab.default_name') : t('collect_tab.name_placeholder')}
                    onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); }} />
            </Field>
            <Field label={t('collect_tab.color')} className={s.colorField}>
                <div className={s.colors}>
                    <button type="button" className={`${s.swatch} ${s.none} ${color ? '' : s.current}`} onClick={() => setColor(undefined)}
                        aria-label={t('collect_tab.no_color')} title={t('collect_tab.no_color')} />
                    {COLORS.map(c => (
                        <button key={c} type="button" className={`${s.swatch} ${c === color ? s.current : ''}`} style={{ background: c }}
                            onClick={() => setColor(c)} aria-label={c} />
                    ))}
                </div>
            </Field>
        </Dialog>
    );
}
