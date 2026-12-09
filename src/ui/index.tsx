/**
 * 확장 UI 부품 — MUI 대신. docs/design-system.md "컴포넌트".
 * 팝업·설정 페이지 전용 (콘텐츠 스크립트는 호스트 테마를 따르므로 쓰지 않는다).
 * 페이지 진입점에서 './base.css'를 불러오고 useDocumentTheme으로 <html data-theme>을 맞춘다.
 */
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as RadixSelect from '@radix-ui/react-select';
import s from './ui.module.css';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ── 아이콘 ───────────────────────────
/** Material Icons Round 글꼴의 아이콘 이름 (https://fonts.google.com/icons). */
export function Icon({ name, size, className, style }: { name: string; size?: number; className?: string; style?: React.CSSProperties }) {
    return <span className={cx('material-icons-round', s.icon, className)} aria-hidden="true" style={{ ...(size ? { fontSize: size } : {}), ...style }}>{name}</span>;
}

// ── 버튼 ───────────────────────────
type ButtonVariant = 'primary' | 'secondary' | 'text' | 'danger';
/** icon: Material 아이콘 이름, 또는 브랜드 아이콘처럼 글꼴에 없는 것은 요소 그대로. */
type ButtonOwn = { variant?: ButtonVariant; size?: 'md' | 'sm'; icon?: string | React.ReactElement; block?: boolean };
const iconOf = (icon: ButtonOwn['icon']) => typeof icon === 'string' ? <Icon name={icon} /> : icon;

export function Button({ variant = 'secondary', size = 'md', icon, block, className, children, type = 'button', ...rest }:
    ButtonOwn & React.ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button type={type} className={cx(s.btn, variant !== 'secondary' && s[variant], size === 'sm' && s.sm, block && s.block, className)} {...rest}>
            {icon && iconOf(icon)}
            {children != null && children !== false && <span className={s.label}>{children}</span>}
        </button>
    );
}

/** 링크처럼 이동하는 버튼 (a 요소). */
export function LinkButton({ variant = 'secondary', size = 'md', icon, block, className, children, ...rest }:
    ButtonOwn & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
    return (
        <a className={cx(s.btn, variant !== 'secondary' && s[variant], size === 'sm' && s.sm, block && s.block, className)} {...rest}>
            {icon && iconOf(icon)}
            {children != null && children !== false && <span className={s.label}>{children}</span>}
        </a>
    );
}

/** 파일 고르기처럼 label로 감싸야 하는 버튼. */
export function LabelButton({ variant = 'secondary', size = 'md', icon, className, children, ...rest }:
    ButtonOwn & React.LabelHTMLAttributes<HTMLLabelElement>) {
    return (
        <label className={cx(s.btn, variant !== 'secondary' && s[variant], size === 'sm' && s.sm, className)} {...rest}>
            {icon && iconOf(icon)}
            {children != null && children !== false && <span className={s.label}>{children}</span>}
        </label>
    );
}

export function IconButton({ icon, label, size = 'md', className, type = 'button', ...rest }:
    { icon: string; label: string; size?: 'md' | 'sm' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button type={type} className={cx(s.iconBtn, size === 'sm' && s.sm, className)} aria-label={label} {...rest}>
            <Icon name={icon} />
        </button>
    );
}

// ── 토글 묶음 ───────────────────────────
export interface SegmentedOption<T extends string> { value: T; label: React.ReactNode; icon?: string; title?: string }

export function Segmented<T extends string>({ value, options, onChange, size = 'md', label, className }: {
    value: T | null;
    options: SegmentedOption<T>[];
    onChange: (v: T) => void;
    size?: 'md' | 'sm';
    label?: string;
    className?: string;
}) {
    return (
        <div className={cx(s.seg, size === 'sm' && s.sm, className)} role="group" aria-label={label}>
            {options.map(o => (
                <button key={o.value} type="button" aria-pressed={value === o.value} title={o.title} onClick={() => onChange(o.value)}>
                    {o.icon && <Icon name={o.icon} />}
                    {o.label}
                </button>
            ))}
        </div>
    );
}

// ── 스위치 ───────────────────────────
export function Switch({ checked, onChange, label, disabled, className }: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    /** 있으면 스위치 옆에 글자로 보인다. 없으면 aria-label로만. */
    label?: React.ReactNode;
    disabled?: boolean;
    className?: string;
}) {
    const btn = (
        <button type="button" role="switch" aria-checked={checked} disabled={disabled}
            aria-label={typeof label === 'string' ? label : undefined}
            className={cx(s.switch, !label && className)} onClick={() => onChange(!checked)} />
    );
    if (!label) return btn;
    return <label className={cx(s.switchLabel, className)}>{btn}<span>{label}</span></label>;
}

// ── 입력 ───────────────────────────
/** hint: 이름표 오른쪽에 붙는 짧은 한 줄 (넘치면 말줄임) */
export function Field({ label, hint, children, className, htmlFor, style }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string; htmlFor?: string; style?: React.CSSProperties }) {
    const labelEl = <label className={s.fieldLabel} htmlFor={htmlFor}>{label}</label>;
    return (
        <div className={cx(s.field, className)} style={style}>
            {hint ? <div className={s.fieldHead}>{labelEl}<span className={s.fieldHint}>{hint}</span></div> : labelEl}
            {children}
        </div>
    );
}

export const TextInput = React.forwardRef<HTMLInputElement, { size?: 'md' | 'sm'; lead?: string; trail?: React.ReactNode } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'>>(
    function TextInput({ size = 'md', lead, trail, className, ...rest }, ref) {
        const input = <input ref={ref} className={cx(s.input, size === 'sm' && s.sm, !!lead && s.withLead, !!trail && s.withTrail, className)} {...rest} />;
        if (!lead && !trail) return input;
        return (
            <div className={s.inputWrap}>
                {lead && <Icon name={lead} className={s.lead} />}
                {input}
                {trail && <span className={s.trail}>{trail}</span>}
            </div>
        );
    },
);

export function TextArea({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
    return <textarea className={cx(s.textarea, className)} {...rest} />;
}

export interface SelectOption<T extends string> {
    value: T;
    label: string;
    disabled?: boolean;
    /** 항목 앞 아이콘 (Material Icons 이름) */
    icon?: string;
    /** 값이 아니라 정한 값을 지우는 항목 — 흐리게, 아래에 구분선 */
    clear?: boolean;
    /** 항목 글자 모양 (글꼴 목록에서 그 글꼴로 보이기) */
    style?: React.CSSProperties;
}

/**
 * 고르기 상자. 목록을 우리 모양으로 그리려고 기본 <select> 대신 Radix Select에 모양을 입힌다.
 * 값 ''은 "고른 게 없음" — 값이 ''인 항목은 목록에 넣지 않고 그 이름을 자리표시자로 보인다.
 */
export function Select<T extends string>({ value, options, onChange, size = 'md', className, style, id, disabled, ...aria }: {
    value: T;
    options: SelectOption<T>[];
    onChange: (v: T) => void;
    size?: 'md' | 'sm';
    className?: string;
    style?: React.CSSProperties;
    id?: string;
    disabled?: boolean;
    'aria-label'?: string;
}) {
    const placeholder = options.find(o => o.value === '')?.label;
    const items = options.filter(o => o.value !== '');
    return (
        <RadixSelect.Root value={value === '' ? undefined : value} onValueChange={v => onChange(v as T)} disabled={disabled}>
            {/* 지우는 항목을 고른 상태면 값이 없는 것처럼 흐리게 */}
            <RadixSelect.Trigger id={id} className={cx(s.select, size === 'sm' && s.sm, items.some(o => o.clear && o.value === value) && s.selectCleared, className)}
                style={style} aria-label={aria['aria-label']}>
                <RadixSelect.Value placeholder={<span className={s.selectPlaceholder}>{placeholder}</span>} />
            </RadixSelect.Trigger>
            <RadixSelect.Portal>
                {/* Esc는 목록만 닫는다 — 대화상자·부분 설정 상자의 Esc까지 가지 않게 */}
                <RadixSelect.Content className={s.selectMenu} position="popper" sideOffset={4} onEscapeKeyDown={e => e.stopPropagation()}>
                    <RadixSelect.Viewport>
                        {items.map(o => (
                            <React.Fragment key={o.value}>
                                <RadixSelect.Item value={o.value} disabled={o.disabled} className={cx(s.selectItem, o.clear && s.selectClear)}>
                                    {o.icon && <Icon name={o.icon} />}
                                    <RadixSelect.ItemText><span style={o.style}>{o.label}</span></RadixSelect.ItemText>
                                    <RadixSelect.ItemIndicator className={s.selectCheck}><Icon name="check" /></RadixSelect.ItemIndicator>
                                </RadixSelect.Item>
                                {o.clear && <RadixSelect.Separator className={s.selectSeparator} />}
                            </React.Fragment>
                        ))}
                    </RadixSelect.Viewport>
                </RadixSelect.Content>
            </RadixSelect.Portal>
        </RadixSelect.Root>
    );
}

// ── 카드 · 탭 ───────────────────────────
export function Card({ className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
    return <div className={cx(s.card, className)} {...rest} />;
}

export function Tabs<T extends string>({ value, items, onChange, className }: {
    value: T;
    items: { value: T; label: React.ReactNode }[];
    onChange: (v: T) => void;
    className?: string;
}) {
    return (
        <div className={cx(s.tabs, className)} role="tablist">
            {items.map(i => (
                <button key={i.value} type="button" role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)}>{i.label}</button>
            ))}
        </div>
    );
}

// ── 대화상자 ───────────────────────────
/** 열린 대화상자들 (겹쳐 열리면 맨 위 것만 Esc를 받는다). */
const openDialogs: symbol[] = [];

/** 바깥(어두운 막)을 누르거나 Esc로 닫힌다. 열릴 때 한 번 안의 첫 입력에 초점. */
export function Dialog({ open, onClose, title, actions, headerExtra, width = 'sm', children, bodyClassName }: {
    open: boolean;
    onClose: () => void;
    title: React.ReactNode;
    actions?: React.ReactNode;
    /** 제목 줄 오른쪽 (닫기 버튼 앞) */
    headerExtra?: React.ReactNode;
    width?: 'xs' | 'sm' | 'md' | 'lg';
    children: React.ReactNode;
    bodyClassName?: string;
}) {
    const titleId = useId();
    const box = useRef<HTMLDivElement>(null);
    // onClose가 렌더마다 새 함수여도 리스너를 다시 붙이거나 초점을 다시 옮기지 않게 ref로 든다.
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    useEffect(() => {
        if (!open) return;
        const me = Symbol('dialog');
        openDialogs.push(me);
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || openDialogs[openDialogs.length - 1] !== me) return;
            e.stopPropagation();
            closeRef.current();
        };
        document.addEventListener('keydown', onKey);
        box.current?.querySelector<HTMLElement>('[autofocus], input, textarea, select')?.focus();
        return () => {
            document.removeEventListener('keydown', onKey);
            openDialogs.splice(openDialogs.indexOf(me), 1);
        };
    }, [open]);
    if (!open) return null;
    return createPortal(
        <div className={s.backdrop} onMouseDown={e => { if (e.target === e.currentTarget) closeRef.current(); }}>
            <div ref={box} className={cx(s.dialog, s[width])} role="dialog" aria-modal="true" aria-labelledby={titleId}>
                <div className={s.dialogHead}>
                    <h2 id={titleId} className={s.dialogTitle}>{title}</h2>
                    {headerExtra}
                </div>
                <div className={cx(s.dialogBody, bodyClassName)}>{children}</div>
                {actions && <div className={s.dialogActions}>{actions}</div>}
            </div>
        </div>,
        document.body,
    );
}

// ── 툴팁 ───────────────────────────
/**
 * 올리거나 초점이 가면 위에 뜨는 말풍선. 브라우저 기본 title 툴팁 대신.
 * truncated: 안의 글자가 줄임표로 잘렸을 때만 띄운다(다 보이면 같은 글을 또 띄우지 않는다).
 */
export function Tooltip({ content, truncated, children, className }: { content: React.ReactNode; truncated?: boolean; children: React.ReactNode; className?: string }) {
    const id = useId();
    const ref = useRef<HTMLSpanElement>(null);
    const bubble = useRef<HTMLSpanElement>(null);
    const [pos, setPos] = useState<DOMRect | null>(null);
    const show = () => {
        const el = ref.current;
        if (!el) return;
        if (truncated && ![el, ...el.querySelectorAll<HTMLElement>('*')].some(x => x.scrollWidth > x.clientWidth + 1)) return;
        setPos(el.getBoundingClientRect());
    };
    // 기준 위 가운데. 화면 밖으로 나가면 안으로 밀고, 위에 자리가 없으면 아래에
    useLayoutEffect(() => {
        const b = bubble.current;
        if (!pos || !b) return;
        const gap = 6, margin = 8;
        const left = Math.min(Math.max(pos.left + pos.width / 2 - b.offsetWidth / 2, margin), window.innerWidth - b.offsetWidth - margin);
        const top = pos.top - b.offsetHeight - gap >= margin ? pos.top - b.offsetHeight - gap : pos.bottom + gap;
        b.style.left = `${Math.max(left, margin)}px`;
        b.style.top = `${top}px`;
    }, [pos]);
    const hide = () => setPos(null);
    return (
        <span ref={ref} className={cx(s.tipAnchor, className)} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
            aria-describedby={pos ? id : undefined}>
            {children}
            {pos && createPortal(
                <span ref={bubble} id={id} role="tooltip" className={s.tooltip}>{content}</span>,
                document.body,
            )}
        </span>
    );
}

// ── 알림 · 태그 ───────────────────────────
type Tone = 'info' | 'success' | 'error' | 'warning';
const TONE_ICON: Record<Tone, string> = { info: 'info', success: 'check_circle', error: 'error', warning: 'warning' };

export function Notice({ tone = 'info', action, flat, children, className, role }: {
    tone?: Tone;
    action?: React.ReactNode;
    /** 페이지 맨 위 띠처럼 테두리 없이 */
    flat?: boolean;
    children: React.ReactNode;
    className?: string;
    role?: string;
}) {
    return (
        <div className={cx(s.notice, s[tone], flat && s.flat, className)} role={role ?? (tone === 'error' ? 'alert' : 'status')}>
            <Icon name={TONE_ICON[tone]} className={s.noticeIcon} />
            <div className={s.noticeBody}>{children}</div>
            {action}
        </div>
    );
}

export type TagTone = 'ok' | 'bad' | 'off' | 'neutral' | 'yellow';

export function Tag({ tone = 'neutral', round, className, children, onClick, title }: {
    tone?: TagTone; round?: boolean; className?: string; children: React.ReactNode; onClick?: () => void; title?: string;
}) {
    const cls = cx(s.tag, s[tone], round && s.round, className);
    return onClick
        ? <button type="button" className={cls} onClick={onClick} title={title}>{children}</button>
        : <span className={cls} title={title}>{children}</span>;
}

export function Spinner({ label }: { label?: string }) {
    return <span className={s.spinner} role="progressbar" aria-label={label} />;
}

export function Divider() {
    return <hr className={s.divider} />;
}

/** 가로·세로 줄 세우기 — 간격·정렬만 다룬다. */
export function Stack({ dir = 'col', gap = 8, align, justify, wrap, className, style, children, ...rest }: {
    dir?: 'row' | 'col';
    gap?: number;
    align?: React.CSSProperties['alignItems'];
    justify?: React.CSSProperties['justifyContent'];
    wrap?: boolean;
} & React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div className={className} style={{ display: 'flex', flexDirection: dir === 'row' ? 'row' : 'column', gap, alignItems: align, justifyContent: justify, flexWrap: wrap ? 'wrap' : undefined, minWidth: 0, ...style }} {...rest}>
            {children}
        </div>
    );
}
