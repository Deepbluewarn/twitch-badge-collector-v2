import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, Segmented, Select, Switch, TextArea } from '@/ui';
import { useGlobalSettingContext } from '@/context/GlobalSetting';
import { setChatTime, setChzzkCustomTemplate } from '@/reducer/setting';
import { renderChzzkChat } from '@/render/chzzk-render';
import { DEFAULT_CHZZK_TEMPLATES, DEFAULT_LOOK, arrangeOf, buildTemplates, detectLook, withArrange, type ChzzkTemplates, type TemplateLook } from '@/render/chzzk-templates';
import type { ChzzkChatKind } from '@/render/chzzk-chat-view';
import { TEMPLATE_KINDS, saveTemplates, useStoredTemplatesState, validateTemplate } from '@/render/template-store';
import { markUsage } from '@/telemetry/usage-mark';
import { TEMPLATE_SAMPLES } from '@/render/template-samples';
import {
    DEFAULT_STYLE, PRESETS, ensureStyleFont, exportStyleCode, importStyleCode, presetTemplates, saveStyle,
    styleCss, templatesToStore, useStoredStyleState, withStyle, type PartStyle, type TemplateStyle,
} from '@/render/chzzk-style';
import { PartControls, partLookDefaults, partModified, partOf, type LookChange, type Part } from './template/StyleParts';
import { PartList } from './template/PartList';
import { HtmlEditor } from './template/HtmlEditor';
import { SettingsCard, settingsClass as ui } from './settings/SettingsUI';
import { StyleAsk } from './style-ask/StyleAsk';
import { useConfirm } from '@/ui/useConfirm';
import s from './TemplateSetting.module.css';

/** 페이지 테마(<html data-theme>)가 어두운지. 바뀌면 따라간다. */
function useDocumentDark(): boolean {
    const read = () => document.documentElement.dataset.theme === 'dark';
    const [dark, setDark] = useState(read);
    useEffect(() => {
        const obs = new MutationObserver(() => setDark(read()));
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        setDark(read());
        return () => obs.disconnect();
    }, []);
    return dark;
}

/** 미리보기 채팅 — 실제 모아보기처럼 종류를 섞는다. marker는 그 채팅을 모은 필터의 표시 색. */
const S = TEMPLATE_SAMPLES;
const PREVIEW_MIX: { chat: (typeof S.chat)[number]['chat']; marker?: string }[] = [
    { chat: S.chat[0].chat, marker: '#FFC107' },
    { chat: S.chat[1].chat, marker: '#4da3ff' },
    { chat: S.chat[6].chat },
    { chat: S.chat[2].chat },
    { chat: S.donation[0].chat, marker: '#FFC107' },
    { chat: S.chat[3].chat },
    { chat: S.subscription[0].chat, marker: '#ff7ab6' },
    { chat: S.chat[4].chat },
    { chat: S.gift[0].chat },
    { chat: S.donation[2].chat },
    { chat: S.donation[3].chat },
    { chat: S.chat[5].chat },
];

/**
 * 수집 창처럼 그린 미리보기. 누르면 그 부분과 채팅 종류를 알리고(onPick), part가 있으면(부분 설정) 마우스를 올린 부분 이름을 띄운다.
 * 렌더러가 만든 요소를 그대로 붙인다 — 이미 sanitize된 요소다.
 */
function Preview({ templates, style, dark, chatTime, part, onPick }: {
    templates: ChzzkTemplates; style: TemplateStyle; dark: boolean; chatTime: boolean;
    part: Part | null; onPick: (p: Part, kind: ChzzkChatKind) => void;
}) {
    const { t } = useTranslation();
    const ref = useRef<HTMLDivElement>(null);
    const [hover, setHover] = useState<{ p: Part; x: number; y: number } | null>(null);

    useEffect(() => {
        const box = ref.current;
        if (!box) return;
        box.replaceChildren();
        PREVIEW_MIX.forEach(({ chat, marker }, i) => {
            const el = renderChzzkChat(chat, { templates });
            if (marker) {
                el.classList.add('tbc-chat--marked');
                el.style.setProperty('--tbc-marker-color', marker);
            }
            if (i % 2) el.classList.add('tbc-chat--alt');
            box.append(el);
        });
    }, [templates]);

    const css = useMemo(() => styleCss(style), [style]);
    return (
        // 렌더러 CSS가 쓰는 클래스: theme_dark(닉네임 색), tbcv2_chatTime_on/off(시각 표시)
        <div className={`${dark ? 'theme_dark' : ''} ${s.previewStage}`}>
            <style>{css}</style>
            <div
                ref={ref}
                data-part={part ?? undefined}
                className={`tbc-styled ${chatTime ? 'tbcv2_chatTime_on' : 'tbcv2_chatTime_off'} ${s.preview} ${dark ? s.previewDark : s.previewLight}`}
                onClick={e => {
                    e.preventDefault();   // 클린봇 <details>가 펼쳐지지 않게
                    const target = e.target as HTMLElement;
                    const kind = (['donation', 'subscription', 'gift'] as const).find(k => target.closest(`.tbc-chat--${k}`));
                    onPick(partOf(target), kind ?? 'chat');
                }}
                onMouseMove={e => setHover({ p: partOf(e.target as HTMLElement), x: e.clientX, y: e.clientY })}
                onMouseLeave={() => setHover(null)}
            />
            {part && hover && <div className={s.hoverLabel} style={{ left: hover.x + 14, top: hover.y + 14 }}>{t(`template.parts.${hover.p}`)}</div>}
        </div>
    );
}

const STYLE_SAVE_DELAY = 250;

export default function TemplateSetting() {
    const { t } = useTranslation();
    const { globalSetting, dispatchGlobalSetting } = useGlobalSettingContext();
    const { templates: stored, loaded } = useStoredTemplatesState();
    const { style: storedStyle, loaded: styleLoaded } = useStoredStyleState();
    const [kind, setKind] = useState<ChzzkChatKind>('chat');
    const [drafts, setDrafts] = useState<ChzzkTemplates>(DEFAULT_CHZZK_TEMPLATES);
    const [style, setStyleState] = useState<TemplateStyle>(DEFAULT_STYLE);
    const [dark, setDark] = useState(true);
    const [savedAt, setSavedAt] = useState<number | null>(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const [shareOpen, setShareOpen] = useState(false);
    const [applyInput, setApplyInput] = useState('');
    const [applyError, setApplyError] = useState('');
    const applyCode = async () => {
        const r = await importStyleCode(applyInput);
        if (!r) { setApplyError(t('template.share_invalid')); return; }
        if (await replaceTemplates({ ...DEFAULT_CHZZK_TEMPLATES, ...r.templates }, false)) setStyle(r.style);
        setShareOpen(false);
    };
    const [part, setPart] = useState<Part>('nick');
    const lastStoredRef = useRef<ChzzkTemplates | null>(null);
    const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [confirm, confirmDialog] = useConfirm();

    useEffect(() => { document.title = `${t('template.title')} - TBC`; }, []);

    // 저장된 값을 따라간다. 팝업이나 수집 창에서 AI로 바꾼 것을 여기 옛 값으로 덮어쓰지 않게.
    // 저장하지 않은 HTML 편집과, 아직 저장 전인 스타일 변경은 덮지 않는다.
    useEffect(() => {
        if (!loaded) return;
        const next = { ...DEFAULT_CHZZK_TEMPLATES, ...stored };
        const prev = lastStoredRef.current;
        lastStoredRef.current = next;
        setDrafts(d => !prev || TEMPLATE_KINDS.every(k => d[k] === prev[k]) ? next : d);
    }, [stored, loaded]);
    useEffect(() => {
        if (styleLoaded && saveTimer.current === undefined) setStyleState(storedStyle);
    }, [storedStyle, styleLoaded]);
    useEffect(() => ensureStyleFont(style), [style]);

    const current = { ...DEFAULT_CHZZK_TEMPLATES, ...stored };
    const dirty = TEMPLATE_KINDS.some(k => drafts[k] !== current[k]);
    const validations = useMemo(
        () => Object.fromEntries(TEMPLATE_KINDS.map(k => [k, validateTemplate(drafts[k])])) as Record<ChzzkChatKind, ReturnType<typeof validateTemplate>>,
        [drafts],
    );
    const allValid = TEMPLATE_KINDS.every(k => validations[k].ok);
    const custom = globalSetting.chzzkCustomTemplate === 'on';
    const chatTime = globalSetting.chatTime === 'on';
    const pageDark = useDocumentDark();
    const look = useMemo(() => detectLook(drafts), [drafts]);
    // 값 목록을 고르는 동안의 빈 {{}}는 그리지 않는다. 문법 오류 중엔 저장된(또는 기본) 템플릿으로 보여준다 — 렌더러와 같은 대체 규칙
    const previewTemplates = useMemo(
        () => Object.fromEntries(TEMPLATE_KINDS.map(k => [k, validations[k].ok ? drafts[k].replaceAll('{{}}', '') : current[k]])) as ChzzkTemplates,
        [drafts, validations, stored],
    );

    // 스타일은 고치는 대로 저장한다 — 열려 있는 치지직 탭의 모아보기가 바로 따라 바뀐다.
    const setStyle = useCallback((change: TemplateStyle | ((prev: TemplateStyle) => TemplateStyle)) => {
        setStyleState(prev => {
            const next = typeof change === 'function' ? change(prev) : change;
            clearTimeout(saveTimer.current);
            saveTimer.current = setTimeout(() => { saveTimer.current = undefined; markUsage('templateEdit'); saveStyle(next); }, STYLE_SAVE_DELAY);
            return next;
        });
    }, []);
    useEffect(() => () => clearTimeout(saveTimer.current), []);

    /** 템플릿 네 종류를 바꾸고 바로 저장한다. 직접 고친 템플릿을 덮을 때는 묻는다. */
    const replaceTemplates = async (next: ChzzkTemplates, ask = true) => {
        if (ask && !detectLook(drafts) && !await confirm({ title: t('template.confirm_overwrite'), confirmLabel: t('template.overwrite'), cancelLabel: t('common.cancel') })) return false;
        setDrafts(next);
        markUsage('templateEdit');
        await saveTemplates(templatesToStore(next));
        return true;
    };

    // 직접 고친 상태에서 구조를 고르면 나머지는 기본 모양에서 시작한다.
    const setLook = (change: LookChange) => {
        const next: TemplateLook = { ...(look ?? DEFAULT_LOOK), ...change, size: 'normal' };
        return replaceTemplates(buildTemplates(withArrange(next, arrangeOf(next))));
    };

    const applyPreset = async (id: string) => {
        const p = PRESETS.find(x => x.id === id);
        if (!p) return;
        if (!(await replaceTemplates({ ...DEFAULT_CHZZK_TEMPLATES, ...presetTemplates(p) }))) return;
        setStyle(withStyle(DEFAULT_STYLE, p.style));
    };

    const resetPart = (p: Part) => {
        setStyle(prev => ({ ...prev, [p]: DEFAULT_STYLE[p] }));
        const lookDefaults = partLookDefaults(p);
        if (look && Object.keys(lookDefaults).length) setLook(lookDefaults);
    };

    const onSave = async () => {
        // 기본값과 같은 종류는 저장하지 않는다 — 나중에 기본 템플릿이 바뀌면 그대로 따라가게.
        markUsage('templateEdit');
        await saveTemplates(templatesToStore(drafts));
        setSavedAt(Date.now());
    };

    /** 지금 스타일과 같은 완성 스타일. 직접 바꿨으면 undefined */
    const preset = useMemo(() => {
        const [styleNow, templatesNow] = [JSON.stringify(style), JSON.stringify(templatesToStore(drafts))];
        return PRESETS.find(p => JSON.stringify(withStyle(DEFAULT_STYLE, p.style)) === styleNow && JSON.stringify(presetTemplates(p)) === templatesNow)?.id;
    }, [style, drafts]);
    const setPartStyle = (p: Part, change: PartStyle) => setStyle(prev => ({ ...prev, [p]: { ...prev[p], ...change } }));
    const showTime = (on: boolean) => dispatchGlobalSetting(setChatTime(on ? 'on' : 'off'));
    const copyCode = async () => {
        await navigator.clipboard.writeText(await exportStyleCode(style, templatesToStore(drafts)));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    // 저장된 값을 읽기 전엔 기본값을 저장된 것처럼 보이지 않게 그리지 않는다
    if (!loaded || !styleLoaded) return null;
    const setCustom = (on: boolean) => dispatchGlobalSetting(setChzzkCustomTemplate(on ? 'on' : 'off'));
    // 꺼져 있으면 무엇을 바꿔도 채팅에 보이지 않으니 켜는 버튼만 둔다
    if (!custom) return (
        <div className={`${ui.card} ${s.off}`}>
            <Button variant="primary" onClick={() => setCustom(true)}>{t('template.use_custom')}</Button>
            <p>{t('template.off_hint')}</p>
        </div>
    );
    return (
        <>
            {/* 제목(SettingLayout) 줄 오른쪽에 놓인다 */}
            <div className={s.power}>
                <Switch checked onChange={setCustom} label={t('template.use_custom')} />
            </div>
            <div className={s.toolbar}>
                <Select size="sm" value={preset ?? ''} className={s.presetSelect} onChange={applyPreset} aria-label={t('template.presets.title')}
                    options={[{ value: '', label: t('template.custom_look'), disabled: true }, ...PRESETS.map(p => ({ value: p.id, label: t(`template.presets.${p.id}`) }))]} />
                <Segmented size="sm" value={dark ? 'dark' : 'light'} onChange={m => setDark(m === 'dark')} label={t('template.preview')}
                    options={[
                        { value: 'dark' as const, label: t('template.preview_dark') },
                        { value: 'light' as const, label: t('template.preview_light') },
                    ]} />
                <div className={s.toolbarEnd}>
                    <Button size="sm" icon="ios_share" onClick={() => { setShareOpen(true); setApplyInput(''); setApplyError(''); }}>{t('template.share')}</Button>
                    <Button size="sm" icon="code" className={editorOpen ? s.pressed : ''} aria-pressed={editorOpen} onClick={() => setEditorOpen(o => !o)}>
                        {/* 정해진 모양과 다른 HTML이면(직접 고쳤거나 그런 스타일 코드를 적용했으면) 바꾼 부분처럼 점으로 알린다 */}
                        {t('template.edit_html')}{look === null && <span className={s.htmlDot} aria-hidden="true" />}
                    </Button>
                </div>
            </div>
            <div className={`${ui.card} ${s.studio}`} data-mode={editorOpen ? 'html' : 'parts'}>
                {/* 저장하지 않은 HTML이 있을 때 AI가 템플릿을 바꾸면 편집 중인 내용과 어긋난다 */}
                <div className={s.ask}><StyleAsk keepTemplate={dirty} /></div>
                {!editorOpen && (
                    <PartList part={part} onPick={setPart} style={style} look={look} chatTime={chatTime} setPartStyle={setPartStyle} setLook={setLook} setChatTime={showTime} />
                )}
                <div className={s.stage}>
                    <Preview templates={previewTemplates} style={style} dark={dark} chatTime={chatTime} part={editorOpen ? null : part}
                        onPick={(p, k) => editorOpen ? setKind(k) : setPart(p)} />
                </div>
                {!editorOpen && (
                    <section className={s.inspector} aria-labelledby="tbc-part-title">
                        <h2 id="tbc-part-title" className={s.subtitle}>{t(`template.parts.${part}`)}</h2>
                        <PartControls
                            key={part} part={part} style={style} look={look} chatTime={chatTime}
                            setPartStyle={change => setPartStyle(part, change)} setLook={setLook} setChatTime={showTime}
                        />
                        <Button variant="text" size="sm" className={s.reset} disabled={!partModified(part, style, look)} onClick={() => resetPart(part)}>
                            {t('template.style.reset_part')}
                        </Button>
                    </section>
                )}
                {editorOpen && (
                    <HtmlEditor kind={kind} onKind={setKind} drafts={drafts} setDrafts={setDrafts} validations={validations} dark={pageDark}
                        status={dirty ? t('template.unsaved') : savedAt ? t('template.saved') : ''}
                        canSave={dirty && allValid} onSave={onSave} onClose={() => setEditorOpen(false)} />
                )}
            </div>

            <Dialog open={shareOpen} onClose={() => setShareOpen(false)} title={t('template.share')} width="xs"
                actions={<>
                    <Button size="sm" onClick={() => setShareOpen(false)}>{t('common.cancel')}</Button>
                    <Button size="sm" variant="primary" disabled={!applyInput.trim()} onClick={() => void applyCode()}>{t('template.apply')}</Button>
                </>}>
                <div className={s.copyRow}>
                    <Button size="sm" icon="content_copy" onClick={copyCode}>{t('template.share_copy')}</Button>
                    <span className={ui.status} role="status">{copied ? t('template.share_copied') : ''}</span>
                </div>
                <TextArea rows={3} value={applyInput} placeholder="TBC2:…" aria-label={t('template.share_apply')}
                    onChange={e => { setApplyInput(e.target.value); setApplyError(''); }} className={s.applyInput} />
                {applyError && <div className={s.applyError} role="alert">{applyError}</div>}
            </Dialog>
            {confirmDialog}
        </>
    );
}
