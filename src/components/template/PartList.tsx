import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, IconButton } from '@/ui';
import type { PartStyle, TemplateStyle } from '@/render/chzzk-style';
import { arrangeOf, movePiece, type Piece, type TemplateLook } from '@/render/chzzk-templates';
import { partModified, type LookChange, type Part } from './StyleParts';
import s from '../TemplateSetting.module.css';

/** 채팅 요소 중 순서가 없는 것. 순서가 있는 것(시각, 배지, 닉네임, 본문)은 지금 순서대로 그 위에 둔다 */
const UNORDERED = ['emoji', 'bubble'] as const;

/**
 * 부분 목록. 누르면 옆에 그 부분 설정이 나온다. 눈 버튼으로 숨기고, 끌어서 순서를 바꾼다
 * (키보드로는 부분 설정의 '순서' 줄로 바꾼다).
 */
export function PartList({ part, onPick, style, look, chatTime, setPartStyle, setLook, setChatTime }: {
    part: Part;
    onPick: (p: Part) => void;
    style: TemplateStyle;
    look: TemplateLook | null;
    chatTime: boolean;
    setPartStyle: (p: Part, change: PartStyle) => void;
    setLook: (change: LookChange) => void;
    setChatTime: (on: boolean) => void;
}) {
    const { t } = useTranslation();
    const [drag, setDrag] = useState<Piece | null>(null);
    const arrange = arrangeOf(look ?? {});
    const drop = (to: Piece) => {
        if (drag && drag !== to) setLook({ arrange: movePiece(arrange, drag, arrange.seq.indexOf(drag) > arrange.seq.indexOf(to) ? 'before' : 'after', to) });
        setDrag(null);
    };
    /** 숨길 수 있는 부분이면 [보이는지, 바꾸기] */
    const visibility = (p: Part): [boolean, (on: boolean) => void] | null => {
        if (p === 'time') return [chatTime, setChatTime];
        if (p === 'hidden') return [style.hidden.mode !== 'hide', on => setPartStyle('hidden', { mode: on ? 'dim' : 'hide' })];
        if (p === 'badge') return [style.badge.hide !== true && look?.badges !== false, on => {
            setPartStyle('badge', { hide: !on });
            // 배지 없는 예전 템플릿이면 배지 있는 템플릿으로 되돌려야 보인다
            if (on && look?.badges === false) setLook({ badges: true });
        }];
        if (p === 'nick' || p === 'emoji' || p === 'card') return [style[p].hide !== true, on => setPartStyle(p, { hide: !on })];
        return null;
    };
    const row = (p: Part, piece?: Piece) => {
        const seen = visibility(p);
        const name = t(`template.parts.${p}`);
        return (
            <div key={p} className={s.part} data-on={part === p || undefined} data-off={(seen && !seen[0]) || undefined} data-drag={(piece && drag === piece) || undefined}
                draggable={!!piece} onDragEnd={() => setDrag(null)}
                {...(piece && {
                    onDragStart: () => setDrag(piece),
                    onDragOver: (e: React.DragEvent) => { if (drag) e.preventDefault(); },
                    onDrop: () => drop(piece),
                })}>
                {piece ? <Icon name="drag_indicator" size={16} /> : <span className={s.partGap} />}
                <button type="button" className={s.partName} aria-pressed={part === p} onClick={() => onPick(p)}>
                    {name}{partModified(p, style, look) && <span className={s.partDot} aria-hidden="true" />}
                </button>
                {seen && <IconButton size="sm" icon={seen[0] ? 'visibility' : 'visibility_off'} aria-pressed={seen[0]}
                    label={`${name} ${t('template.badges_show')}`} onClick={() => seen[1](!seen[0])} />}
            </div>
        );
    };
    return (
        <div className={s.partList}>
            <h3>{t('template.groups.whole')}</h3>
            {row('window')}{row('line')}
            <h3>{t('template.groups.element')}</h3>
            {arrange.seq.map(p => row(p, p))}{UNORDERED.map(p => row(p))}
            <h3>{t('template.groups.special')}</h3>
            {row('card')}{row('hidden')}
        </div>
    );
}
