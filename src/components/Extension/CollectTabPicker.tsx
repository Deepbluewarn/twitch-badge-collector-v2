import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CollectTab } from '@/filter/tabs';
import { TabDot, TabPickerList, tabName } from '../collect-tabs/CollectTabParts';

/** 호스트 요소가 나타날 때까지 찾는다(호스트 React가 다시 그리면 바뀔 수 있어 1초마다) */
function useHostElement(selector: string, enabled: boolean) {
    const [el, setEl] = useState<HTMLElement | null>(null);
    useEffect(() => {
        if (!enabled) { setEl(null); return; }
        const find = () => setEl(prev => {
            const next = document.querySelector<HTMLElement>(selector);
            return next === prev ? prev : next;
        });
        find();
        const t = window.setInterval(find, 1000);
        return () => window.clearInterval(t);
    }, [selector, enabled]);
    return el;
}

/** 막대 선의 굵기와 색, 그리고 뒤 배경색. 버튼 테두리를 선과 같게, 바탕은 선이 비치지 않게 */
function lineLook(handle: HTMLElement): { border?: string; bg?: string } {
    const line = handle.querySelector<HTMLElement>('#tbc-resize-handle');
    if (!line) return {};
    const cs = getComputedStyle(line);
    return { border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`, bg: backgroundOf(handle) };
}

function backgroundOf(start: HTMLElement): string | undefined {
    for (let el: HTMLElement | null = start; el; el = el.parentElement) {
        const c = getComputedStyle(el).backgroundColor;
        if (c && c !== 'transparent' && !c.startsWith('rgba(0, 0, 0, 0')) return c;
    }
    return undefined;
}

/**
 * 수집 창에서 바로 탭 고르기(일반 설정에서 켠 사람만, #53 영역 4).
 *  - 합치기 모드: 손잡이 막대 오른쪽 끝. 버튼 가운데를 막대 선에 맞추고 테두리는 선과 같게.
 *    목록은 수집 창 쪽으로 열린다. 버튼을 눌러도 막대 끌기가 시작되지 않게 막는다.
 *  - 팝오버 모드: 창 머리 줄 왼쪽(닫기는 오른쪽 그대로). 테두리는 팝오버 창 테두리 색.
 * 수집 창 위쪽은 치지직 미션 띠와 미니 영상 창이 덮고, 아래 구석은 최근 채팅을 가려 이 두 자리만 쓴다.
 */
export function CollectTabPicker({ type, tabs, value, onPick }: {
    type: string;
    tabs: CollectTab[];
    value: CollectTab;
    onPick: (id: string) => void;
}) {
    const floatHead = useHostElement('.tbcv2-float-head', true);
    const handle = useHostElement('#handle-container', !floatHead);
    useEffect(() => {
        if (handle && getComputedStyle(handle).position === 'static') handle.style.position = 'relative';
    }, [handle]);

    if (floatHead) {
        return createPortal(
            <div style={{ order: -1, marginRight: 'auto', display: 'flex', alignItems: 'center' }}>
                <Picker tabs={tabs} value={value} onPick={onPick} up={false} look={{ border: '2px solid var(--tbcv2-pop-border)', bg: 'transparent' }} />
            </div>, floatHead);
    }
    if (!handle) return null;
    // 손잡이 막대가 수집 창 아래에 있으면(수집 창이 위) 목록을 위로 연다
    const container = document.getElementById(`${type}-container`);
    const up = !!container && container.getBoundingClientRect().top < handle.getBoundingClientRect().top;
    const line = handle.querySelector<HTMLElement>('#tbc-resize-handle');
    return createPortal(
        <div style={{ position: 'absolute', right: 8, top: line ? line.offsetTop + 1 : '50%', transform: 'translateY(-50%)', zIndex: 12 }}
            onMouseDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
            <Picker tabs={tabs} value={value} onPick={onPick} up={up} right look={lineLook(handle)} />
        </div>, handle);
}

function Picker({ tabs, value, onPick, up, right, look }: {
    tabs: CollectTab[]; value: CollectTab; onPick: (id: string) => void; up: boolean; right?: boolean; look: { border?: string; bg?: string };
}) {
    const msg = (k: string) => browser.i18n.getMessage(k as any);
    const text = { defaultName: msg('collectTabDefault'), search: msg('collectTabSearch'), noMatch: msg('collectTabNoMatch') };
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const on = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('mousedown', on);
        return () => document.removeEventListener('mousedown', on);
    }, [open]);
    // 목록 바탕은 채팅 패널 배경, 글자는 그 위 글자색 — 호스트 테마(밝음, 어두움)를 따른다
    const panelBg = (ref.current && backgroundOf(ref.current)) ?? '#1f1f1f';
    return (
        <div ref={ref} style={{ position: 'relative', font: '600 12px/1.2 inherit', color: 'inherit' }}>
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label={msg('collectTab')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 22, padding: '0 9px', lineHeight: 1, border: look.border ?? '1px solid currentColor',
                    borderRadius: 999, cursor: 'pointer', background: look.bg ?? 'transparent', color: 'inherit', font: 'inherit', whiteSpace: 'nowrap', maxWidth: 160 }}>
                <TabDot tab={value} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{tabName(value, text.defaultName)}</span>
                <span style={{ fontSize: 9, lineHeight: 1 }} aria-hidden="true">{up ? '▲' : '▼'}</span>
            </button>
            {open && (
                <div style={{ position: 'absolute', [right ? 'right' : 'left']: 0, [up ? 'bottom' : 'top']: 28, width: 220, padding: 6, borderRadius: 8,
                    background: panelBg, color: 'inherit', boxShadow: '0 6px 20px rgba(0,0,0,.35)', border: '1px solid rgba(127,127,127,.3)', zIndex: 20 }}>
                    <TabPickerList tabs={tabs} value={value.id} text={text} maxHeight={260}
                        onPick={id => { onPick(id); setOpen(false); }} onClose={() => setOpen(false)} />
                </div>
            )}
        </div>
    );
}
