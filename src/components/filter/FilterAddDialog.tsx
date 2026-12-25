/**
 * 필터 추가 전용 Dialog. 기존엔 Filter.tsx 페이지 안에 inline으로 폼+배지가 박혀있어
 * "이 폼이 추가용인지 위 항목 편집용인지" 헷갈렸음. 명시적 모달로 분리.
 * 좌: 입력 폼 / 우: 배지 picker (900px 미만에선 위아래).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Dialog, IconButton, Stack, Switch } from '@/ui';
import { AtomicFilterElement, CompositeFilterElement } from '@/interfaces/filter';
import { defaultAtomicFilter } from '@/utils/utils-common';
import { useGlobalSettingContext } from '@/context/GlobalSetting';
import { setAdvancedFilter } from '@/reducer/setting';
import FilterInputForm from './FilterInputForm';
import FilterInputFormList from './FilterInputFormList';
import BadgeList from './BadgeList';
import { ChannelInput, EMPTY_CHANNEL, type ChannelValue } from './ChannelInput';
import { siteUrl } from '@/utils/site-link';
import { setBadgeInSimpleFilter, setMultipleBadgesInFilterArray } from './utils/badge-utils';
import { badgeCondition } from '@/filter/badge';
import s from './FilterAddDialog.module.css';
import { AiDraftBar, useFilterDrafts } from './AiDrafts';
import { JevCard } from './JevCard';
import { FilterHelpLayer } from './FilterHelpLayer';
import { NicknamePickDialog, pickKey, type PickItem, type Picks } from './NicknamePickDialog';
import type { FilterDraft } from '@/filter/ai-json';
import { useFilterGroupContext } from '@/context/FilterGroup';
import { createDecisionTracker, sendJevEvent } from '@/filter/jev/events';
import { TabTargetTitle } from '../collect-tabs/TabTargetChip';

interface Props {
    open: boolean;
    onClose: () => void;
    /** JSON 붙여넣기로 열 때 채울 필터들 */
    initialDrafts?: FilterDraft[] | null;
    /** 이미 있는 필터를 고칠 때. 늘 고급 모드 모양으로 열고, AI로 만들기는 숨긴다 */
    editing?: CompositeFilterElement | null;
    /** 고칠 때 처음 초점을 둘 조건 id */
    focus?: string;
    /** 새 필터가 들어갈 탭과 바꾸기. 제목 옆 칩으로 보인다(탭이 둘 이상일 때) */
    target?: { value: string; onChange: (id: string) => void };
}

export default function FilterAddDialog({ open, onClose, initialDrafts, editing, focus, target }: Props) {
    const { t } = useTranslation();
    const { globalSetting, dispatchGlobalSetting } = useGlobalSettingContext();
    const advancedFilter = editing ? 'on' : globalSetting.advancedFilter;

    // 키트 Dialog는 onClose가 바뀔 때마다 첫 입력에 초점을 다시 준다 — 바뀌지 않는 함수로 넘긴다.
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const close = useCallback(() => onCloseRef.current(), []);
    // i 버튼으로 연 기능 설명. 값은 덮을 창
    const [help, setHelp] = useState<Element | null>(null);
    useEffect(() => { if (!open) setHelp(null); }, [open]);

    // Dialog가 열린 동안 쓰는 입력 상태.
    const [filterInput, setFilterInput] = useState<AtomicFilterElement | undefined>(defaultAtomicFilter());
    const [filterInputList, setFilterInputList] = useState<AtomicFilterElement[]>([]);
    const filterInputListRef = useRef<AtomicFilterElement[]>([]);
    // 채널은 필터 내용이 아니라 적용 범위라 두 폼 밖에서 들고, 모드를 바꿔도 그대로 둔다.
    const channelState = useState<ChannelValue>(EMPTY_CHANNEL);
    // 기본 모드에서는 배지를 여러 개 고를 수 있다. 누를 때마다 쌓이고, 다시 누르면 빠진다. 저장은 배지마다 필터 하나.
    const pickedState = useState<AtomicFilterElement[]>([]);
    const [picked, setPicked] = pickedState;
    const multiBadge = advancedFilter !== 'on';

    // AI로 채운 필터들. 고른 하나를 고급 모드 폼에 띄우고, 나머지는 함께 추가한다
    const drafts = useFilterDrafts(filterInputList, setFilterInputList, filterInputListRef);
    const { tabs } = useFilterGroupContext();
    // 이용 기록: AI로 만든 결과를 추가했는지, 고쳤는지, 취소하거나 닫았는지(filter/jev/events.ts)
    const [decisions] = useState(() => createDecisionTracker(ev => void sendJevEvent(ev)));
    const makeIdRef = useRef<string | undefined>(undefined);
    const showDrafts = (list: FilterDraft[]) => {
        // 조건이 여럿이고 일치, 불일치가 섞여 고급 모드로만 보인다
        dispatchGlobalSetting(setAdvancedFilter('on'));
        drafts.load(list);
        // 닉네임, 채널 계정을 고른 뒤의 목록이 AI가 채운 원래 모습이다
        if (makeIdRef.current) decisions.start(makeIdRef.current, globalSetting.platform, list);
        else decisions.reset();
    };
    // AI가 넣은 닉네임과 적용 채널은 폼에 넣기 전에 검색 결과에서 계정을 고르게 한다(치지직만). 글자로 두면 닉네임을 바꿨을 때 안 맞는다
    const [pending, setPending] = useState<{ list: FilterDraft[]; items: PickItem[]; channel?: string } | null>(null);
    const loadDrafts = (list: FilterDraft[], channel?: string, makeId?: string) => {
        if (!list.length) {
            if (drafts.on) { drafts.clear(); setFilterInputList([]); decisions.drop(); }
            return;
        }
        makeIdRef.current = makeId;
        const names = [...new Set(list.flatMap(d => d.rows.filter(r => r.category === 'name' && !r.userId).map(r => r.value)))];
        const items: PickItem[] = [...names.map(value => ({ kind: 'name' as const, value })), ...(channel ? [{ kind: 'channel' as const, value: channel }] : [])];
        if (globalSetting.platform === 'chzzk' && items.length) setPending({ list, items, channel });
        else showDrafts(list);
    };
    const onPicked = (picks: Picks) => {
        const { list, channel } = pending!;
        const next = list.map(d => ({ ...d, rows: d.rows.map(r => {
            const p = r.category === 'name' && !r.userId ? picks[pickKey({ kind: 'name', value: r.value })] : null;
            // 계정을 고르면 계정으로, 검색어를 고쳐 글자로 두면 고친 글자로
            return !p ? r : typeof p === 'string' ? { ...r, value: p } : { ...r, value: p.name, userId: p.id, userImage: p.imageUrl };
        }) }));
        const c = channel ? picks[pickKey({ kind: 'channel', value: channel })] : null;
        if (c && typeof c !== 'string') channelState[1]({ id: c.id, name: c.name, image: c.imageUrl });
        setPending(null);
        showDrafts(next);
    };
    useEffect(() => {
        if (open && initialDrafts?.length) loadDrafts(initialDrafts);
    }, [open, initialDrafts]);
    // 고칠 필터를 열면 조건 줄과 적용 채널을 그 필터 것으로. 폼은 줄을 새 객체로 바꾸므로(src/filter/draft.ts) 저장된 필터는 그대로다
    useEffect(() => {
        if (!open || !editing) return;
        const rows = editing.filters;
        filterInputListRef.current = rows;
        setFilterInputList(rows);
        channelState[1]({ id: editing.filterChannelId ?? '', name: editing.filterChannelName ?? '', image: editing.filterChannelImage });
        if (!focus) return;
        // 대화상자가 첫 입력에 초점을 준 뒤에 옮긴다
        const timer = setTimeout(() => (document.querySelector<HTMLElement>(`[data-row-id="${focus}"] input`)
            ?? document.querySelector<HTMLElement>(`[data-row-id="${focus}"] [role="combobox"]:last-of-type`))?.focus(), 50);
        return () => clearTimeout(timer);
    }, [open, editing, focus]);
    // 추가하지 않고 닫으면 AI로 채운 내용을 남기지 않는다
    useEffect(() => {
        if (open || !drafts.on) return;
        decisions.decide('abandoned');
        drafts.clear();
        setFilterInputList([]);
    }, [open]);

    return (
        <Dialog
            open={open}
            onClose={close}
            width="lg"
            title={editing || !target ? t(editing ? 'filter_dialog.edit_title' : 'setting.filter.filter_add') : <TabTargetTitle title={t('setting.filter.filter_add')} tabs={tabs} value={target.value} onChange={target.onChange} />}
            bodyClassName={`${s.body} ${s.bodyCapped}`}
            headerExtra={
                <Stack dir="row" align="center" gap={8}>
                    {!editing && <Button size="sm" variant="text" className={s.help}
                        onClick={e => setHelp(e.currentTarget.closest('[role="dialog"]'))}>{t('filter_help.button')}</Button>}
                    {!editing && <span data-help="advanced" className={s.advanced}><Switch
                        checked={advancedFilter === 'on'}
                        onChange={(checked) => dispatchGlobalSetting(setAdvancedFilter(checked ? 'on' : 'off'))}
                        label={t('setting.filter_mode.advanced')}
                    /></span>}
                    <IconButton icon="close" label={t('common.close')} size="sm" onClick={close} />
                </Stack>
            }
            actions={<Button onClick={close}>{t('common.close')}</Button>}
        >
            {help && <FilterHelpLayer root={help} onClose={() => setHelp(null)} />}
            <div className={s.split}>
                {/* 좌측: 폼 영역. 스크롤은 안쪽 카드 본문이 맡고, 채널 카드는 아래에 고정. */}
                <div className={`${s.left} ${s.leftGap}`}>
                    {!editing && <JevCard tabs={tabs} onResult={loadDrafts} />}
                    {pending && <NicknamePickDialog items={pending.items} onDone={onPicked} />}
                    <AiDraftBar drafts={drafts} tabs={tabs} />

                    {advancedFilter === 'on' ? (
                        <FilterInputFormList
                            afInputRow={filterInputList}
                            setAfInputRow={setFilterInputList}
                            filterInputListRef={filterInputListRef}
                            onAddSuccess={() => { drafts.clear(); close(); }}
                            channelState={channelState}
                            drafts={drafts}
                            edit={editing ?? undefined}
                            onAiDecision={(d, list) => decisions.decide(d, list)}
                        />
                    ) : (
                        <FilterInputForm
                            filterInput={filterInput}
                            setFilterInput={setFilterInput}
                            onAddSuccess={close}
                            channelState={channelState}
                            picked={pickedState}
                        />
                    )}

                    <Card className={s.channelCard} data-help="channel">
                        <div className={s.channelLabel}>{t('common.channel_only')}</div>
                        <ChannelInput platform={globalSetting.platform} value={channelState[0]} onChange={channelState[1]} row />
                    </Card>
                </div>

                {/* 우측: 배지 picker */}
                <div className={s.right} data-help="badge">
                    <div className={s.sectionHead}>
                        <h3 className={s.sectionTitle}>{t('setting.filter.select_badges')}</h3>
                        {/* 배지 사이트의 배지 일람 — 치지직만 있다 */}
                        {globalSetting.platform === 'chzzk' && (
                            <a className={s.siteLink} href={siteUrl('/badges/', 'filter_badges')} target="_blank" rel="noreferrer">
                                {t('setting.filter.badge_catalog')} ↗
                            </a>
                        )}
                    </div>
                    <div style={{ flex: 1, minHeight: 0 }}>
                        <BadgeList
                            multiple={advancedFilter === 'on'}
                            picked={multiBadge ? picked.map(b => b.value) : undefined}
                            onBadgeSelect={(badge) => {
                                if (multiBadge) {
                                    const f = badgeCondition(badge, globalSetting.platform);
                                    setPicked(list => list.some(b => b.value === f.value) ? list.filter(b => b.value !== f.value) : [...list, f]);
                                    return;
                                }
                                setBadgeInSimpleFilter(badge, globalSetting.platform, setFilterInput);
                            }}
                            onMultiBadgesSelect={(badges) => {
                                setMultipleBadgesInFilterArray(badges, globalSetting.platform, setFilterInputList);
                            }}
                        />
                    </div>
                </div>
            </div>
        </Dialog>
    );
}
