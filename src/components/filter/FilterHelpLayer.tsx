/**
 * 필터 추가 창의 기능 설명. 제목 줄의 버튼으로 열고, 한 자리씩 밝히며 이전, 다음으로 넘어간다. 스스로 뜨지 않는다.
 * 자리는 창 안의 data-help를 그때그때 재므로 기본, 고급 모드와 좁은 창에서도 맞는다.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Button, IconButton } from '@/ui';
import s from './FilterHelpLayer.module.css';

type HelpId = 'type' | 'value' | 'channel' | 'badge' | 'advanced';
const HELP: { id: HelpId; title: string[] }[] = [
    { id: 'type', title: ['filter.action.include', 'filter.action.exclude'] },
    { id: 'value', title: ['common.category', 'common.value'] },
    { id: 'channel', title: ['common.channel_only'] },
    { id: 'badge', title: ['setting.filter.select_badges'] },
    { id: 'advanced', title: ['setting.filter_mode.advanced'] },
];

interface Box { x: number; y: number; w: number; h: number }
const PAD = 8, GAP = 10;
const target = (root: Element, id: HelpId) => root.querySelector<HTMLElement>(`[data-help="${id}"]`);

/** 창 왼쪽 위를 원점으로 한 자리. 안쪽 여백은 빼고, 스크롤에 가려진 만큼 자른다 */
function boxOf(root: Element, el: HTMLElement): Box {
    const o = root.getBoundingClientRect(), r = el.getBoundingClientRect(), c = getComputedStyle(el);
    const px = (v: string) => parseFloat(v) || 0;
    let left = r.left + px(c.paddingLeft) - PAD, right = r.right - px(c.paddingRight) + PAD;
    let top = r.top + px(c.paddingTop) - PAD, bottom = r.bottom - px(c.paddingBottom) + PAD;
    for (let p = el.parentElement; p; p = p.parentElement) {
        if (p !== root && getComputedStyle(p).overflowY === 'visible') continue;
        const b = p.getBoundingClientRect();
        left = Math.max(left, b.left); right = Math.min(right, b.right);
        top = Math.min(Math.max(top, b.top), b.bottom); bottom = Math.max(Math.min(bottom, b.bottom), top);
        if (p === root) break;
    }
    return { x: left - o.left, y: top - o.top, w: Math.max(right - left, 0), h: bottom - top };
}

export function FilterHelpLayer({ root, onClose }: { root: Element; onClose: () => void }) {
    const { t } = useTranslation();
    // 창에 있는 자리만 안내한다
    const [steps] = useState(() => HELP.filter(h => target(root, h.id)));
    const [step, setStep] = useState(0);
    const [layout, setLayout] = useState<{ x: number; y: number; w: number; h: number; hole: Box } | null>(null);
    const card = useRef<HTMLDivElement>(null), next = useRef<HTMLButtonElement>(null);
    const maskId = useId();
    const id = steps[step]?.id;
    const last = step === steps.length - 1;

    const go = (to: number) => {
        if (to >= steps.length) onClose();
        else if (to >= 0) setStep(to);
        // 첫 단계로 돌아오면 이전 버튼이 꺼져 초점을 잃는다
        if (to === 0) next.current?.focus();
    };
    const act = useRef({ go, onClose, step });
    act.current = { go, onClose, step };

    const measure = useCallback(() => {
        const el = id && target(root, id);
        if (!el) return;
        const o = root.getBoundingClientRect();
        setLayout({ x: o.left, y: o.top, w: o.width, h: o.height, hole: boxOf(root, el) });
    }, [root, id]);

    useLayoutEffect(() => {
        // 좁은 창에서 스크롤에 가려진 칸은 보이는 데로 옮긴 뒤 잰다
        if (id) target(root, id)?.scrollIntoView?.({ block: 'nearest' });
        measure();
        window.addEventListener('resize', measure);
        root.addEventListener('scroll', measure, true);
        return () => {
            window.removeEventListener('resize', measure);
            root.removeEventListener('scroll', measure, true);
        };
    }, [root, id, measure]);

    useEffect(() => {
        // 대화상자의 Esc(document)보다 먼저 받아 설명만 닫는다
        const onKey = (e: KeyboardEvent) => {
            const { go, onClose, step } = act.current;
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowLeft') go(step - 1);
            // 마지막에서 오른쪽 화살표로 닫히지는 않게
            else if (e.key === 'ArrowRight') { if (step < steps.length - 1) go(step + 1); }
            else return;
            e.preventDefault();
            e.stopImmediatePropagation();
        };
        window.addEventListener('keydown', onKey, true);
        // 열기 전에 초점이 있던 곳(기능 설명 버튼)으로 돌려준다
        const before = document.activeElement as HTMLElement | null;
        return () => {
            window.removeEventListener('keydown', onKey, true);
            before?.focus();
        };
    }, [steps]);
    // 자리를 잰 뒤에야 버튼이 그려진다
    const ready = !!layout;
    useEffect(() => { if (ready) next.current?.focus(); }, [ready]);

    // 설명 카드: 자리의 오른쪽, 왼쪽, 아래, 위 가운데 자리를 덮지 않는 곳에
    useLayoutEffect(() => {
        const el = card.current;
        if (!el || !layout) return;
        const { hole: b } = layout;
        const { offsetWidth: w, offsetHeight: h } = el, fit = (v: number, max: number) => Math.max(Math.min(v, max - GAP), GAP);
        const at = (x: number, y: number) => ({ x: fit(x, layout.w - w), y: fit(y, layout.h - h) });
        const places = [at(b.x + b.w + GAP, b.y), at(b.x - GAP - w, b.y), at(b.x, b.y + b.h + GAP), at(b.x, b.y - GAP - h)];
        const p = places.find(p => p.x >= b.x + b.w || p.x + w <= b.x || p.y >= b.y + b.h || p.y + h <= b.y) ?? places[2];
        el.style.left = `${p.x}px`;
        el.style.top = `${p.y}px`;
    }, [layout]);

    if (!layout) return null;
    const { hole } = layout;
    return createPortal(
        <div className={s.layer} role="group" aria-label={t('filter_help.button')}
            style={{ left: layout.x, top: layout.y, width: layout.w, height: layout.h }} onClick={e => { if (!(e.target as Element).closest('[data-card]')) onClose(); }}>
            <svg className={s.shade} width={layout.w} height={layout.h} aria-hidden="true">
                <mask id={maskId}>
                    <rect width="100%" height="100%" fill="#fff" />
                    <rect x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx={10} />
                </mask>
                <rect width="100%" height="100%" mask={`url(#${maskId})`} />
            </svg>
            <div ref={card} className={s.card} data-card>
                <div className={s.head}>
                    <span className={s.title}>{steps[step].title.map(k => t(k)).join(', ')}</span>
                    <IconButton icon="close" size="sm" label={t('common.close')} onClick={onClose} />
                </div>
                <p className={s.text} role="status">{t(`filter_help.${steps[step].id}`)}</p>
                <div className={s.foot}>
                    <span className={s.count}>{step + 1} / {steps.length}</span>
                    <Button size="sm" disabled={step === 0} onClick={() => go(step - 1)}>{t('filter_help.prev')}</Button>
                    <Button ref={next} size="sm" variant="primary" onClick={() => go(step + 1)}>{t(last ? 'filter_help.done' : 'filter_help.next')}</Button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
