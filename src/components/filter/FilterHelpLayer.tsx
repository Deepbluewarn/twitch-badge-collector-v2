/**
 * 필터 추가 창의 기능 설명 레이어. 제목 줄의 i 버튼으로 열고, 창 위에 번호를 띄운다. 번호를 누르면 그 자리만 밝아지고 설명이 하나 나온다.
 * 스스로 뜨지 않는다. 자리는 창 안의 data-help를 그때그때 재므로 기본, 고급 모드와 좁은 창에서도 맞는다.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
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
const PAD = 8, GAP = 10, MARK = 24;
type Boxes = Partial<Record<HelpId, Box>>;
/**
 * 번호 가운데. 이름표 첫 글자를 가리지 않게 자리 모서리 바깥쪽으로, 창 밖으로는 나가지 않게.
 * 좁은 창에서 스크롤에 가려진 칸은 다음 칸과 자리가 붙는다. 겹치면 오른쪽으로 민다
 */
function markSpots(boxes: Boxes) {
    const out: Partial<Record<HelpId, { left: number; top: number }>> = {};
    for (const { id } of HELP) {
        const b = boxes[id];
        if (!b) continue;
        const m = { left: Math.max(b.x - 3, MARK / 2 + 2), top: Math.max(b.y - 3, MARK / 2 + 2) };
        while (Object.values(out).some(o => Math.abs(o.left - m.left) < MARK && Math.abs(o.top - m.top) < MARK)) m.left += MARK + 4;
        out[id] = m;
    }
    return out;
}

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
    const [picked, setPicked] = useState<HelpId | null>(null);
    const [layout, setLayout] = useState<{ x: number; y: number; w: number; h: number; boxes: Boxes } | null>(null);
    const layer = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
    const maskId = useId(), cardId = useId();
    const closeRef = useRef(onClose);
    closeRef.current = onClose;

    const measure = useCallback(() => {
        const o = root.getBoundingClientRect();
        const boxes: Boxes = {};
        for (const { id } of HELP) { const el = target(root, id); if (el) boxes[id] = boxOf(root, el); }
        setLayout({ x: o.left, y: o.top, w: o.width, h: o.height, boxes });
    }, [root]);

    useLayoutEffect(measure, [measure]);
    useEffect(() => {
        window.addEventListener('resize', measure);
        root.addEventListener('scroll', measure, true);
        // 대화상자의 Esc(document)보다 먼저 받아 이 레이어만 닫는다
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopImmediatePropagation();
            closeRef.current();
        };
        window.addEventListener('keydown', onKey, true);
        // 열기 전에 초점이 있던 곳(i 버튼)으로 돌려준다
        const before = document.activeElement as HTMLElement | null;
        layer.current?.querySelector('button')?.focus();
        return () => {
            window.removeEventListener('resize', measure);
            root.removeEventListener('scroll', measure, true);
            window.removeEventListener('keydown', onKey, true);
            before?.focus();
        };
    }, [root, measure]);

    const pick = (id: HelpId) => {
        // 좁은 창에서 스크롤에 가려진 칸은 보이는 데로 옮긴 뒤 잰다
        target(root, id)?.scrollIntoView?.({ block: 'nearest' });
        measure();
        setPicked(p => p === id ? null : id);
    };

    // 설명 카드: 자리의 오른쪽, 왼쪽, 아래, 위 가운데 들어가면서 번호를 덮지 않는 곳에. 번호는 자리 왼쪽 위에 있어 아래와 위는 오른쪽 끝에 맞춘다
    useLayoutEffect(() => {
        const el = card.current, b = picked && layout?.boxes[picked];
        if (!el || !b || !layout) return;
        const { offsetWidth: w, offsetHeight: h } = el, fit = (v: number, max: number) => Math.max(Math.min(v, max - GAP), GAP);
        const at = (x: number, y: number) => ({ x: fit(x, layout.w - w), y: fit(y, layout.h - h) });
        const end = b.x + b.w - w;
        const places = [at(b.x + b.w + GAP, b.y), at(b.x - GAP - w, b.y + MARK / 2), at(end, b.y + b.h + GAP), at(end, b.y - GAP - h)];
        const hits = (p: { x: number; y: number }, o: Box) => p.x < o.x + o.w && p.x + w > o.x && p.y < o.y + o.h && p.y + h > o.y;
        const marks = Object.values(markSpots(layout.boxes)).map(m => ({ x: m.left - MARK / 2, y: m.top - MARK / 2, w: MARK, h: MARK }));
        const clear = places.filter(p => !hits(p, b));
        const p = clear.find(p => !marks.some(m => hits(p, m))) ?? clear[0] ?? places[2];
        el.style.left = `${p.x}px`;
        el.style.top = `${p.y}px`;
    }, [picked, layout]);

    if (!layout) return null;
    const shown = HELP.filter(h => layout.boxes[h.id]);
    const spots = markSpots(layout.boxes);
    const hole = picked && layout.boxes[picked];
    const title = (h: { title: string[] }) => h.title.map(k => t(k)).join(', ');
    const current = shown.findIndex(h => h.id === picked);
    return createPortal(
        <div ref={layer} className={s.layer} role="group" aria-label={t('filter_help.button')}
            style={{ left: layout.x, top: layout.y, width: layout.w, height: layout.h }} onClick={e => { if (!(e.target as Element).closest('button, [data-card]')) onClose(); }}>
            <svg className={s.shade} width={layout.w} height={layout.h} aria-hidden="true">
                <mask id={maskId}>
                    <rect width="100%" height="100%" fill="#fff" />
                    {hole && <rect x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx={10} />}
                </mask>
                <rect width="100%" height="100%" mask={`url(#${maskId})`} />
            </svg>
            {shown.map((h, i) => {
                return (
                    <button key={h.id} type="button" className={s.mark} aria-pressed={picked === h.id} aria-describedby={picked === h.id ? cardId : undefined}
                        aria-label={`${i + 1}. ${title(h)}`} style={spots[h.id]} onClick={() => pick(h.id)}>
                        {i + 1}
                    </button>
                );
            })}
            {current >= 0 && (
                <div ref={card} id={cardId} className={s.card} role="status" data-card>
                    <div className={s.title}>{title(shown[current])}</div>
                    <p className={s.text}>{t(`filter_help.${shown[current].id}`)}</p>
                </div>
            )}
        </div>,
        document.body,
    );
}
