import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { PlatformAdapter } from '@/platform';
import type { AtomicFilterElement, CompositeFilterElement, FilterType } from '@/interfaces/filter';
import type { RowTest } from './FilterTester';
import { ChannelAvatar } from './ChannelSearch';
import { ChannelInput, ChannelValue, EMPTY_CHANNEL } from './ChannelInput';
import { Button, Icon, Select, TextInput, Tooltip } from '@/ui';
import { isBroadFilter } from '@/filter/broad';
import { KIND_ICON } from './KindInput';
import { kindChipLabel } from '@/filter/kind-label';
import s from './FilterList.module.css';

/**
 * 필터 목록 (표 F) — 한 줄 = 필터 하나. docs/design-system.md "필터 목록".
 *
 * 그리기만 한다. 고치는 동작(대화상자 열기·저장)은 actions로 받는다 — FilterGroupList가 필터 그룹과
 * 수정 창(FilterAddDialog 수정 모드)을 쥐고 있다. 선택·페이지·페이지당 개수만 여기서 들고 있다.
 */

type Row = CompositeFilterElement;

export interface FilterListActions {
    editAtom: (row: Row, atomId: string) => void;
    addAtom: (row: Row) => void;
    removeAtom: (row: Row, atomId: string) => void;
    setChannel: (row: Row, channel: ChannelValue) => void;
    removeChannel: (row: Row) => void;
    setNote: (row: Row, note: string) => void;
    removeNote: (row: Row) => void;
    rotateType: (row: Row) => void;
    setColor: (row: Row, color: string) => void;
    removeColor: (row: Row) => void;
    deleteMany: (ids: Set<string>) => void;
    /** 고른 필터를 다른 탭으로 */
    moveMany?: (ids: Set<string>, tabId: string) => void;
    /** '범위 넓음' 표시를 눌렀을 때 */
    explainBroad?: (row: Row) => void;
    /** '중복' 표시를 눌렀을 때 */
    explainDuplicate?: (row: Row) => void;
}

const PAGE_SIZES = [10, 20, 50, 100] as const;
const PAGE_SIZE_KEY = 'filterListPageSize';
export const DEFAULT_MARKER_COLOR = '#FFC107';
// 기본 색(DEFAULT_MARKER_COLOR)은 팔레트 아래 "기본 색" 버튼이 맡는다
export const SWATCHES = ['#FF7A45', '#FF5C8A', '#B46BFF', '#4C8DFF', '#20B2AA', '#3DD6A3', '#8BC34A', '#9E9E9E'];
const TONE: Record<FilterType, string> = { include: s.ok, exclude: s.bad, sleep: s.off };

/** 페이지당 개수 — 기본 10, 고른 값은 storage.local에 둔다. */
function usePageSize(): [number, (n: number) => void] {
    const [size, setSize] = useState<number>(PAGE_SIZES[0]);
    useEffect(() => {
        browser.storage.local.get(PAGE_SIZE_KEY).then(r => {
            const v = r[PAGE_SIZE_KEY];
            if ((PAGE_SIZES as readonly unknown[]).includes(v)) setSize(v as number);
        }).catch(() => { /* 기본값 */ });
    }, []);
    const set = (n: number) => {
        setSize(n);
        browser.storage.local.set({ [PAGE_SIZE_KEY]: n }).catch(() => { /* 다음에 기본값 */ });
    };
    return [size, set];
}

export function FilterList({ rows, adapter, actions, toolbarExtra, test, duplicates, moveTargets }: {
    rows: Row[];
    adapter: PlatformAdapter;
    actions: FilterListActions;
    /** 선택이 없을 때 머리 줄 오른쪽 */
    toolbarExtra?: React.ReactNode;
    /** 필터 시험이 열려 있으면 줄마다 결과 — 걸린 줄을 칠하고 조건마다 맞음/안 맞음을 붙인다 */
    test?: Map<string, RowTest>;
    /** 다른 필터와 조건이 같은 필터 id (src/filter/duplicate.ts) — 줄에 '중복' 표시 */
    duplicates?: Set<string>;
    /** 고른 필터를 옮길 수 있는 탭(지금 탭 빼고). 비어 있으면 탭 이동을 두지 않는다 */
    moveTargets?: { id: string; name: string }[];
}) {
    const { t } = useTranslation();
    const [size, setSize] = usePageSize();
    const [page, setPage] = useState(0);
    const [selected, setSelected] = useState<Set<string>>(new Set());

    const pages = Math.max(1, Math.ceil(rows.length / size));
    const start = page * size;
    const pageRows = rows.slice(start, start + size);

    // 지워진 필터는 선택에서 빼고, 줄어든 목록에 맞춰 페이지를 당긴다.
    useEffect(() => {
        const ids = new Set(rows.map(r => r.id));
        setSelected(prev => {
            const next = new Set([...prev].filter(id => ids.has(id)));
            return next.size === prev.size ? prev : next;
        });
        if (page > pages - 1) setPage(pages - 1);
    }, [rows, pages, page]);

    const allOnPage = pageRows.length > 0 && pageRows.every(r => selected.has(r.id));
    const someOnPage = pageRows.some(r => selected.has(r.id));
    const toggle = (id: string) => setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });
    const togglePage = () => setSelected(prev => {
        const next = new Set(prev);
        pageRows.forEach(r => (allOnPage ? next.delete(r.id) : next.add(r.id)));
        return next;
    });

    return (
        <div className={`${s.root} ${s.list}`}>
            <div className={s.toolbar}>
                <MasterCheck checked={allOnPage} indeterminate={!allOnPage && someOnPage} disabled={!pageRows.length} onChange={togglePage} label={t('filter_list.select_all')} />
                {selected.size > 0 ? (
                    <>
                        <span className={s.strong}>{t('filter_list.selected', { count: selected.size })}</span>
                        {allOnPage && selected.size < rows.length && (
                            <button type="button" className={`${s.link} ${s.underline}`} onClick={() => setSelected(new Set(rows.map(r => r.id)))}>
                                {t('filter_list.select_every', { count: rows.length })}
                            </button>
                        )}
                        <button type="button" className={s.danger} onClick={() => actions.deleteMany(selected)}>{t('common.delete_selected')}</button>
                        {!!moveTargets?.length && actions.moveMany && (
                            <Select size="sm" value="" className={s.move} aria-label={t('filter_list.move_tab')} onChange={id => actions.moveMany!(selected, id)}
                                options={[{ value: '', label: t('filter_list.move_tab') }, ...moveTargets.map(x => ({ value: x.id, label: x.name }))]} />
                        )}
                        <button type="button" className={`${s.link} ${s.spacer}`} onClick={() => setSelected(new Set())}>{t('filter_list.clear_selection')}</button>
                    </>
                ) : (
                    <>
                        <span className={s.muted}>{t('filter_list.total', { count: rows.length })}</span>
                        {toolbarExtra && <span className={s.spacer}>{toolbarExtra}</span>}
                    </>
                )}
            </div>

            <div className={s.table}>
                {pageRows.length === 0 && <div className={s.empty}>{t('filter_list.empty')}</div>}
                {/* 열 이름. 줄과 같은 틀(선택 칸 자리, 조건, 채널/메모/색, 수집 표시 자리)이라 칸이 그대로 맞는다. 색과 수집/제외는 값이 이름을 대신한다 */}
                {pageRows.length > 0 && (
                    <div className={`${s.row} ${s.headRow}`}>
                        <span className={s.checkSpace} />
                        <div className={s.main}>
                            <div className={s.atoms}>{t('filter_list.condition')}</div>
                            <div className={s.meta}><span>{t('common.channel')}</span><span>{t('common.note')}</span><span /></div>
                        </div>
                        <span className={`${s.tag} ${s.tagSpace}`} aria-hidden="true">{t('filter.action.include')}</span>
                    </div>
                )}
                {pageRows.map(r => (
                    <FilterRow key={r.id} row={r} adapter={adapter} actions={actions} selected={selected.has(r.id)} onToggle={() => toggle(r.id)} test={test?.get(r.id)} duplicate={duplicates?.has(r.id)} />
                ))}
            </div>

            {rows.length > PAGE_SIZES[0] && (
                <div className={s.footer}>
                    <div className={s.sizes}>
                        <span className={s.muted} style={{ marginRight: 4 }}>{t('filter_list.per_page')}</span>
                        {PAGE_SIZES.map(n => (
                            <button key={n} type="button" aria-pressed={n === size} className={`${s.num} ${n === size ? s.current : ''}`}
                                onClick={() => { setSize(n); setPage(0); }}>{n}</button>
                        ))}
                    </div>
                    {rows.length > size && <Pager page={page} pages={pages} setPage={setPage} start={start} count={pageRows.length} total={rows.length} />}
                </div>
            )}
        </div>
    );
}

function MasterCheck({ checked, indeterminate, disabled, onChange, label }: { checked: boolean; indeterminate: boolean; disabled: boolean; onChange: () => void; label: string }) {
    const ref = useRef<HTMLInputElement>(null);
    useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
    return <input ref={ref} type="checkbox" className={s.check} checked={checked} disabled={disabled} onChange={onChange} aria-label={label} />;
}

const TEST_ROW: Record<RowTest['state'], string> = { include: s.testInclude, exclude: s.testExclude, partial: s.testPartial, miss: s.testDim, inactive: s.testDim };

function FilterRow({ row, adapter, actions, selected, onToggle, test, duplicate }: { row: Row; adapter: PlatformAdapter; actions: FilterListActions; selected: boolean; onToggle: () => void; test?: RowTest; duplicate?: boolean }) {
    const { t } = useTranslation();
    return (
        <div className={`${s.row} ${selected ? s.selected : ''} ${test ? TEST_ROW[test.state] : ''}`}>
            <input type="checkbox" className={s.check} checked={selected} onChange={onToggle} aria-label={t('filter_list.select')} />
            <div className={s.main}>
                <div className={s.atoms}>
                    {row.filters.map((a, i) => (
                        <React.Fragment key={a.id}>
                            {i > 0 && <span className={s.plus}>{t('filter_list.and')}</span>}
                            <AtomChip atom={a} adapter={adapter} onEdit={() => actions.editAtom(row, a.id)} onRemove={() => actions.removeAtom(row, a.id)}
                                mark={test && test.state !== 'miss' && test.state !== 'inactive' ? test.atoms.get(a.id) : undefined} />
                        </React.Fragment>
                    ))}
                    <button type="button" className={`${s.link} ${s.reveal}`} onClick={() => actions.addAtom(row)}>+ {t('filter_list.condition')}</button>
                </div>
                <div className={s.meta}>
                    <ChannelMeta row={row} onSave={c => actions.setChannel(row, c)} onRemove={() => actions.removeChannel(row)} />
                    <NoteMeta value={row.filterNote} onSave={note => actions.setNote(row, note)} onRemove={() => actions.removeNote(row)} />
                    {/* 표시 색: 고른 사람이 적어(약 1%) 올렸을 때만 나오는 칩 하나에서 정하고 바꾼다. 고른 색은 "수집" 표시 안 점으로 보인다 */}
                    {row.filterType === 'include' && (
                        <MarkerColor row={row} onChange={c => actions.setColor(row, c)} onRemove={() => actions.removeColor(row)} />
                    )}
                </div>
            </div>
            {duplicate && <button type="button" className={`${s.broad} ${s.dup}`} onClick={() => actions.explainDuplicate?.(row)}><Icon name="content_copy" />{t('filter_list.duplicate')}</button>}
            {isBroadFilter(row) && <button type="button" className={s.broad} onClick={() => actions.explainBroad?.(row)}><Icon name="warning" />{t('filter_list.broad')}</button>}
            {row.markerColor && row.filterType === 'include' ? (
                <span className={`${s.tagGroup} ${s.ok}`}>
                    <span className={s.markerDot} style={{ background: row.markerColor }} aria-hidden="true" />
                    <button type="button" className={`${s.tag} ${s.tagBare}`} onClick={() => actions.rotateType(row)}>
                        {t(`filter.action.${row.filterType}`)}
                    </button>
                </span>
            ) : (
                <button type="button" className={`${s.tag} ${TONE[row.filterType] ?? s.ok}`} onClick={() => actions.rotateType(row)}>
                    {t(`filter.action.${row.filterType}`)}
                </button>
            )}
        </div>
    );
}

/** 조건 하나. 배지는 그림 + 이름, 이름은 @ (사람으로 고른 이름은 프로필 사진), 키워드는 따옴표, 채팅 종류는 아이콘 + 이름. 면 색이 맞음/아님/꺼짐. 핸들러가 없으면 보기 전용. */
function AtomChip({ atom, adapter, onEdit, onRemove, mark }: {
    atom: AtomicFilterElement; adapter: PlatformAdapter; onEdit?: () => void; onRemove?: () => void;
    /** 필터 시험: 이 조건이 맞았는지 (true ✓ / false ✕ / undefined 표시 안 함) */
    mark?: boolean;
}) {
    const { t } = useTranslation();
    const person = atom.category === 'name' && !!atom.userId;
    const label = atom.category === 'badge' || person ? (atom.badgeName || atom.value) : atom.category === 'name' ? `@${atom.value}`
        : atom.category === 'kind' ? kindChipLabel(t, atom.value, atom.min) : `“${atom.value}”`;
    const body = (
        <>
            {mark !== undefined && <span className={`${s.mark} ${mark ? s.markOk : s.markBad}`} aria-label={mark ? '✓' : '✕'}>{mark ? '✓' : '✕'}</span>}
            {atom.category === 'badge' && <img src={adapter.getBadgeImageUrl(atom.value, '2x')} alt="" />}
            {person && <ChannelAvatar src={atom.userImage} size={18} />}
            {atom.category === 'kind' && <Icon name={KIND_ICON[atom.value] ?? 'chat'} size={16} />}
            <span className={s.chipLabel}>{label}</span>
        </>
    );
    return (
        <span className={`${s.chip} ${atom.category === 'badge' || person || atom.category === 'kind' ? s.badge : ''} ${TONE[atom.type] ?? s.ok}`} title={person ? atom.userId : undefined}>
            {onEdit
                ? <button type="button" className={s.chipBody} onClick={onEdit}>{body}</button>
                : <span className={s.chipBody} style={{ cursor: 'default' }}>{body}</span>}
            {onRemove && <button type="button" className={s.x} onClick={onRemove} aria-label={t('common.remove')}>×</button>}
        </span>
    );
}

/** 필터의 조건들을 보기 전용 칩으로 (필터 시험 결과 등). */
export function FilterChips({ row, adapter }: { row: Row; adapter: PlatformAdapter }) {
    const { t } = useTranslation();
    return (
        <span className={s.root} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            {row.filters.map((a, i) => (
                <React.Fragment key={a.id}>
                    {i > 0 && <span className={s.plus}>{t('filter_list.and')}</span>}
                    <AtomChip atom={a} adapter={adapter} />
                </React.Fragment>
            ))}
        </span>
    );
}

/**
 * 줄 안 칸(채널, 메모, 색)에 붙는 작은 창. 표가 안에서 스크롤해서 창은 body에 띄운다.
 * 칸 아래에, 화면 아래가 모자라면 위에. 오른쪽이 모자라면 왼쪽으로 당긴다. 스크롤하면 칸을 따라간다.
 * 바깥을 누르면 onOutside, Esc는 onEscape. 창 안에서 다시 body에 띄운 목록(채널 검색 결과)은 바깥이 아니다:
 * React 이벤트는 portal을 거쳐 창까지 올라오므로 창의 onMouseDown이 document보다 먼저 표시해 둔다.
 */
function useFloatPanel(onOutside: () => void, onEscape: () => void) {
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    const slot = useRef<HTMLElement>(null);
    const panel = useRef<HTMLFormElement & HTMLDivElement>(null);
    const inside = useRef(false);
    const handlers = useRef({ onOutside, onEscape });
    handlers.current = { onOutside, onEscape };
    const open = pos !== null;

    const place = () => {
        const r = slot.current!.getBoundingClientRect();
        const h = panel.current?.offsetHeight ?? 180;
        const w = panel.current?.offsetWidth ?? 280;
        const below = r.bottom + 8;
        return {
            top: below + h > window.innerHeight ? Math.max(8, r.top - 8 - h) : below,
            // 메모 칸은 줄 오른쪽 끝이라 칸에 맞추면 창이 화면 밖으로 나간다
            left: Math.max(8, Math.min(r.left - 6, window.innerWidth - w - 8)),
        };
    };

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            const hit = inside.current || slot.current?.contains(e.target as Node);
            inside.current = false;
            if (!hit) handlers.current.onOutside();
        };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handlers.current.onEscape(); };
        const follow = () => { if (slot.current) setPos(place()); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        window.addEventListener('scroll', follow, true);
        window.addEventListener('resize', follow);
        // 처음엔 창 높이를 몰라 어림값으로 놓았다. 그린 뒤 실제 높이로 다시 놓는다
        follow();
        return () => {
            document.removeEventListener('mousedown', onDown);
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('scroll', follow, true);
            window.removeEventListener('resize', follow);
        };
    }, [open]);

    return {
        slot, pos,
        show: () => setPos(place()),
        hide: () => setPos(null),
        panelProps: {
            ref: panel,
            className: `${s.root} ${s.palette}`,
            style: pos ? { top: pos.top, left: pos.left } : undefined,
            onMouseDown: () => { inside.current = true; },
        },
    };
}

/** 채널 페이지 주소 */
function channelUrl(platform: string, id?: string) {
    if (!id) return undefined;
    if (platform === 'chzzk') return `https://chzzk.naver.com/${id}`;
    if (platform === 'twitch') return `https://www.twitch.tv/${id}`;
}

/**
 * 채널: 프로필 사진(있으면) + 이름. 이름이나 "+ 채널"을 누르면 작은 창, ↗는 채널 페이지(새 탭).
 * 치지직은 검색 칸이 바로 열리고 고르면 저장하고 닫는다. 트위치와 검색 권한을 거절한 경우는 ID, 이름 두 칸과 저장 버튼.
 * 바깥을 눌러도 저장한다. ID가 비어 있으면 저장하지 않고 닫는다(지우기는 줄의 ×).
 */
function ChannelMeta({ row, onSave, onRemove }: { row: Row; onSave: (c: ChannelValue) => void; onRemove: () => void }) {
    const { t } = useTranslation();
    const [draft, setDraft] = useState<ChannelValue>(EMPTY_CHANNEL);
    const commit = (c = draft) => {
        if (c.id.trim()) onSave({ ...c, id: c.id.trim(), name: c.name.trim() });
        float.hide();
    };
    const float = useFloatPanel(() => commit(), () => float.hide());
    const open = () => {
        if (float.pos) return commit();
        // 치지직은 다시 고르는 것이라 빈 검색 칸부터. 트위치는 두 칸에 지금 값을 채워 고친다
        setDraft(row.platform === 'chzzk' ? EMPTY_CHANNEL : { id: row.filterChannelId ?? '', name: row.filterChannelName ?? '' });
        float.show();
    };
    const name = row.filterChannelName || row.filterChannelId;
    const url = channelUrl(row.platform, row.filterChannelId);
    return (
        <>
            {name ? (
                <span className={s.metaItem} ref={float.slot}>
                    <Tooltip content={name} truncated>
                        <button type="button" className={`${s.link} ${s.channel}`} onClick={open} aria-expanded={!!float.pos}>
                            {row.filterChannelImage ? <ChannelAvatar src={row.filterChannelImage} size={18} /> : <>{t('common.channel')} </>}
                            <span className={s.metaValue}>{name}</span>
                        </button>
                    </Tooltip>
                    {url && (
                        <a className={s.open} href={url} target="_blank" rel="noreferrer" aria-label={t('filter_list.open_channel')}>
                            <Icon name="open_in_new" />
                        </a>
                    )}
                    <button type="button" className={s.x} onClick={onRemove} aria-label={t('common.remove')}>×</button>
                </span>
            ) : (
                <button type="button" ref={float.slot as React.RefObject<HTMLButtonElement>} className={`${s.link} ${s.reveal}`} onClick={open} aria-expanded={!!float.pos}>
                    + {t('common.channel')}
                </button>
            )}
            {float.pos && createPortal(
                <form {...float.panelProps} className={`${float.panelProps.className} ${s.metaPanel}`} aria-label={t('common.channel')}
                    onSubmit={e => { e.preventDefault(); if (draft.id.trim()) commit(); }}>
                    <span className={s.paletteTitle}>{t('common.channel')}</span>
                    <ChannelInput platform={row.platform} value={draft} onChange={setDraft} onPick={commit} autoFocus />
                    {(row.platform !== 'chzzk' || draft.id) && <Button type="submit" variant="primary" size="sm">{t('common.save')}</Button>}
                </form>,
                document.body,
            )}
        </>
    );
}

/** 메모: 누르면 한 줄 입력 창. Enter나 바깥을 누르면 저장, Esc는 취소. 비우고 저장하면 메모를 지운다. */
function NoteMeta({ value, onSave, onRemove }: { value?: string; onSave: (note: string) => void; onRemove: () => void }) {
    const { t } = useTranslation();
    const label = t('common.note');
    const [draft, setDraft] = useState('');
    const commit = () => {
        const v = draft.trim();
        if (v !== (value ?? '')) { if (v) onSave(v); else onRemove(); }
        float.hide();
    };
    const float = useFloatPanel(commit, () => float.hide());
    const open = () => {
        if (float.pos) return commit();
        setDraft(value ?? '');
        float.show();
    };
    return (
        <>
            {value ? (
                <span className={s.metaItem} ref={float.slot}>
                    <Tooltip content={value} truncated>
                        <button type="button" className={s.link} onClick={open} aria-expanded={!!float.pos}>{label} <span className={s.metaValue}>{value}</span></button>
                    </Tooltip>
                    <button type="button" className={s.x} onClick={onRemove} aria-label={t('common.remove')}>×</button>
                </span>
            ) : (
                <button type="button" ref={float.slot as React.RefObject<HTMLButtonElement>} className={`${s.link} ${s.reveal}`} onClick={open} aria-expanded={!!float.pos}>
                    + {label}
                </button>
            )}
            {float.pos && createPortal(
                <form {...float.panelProps} className={`${float.panelProps.className} ${s.metaPanel}`} aria-label={label}
                    onSubmit={e => { e.preventDefault(); commit(); }}>
                    <span className={s.paletteTitle}>{label}</span>
                    <TextInput size="sm" value={draft} onChange={e => setDraft(e.target.value)} aria-label={label} autoFocus />
                </form>,
                document.body,
            )}
        </>
    );
}

/**
 * 수집 표시 색 — 원본 채팅창에서 이 필터에 걸린 채팅에 붙는 띠의 색. 포함 필터에만 쓰인다.
 * 팔레트 + 직접 고르기(OS 색 고르기는 'input'이 연속으로 와서 닫힐 때 오는 'change'로 한 번만 저장).
 * 여는 곳은 줄에 올렸을 때 나오는 칩 하나: 안 고른 줄은 "+ 색", 고른 줄은 "● 색". 되돌리기는 팔레트의 "기본 색".
 */
function MarkerColor({ row, onChange, onRemove }: { row: Row; onChange: (c: string) => void; onRemove: () => void }) {
    const { t } = useTranslation();
    const float = useFloatPanel(() => float.hide(), () => float.hide());
    const picker = useRef<HTMLInputElement>(null);
    const color = row.markerColor || DEFAULT_MARKER_COLOR;
    const open = !!float.pos;

    useEffect(() => {
        const el = picker.current;
        if (!el) return;
        const onPick = (e: Event) => { onChange((e.target as HTMLInputElement).value); float.hide(); };
        el.addEventListener('change', onPick);
        return () => el.removeEventListener('change', onPick);
    }, [onChange, open]);

    const pick = (c: string) => { onChange(c); float.hide(); };
    return (
        <div className={s.markerInline} ref={float.slot as React.RefObject<HTMLDivElement>}>
            <button type="button" className={`${s.link} ${s.reveal} ${s.colorChip}`} onClick={() => (open ? float.hide() : float.show())}
                aria-label={t('filter_list.marker_color')} aria-expanded={open}>
                {row.markerColor ? <span className={s.markerDot} style={{ background: color }} /> : '+'} {t('filter_list.color')}
            </button>
            {open && createPortal(
                <div {...float.panelProps} role="dialog" aria-label={t('filter_list.marker_color')}>
                    <span className={s.paletteTitle}>{t('filter_list.marker_color')}</span>
                    <div className={s.paletteGrid}>
                        {SWATCHES.map(c => (
                            <button key={c} type="button" className={`${s.swatch} ${c.toLowerCase() === color.toLowerCase() ? s.current : ''}`}
                                style={{ background: c }} onClick={() => pick(c)} aria-label={c} />
                        ))}
                        <button type="button" className={`${s.swatch} ${s.custom}`} onClick={() => picker.current?.click()} aria-label={t('filter_list.custom_color')} />
                    </div>
                    {/* 고른 색을 지워 기본으로. 색은 지워도 없어지지 않고 기본 색이 되므로 ×가 아니라 여기 */}
                    <button type="button" className={`${s.defaultColor} ${row.markerColor ? '' : s.current}`}
                        onClick={() => { if (row.markerColor) onRemove(); float.hide(); }}>
                        <span className={s.markerDot} style={{ background: DEFAULT_MARKER_COLOR }} />{t('filter_list.default_color')}
                    </button>
                    <input ref={picker} type="color" defaultValue={color} tabIndex={-1} style={{ position: 'absolute', visibility: 'hidden', width: 0, height: 0 }} />
                </div>,
                document.body,
            )}
        </div>
    );
}

export function Pager({ page, pages, setPage, start, count, total }: { page: number; pages: number; setPage: (p: number) => void; start: number; count: number; total: number }) {
    const { t } = useTranslation();
    // 1 … 5 6 [7] 8 9 … 20
    const nums = Array.from({ length: pages }, (_, i) => i).filter(i => i === 0 || i === pages - 1 || Math.abs(i - page) <= 2);
    return (
        <div className={s.pager}>
            <span className={`${s.muted} ${s.range}`}>{start + 1}–{start + count} / {total}</span>
            <button type="button" className={s.num} disabled={page === 0} onClick={() => setPage(page - 1)} aria-label={t('filter_list.prev_page')}>‹</button>
            {nums.map((n, i) => (
                <React.Fragment key={n}>
                    {i > 0 && n - nums[i - 1] > 1 && <span className={s.muted}>…</span>}
                    <button type="button" className={`${s.num} ${n === page ? s.current : ''}`} aria-current={n === page ? 'page' : undefined} onClick={() => setPage(n)}>{n + 1}</button>
                </React.Fragment>
            ))}
            <button type="button" className={s.num} disabled={page === pages - 1} onClick={() => setPage(page + 1)} aria-label={t('filter_list.next_page')}>›</button>
        </div>
    );
}
