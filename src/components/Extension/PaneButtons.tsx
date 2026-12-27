import { uiMessage } from '@/utils/extension-api';

/** 위로 스크롤한 동안 마우스를 올리면 보이는 "맨 아래로" */
export function JumpToBottomButton({ onClick, visible, bottom, colors }: {
    onClick: () => void; visible: boolean; bottom: number; colors: { bg: string; fg: string };
}) {
    return (
        <button
            type="button"
            className="tbcv2-jump"
            onClick={onClick}
            aria-label={uiMessage('scrollToBottom')}
            style={{ bottom, background: colors.bg, color: colors.fg, opacity: visible ? 1 : 0, pointerEvents: visible ? 'auto' : 'none' }}
        >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" fill="currentColor" /></svg>
        </button>
    );
}

/** 캡처 모드의 하단 막대. 채팅 배치는 그대로 두고 위에 겹친다 */
export function CaptureBar({ total, selected, capturing, onCancel, onSelectAll, onCapture }: {
    total: number; selected: number; capturing: boolean;
    onCancel: () => void; onSelectAll: () => void; onCapture: () => void;
}) {
    return (
        <div className="tbcv2-capture-bar">
            <button type="button" className="tbcv2-capture-btn" onClick={onCancel} disabled={capturing}>{uiMessage('cancel')}</button>
            <button type="button" className="tbcv2-capture-btn" onClick={onSelectAll} disabled={capturing || total === 0}>
                {uiMessage(total > 0 && selected === total ? 'deselectAll' : 'selectAll')}
            </button>
            <span className="tbcv2-capture-count">{uiMessage('selectedCount', [String(selected)])}</span>
            <button type="button" className="tbcv2-capture-btn primary" onClick={onCapture} disabled={selected === 0 || capturing}>
                {uiMessage(capturing ? 'capturing' : 'downloadPng')}
            </button>
        </div>
    );
}
