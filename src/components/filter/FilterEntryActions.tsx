/**
 * 필터 목록 제목 오른쪽 버튼(#53 영역 5 E1). 새 필터 추가, 맨 끝에 ⋯ 메뉴(가져오기, 내보내기, AI 프롬프트 복사, JSON 붙여넣기).
 * AI는 입력을 덜어 주는 길일 뿐이라 직접 만들기가 주 버튼이다. 프롬프트 복사는 바깥 AI를 오가는 단계가 많아 쓰는 사람이 적고,
 * 결과를 받는 JSON 붙여넣기와 한 쌍이라 메뉴에 같이 둔다(2026-12-09).
 */
import { markUsage } from '@/telemetry/usage-mark';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button, Dialog, TextArea } from '@/ui';
import { useAlertContext } from '@/context/Alert';
import { useGlobalSettingContext } from '@/context/GlobalSetting';
import { getAdapter } from '@/platform';
import { fetchBadgesCached } from '@/utils/badgeCache';
import { buildAiPrompt, parseAiJson, type AiContext, type FilterDraft } from '@/filter/ai-json';
import type { CollectTab } from '@/filter/tabs';
import { ImportFilter, ExportFilter, useFilterImport } from './FilterIO';
import s from './FilterEntryActions.module.css';

/** 프롬프트와 JSON 읽기에 쓰는 배지, 채팅 종류, 탭. 배지는 배지 고르기 화면과 같은 캐시를 쓴다 */
export function useAiContext(tabs: CollectTab[]): () => Promise<AiContext> {
    const { globalSetting } = useGlobalSettingContext();
    const { t } = useTranslation();
    const platform = globalSetting.platform;
    const adapter = getAdapter(platform);
    const query = { scope: 'global' as const };
    const { data } = useQuery({
        queryKey: ['badges', platform, 'global', ''],
        queryFn: () => fetchBadgesCached(adapter, query),
        staleTime: Infinity,
        gcTime: Infinity,
    });
    return async () => ({
        platform,
        badges: data ?? await fetchBadgesCached(adapter, query).catch(() => []),
        kinds: [...adapter.chatKinds],
        tabs,
        defaultTabName: t('collect_tab.default_name'),
    });
}

export function FilterEntryActions({ tabs, onAdd, onPasted }: {
    tabs: CollectTab[];
    onAdd: () => void;
    onPasted: (drafts: FilterDraft[]) => void;
}) {
    const { t, i18n } = useTranslation();
    const { addAlert } = useAlertContext();
    const aiContext = useAiContext(tabs);
    const [menu, setMenu] = useState(false);
    const [paste, setPaste] = useState(false);
    const [importText, importDialog] = useFilterImport();
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!menu) return;
        const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
    }, [menu]);

    const copyPrompt = async () => {
        try {
            const prompt = buildAiPrompt(await aiContext(), i18n.language.startsWith('ko') ? 'ko' : 'en');
            await navigator.clipboard.writeText(prompt);
            markUsage('aiPromptCopy');
            addAlert({ serverity: 'success', message: t('ai_filter.prompt_copied') });
        } catch {
            addAlert({ serverity: 'warning', message: t('ai_filter.copy_failed') });
        }
    };

    return (
        <>
            <Button size="sm" variant="primary" icon="add" onClick={onAdd}>{t('setting.filter.filter_add')}</Button>
            <div ref={ref} className={s.more}>
                <Button size="sm" icon="more_horiz" aria-label={t('ai_filter.more')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(m => !m)} />
                {menu && (
                    <div className={s.menu} role="menu">
                        {/* 가져오기는 파일 고르기가 끝나야 읽으므로 메뉴를 그 뒤에 닫는다 */}
                        <ImportFilter size="sm" variant="text" onText={importText} onDone={() => setMenu(false)} />
                        <ExportFilter size="sm" variant="text" onDone={() => setMenu(false)} />
                        <Button size="sm" variant="text" icon="auto_awesome" role="menuitem" onClick={() => { setMenu(false); void copyPrompt(); }}>
                            {t('ai_filter.copy_prompt')}
                        </Button>
                        <Button size="sm" variant="text" icon="data_object" role="menuitem" onClick={() => { setMenu(false); setPaste(true); }}>
                            {t('ai_filter.paste_json')}
                        </Button>
                    </div>
                )}
            </div>
            {importDialog}
            <PasteDialog open={paste} onClose={() => setPaste(false)} aiContext={aiContext}
                onDone={drafts => { setPaste(false); onPasted(drafts); }} />
        </>
    );
}

/** JSON 붙여넣기. 읽히면 새 필터 추가 화면을 채워서 연다 */
function PasteDialog({ open, onClose, onDone, aiContext }: {
    open: boolean; onClose: () => void; onDone: (d: FilterDraft[]) => void; aiContext: () => Promise<AiContext>;
}) {
    const { t } = useTranslation();
    const { addAlert } = useAlertContext();
    const [text, setText] = useState('');
    const [bad, setBad] = useState(false);
    const submit = async () => {
        const r = parseAiJson(text, await aiContext());
        setBad(!r.ok);
        if (!r.ok) return;
        if (r.skipped) addAlert({ serverity: 'warning', message: t('ai_filter.skipped', { count: r.skipped }) });
        setText('');
        markUsage('jsonPaste');
        onDone(r.drafts);
    };
    return (
        <Dialog open={open} onClose={onClose} title={t('ai_filter.paste_json')} width="md"
            actions={<>
                <Button onClick={onClose}>{t('common.cancel')}</Button>
                <Button variant="primary" onClick={submit} disabled={!text.trim()}>{t('ai_filter.paste_load')}</Button>
            </>}>
            <TextArea value={text} onChange={e => { setText(e.target.value); setBad(false); }} rows={12} className={s.paste}
                placeholder={t('ai_filter.paste_placeholder')} aria-invalid={bad} />
            {bad && <p className={s.bad}>{t('ai_filter.paste_invalid')}</p>}
        </Dialog>
    );
}
