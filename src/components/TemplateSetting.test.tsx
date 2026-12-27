// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act, within } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';
import { GlobalSettingContext } from '@/context/GlobalSetting';
import { initialState } from '@/reducer/setting';
import { DEFAULT_CHZZK_TEMPLATES, buildTemplates } from '@/render/chzzk-templates';
import '@/translate/i18n';
import { EditorView } from '@uiw/react-codemirror';

// fake-browser엔 i18n과 일부 runtime API가 없다.
vi.stubGlobal('browser', {
    ...fakeBrowser,
    i18n: { getMessage: () => '' },
    runtime: { ...fakeBrowser.runtime, getURL: (p: string) => p, getManifest: () => ({ version: '0.0.0' }) },
});
const { default: TemplateSetting } = await import('./TemplateSetting');

function renderPage(custom: 'on' | 'off' = 'on') {
    const dispatch = vi.fn();
    render(
        <GlobalSettingContext.Provider value={{ globalSetting: { ...initialState, chzzkCustomTemplate: custom }, dispatchGlobalSetting: dispatch }}>
            <TemplateSetting />
        </GlobalSettingContext.Provider>,
    );
    return { dispatch };
}

// CodeMirror 편집기는 textarea가 아니라 contenteditable이다 — EditorView로 직접 읽고 쓴다.
const view = () => EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)!;
const editorValue = () => view().state.doc.toString();
const openEditor = async () => fireEvent.click(await screen.findByRole('button', { name: /HTML/ }));
const closeEditor = () => fireEvent.click(screen.getByRole('button', { name: /^(닫기|Close)$/ }));
const typeTemplate = (value: string) => act(() => {
    view().dispatch({ changes: { from: 0, to: view().state.doc.length, insert: value } });
});

/** 고른 부분의 설정 칸 */
const inspector = (name: RegExp) => screen.getByRole('region', { name });

/** 고르기 상자(Radix Select) — 키보드로 펼치고 항목을 고른다 */
async function pickOption(trigger: HTMLElement, name: RegExp) {
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const option = await screen.findByRole('option', { name });
    fireEvent.keyDown(option, { key: 'Enter' });
}

describe('TemplateSetting', () => {
    beforeEach(() => fakeBrowser.reset());
    afterEach(cleanup);

    it('기본 템플릿으로 시작하고 샘플 채팅을 미리보기에 그린다', async () => {
        renderPage();
        expect(document.querySelector('.cm-editor')).toBeNull();   // 처음엔 부분 설정이다
        await openEditor();
        await waitFor(() => expect(editorValue()).toBe(DEFAULT_CHZZK_TEMPLATES.chat));
        expect(document.querySelectorAll('.tbc-chat').length).toBeGreaterThan(0);
        expect(document.querySelector('details.tbc-chat-cleanbot')).not.toBeNull();
    });

    it('꺼져 있으면 켜는 버튼과 설명만 보인다. AI 입력도 숨긴다', async () => {
        renderPage('off');
        expect(await screen.findByRole('button', { name: /채팅 스타일 사용|Render with template/ })).toBeTruthy();
        expect(screen.getAllByRole('button')).toHaveLength(1);
        expect(document.querySelector('.tbcv2-ask')).toBeNull();
        expect(screen.queryByRole('switch')).toBeNull();
        expect(screen.queryByRole('button', { name: /HTML/ })).toBeNull();
        expect(document.querySelectorAll('.tbc-chat').length).toBe(0);
    });

    it('열어 둔 동안 팝업이나 수집 창에서 바꾼 스타일을 따라가고, 옛 값으로 덮어쓰지 않는다', async () => {
        renderPage();
        await waitFor(() => expect(document.querySelectorAll('.tbc-chat').length).toBeGreaterThan(0));
        const { DEFAULT_STYLE } = await import('@/render/chzzk-style');
        await act(async () => {
            await fakeBrowser.storage.local.set({
                chzzkTemplateStyle: { ...DEFAULT_STYLE, nick: { ...DEFAULT_STYLE.nick, size: 150 } },
                chzzkTemplates: buildTemplates({ layout: 'bubble', badges: true, size: 'normal' }),
            });
        });
        await waitFor(() => expect(document.querySelector('.tbc-chat-bubble')).not.toBeNull());
        await pickOption(await screen.findByRole('combobox', { name: /스타일 선택|Load a look/ }), /^(기본|Default)$/);
        await waitFor(async () => expect(((await fakeBrowser.storage.local.get('chzzkTemplateStyle')).chzzkTemplateStyle as any).nick.size).toBe(100));
    });

    it('버튼으로 켜고 스위치로 끈다', async () => {
        const { dispatch } = renderPage('off');
        fireEvent.click(await screen.findByRole('button', { name: /채팅 스타일 사용|Render with template/ }));
        expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CHZZK_CUSTOM_TEMPLATE', payload: 'on' });
        cleanup();
        const on = renderPage();
        fireEvent.click(await screen.findByRole('switch', { name: /채팅 스타일 사용|Render with template/ }));
        expect(on.dispatch).toHaveBeenCalledWith({ type: 'SET_CHZZK_CUSTOM_TEMPLATE', payload: 'off' });
    });

    it('편집하면 미리보기가 바뀌고, 저장하면 기본값과 다른 종류만 저장한다', async () => {
        renderPage();
        await openEditor();
        await waitFor(() => expect(editorValue()).toBe(DEFAULT_CHZZK_TEMPLATES.chat));
        typeTemplate('<b class="mine">{{nickname}}</b>');
        expect(document.querySelector('.mine')).not.toBeNull();
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /저장|Save/ })); });
        const stored = await fakeBrowser.storage.local.get('chzzkTemplates');
        expect(stored.chzzkTemplates).toEqual({ chat: '<b class="mine">{{nickname}}</b>' });
    });

    it('문법 오류면 줄·칸과 함께 알리고 저장을 막는다', async () => {
        renderPage();
        await openEditor();
        await waitFor(() => expect(editorValue()).toBe(DEFAULT_CHZZK_TEMPLATES.chat));
        typeTemplate('a\nbc{{#badges}}');
        expect(screen.getByRole('alert').textContent).toMatch(/2.*3/);
        expect((screen.getByRole('button', { name: /저장|Save/ }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('창 전체에서 배치를 고르면 네 종류를 바꾸고, 배지 숨김은 템플릿을 두고 스타일로 감춘다', async () => {
        renderPage();
        fireEvent.click(await screen.findByRole('button', { name: /창 전체|Whole window/ }));
        fireEvent.click(within(inspector(/창 전체|Whole window/)).getByRole('button', { name: /^(말풍선|Bubble)$/ }));
        await waitFor(() => expect(document.querySelector('.tbc-chat-bubble')).not.toBeNull());
        fireEvent.click(screen.getByRole('button', { name: /^(배지|Badges)$/ }));
        fireEvent.click(within(inspector(/^(배지|Badges)$/)).getByRole('button', { name: /^(숨김|Hide)$/ }));
        await waitFor(async () => {
            const r = await fakeBrowser.storage.local.get(['chzzkTemplates', 'chzzkTemplateStyle']);
            // 기본과 다른 종류(말풍선 일반 채팅)만 저장된다
            expect(r.chzzkTemplates).toEqual({ chat: buildTemplates({ layout: 'bubble', badges: true, size: 'normal' }).chat });
            expect(r.chzzkTemplateStyle?.badge.hide).toBe(true);
        });
        // 배지는 그려진 채로 CSS로 감춘다 — 이미 그려진 채팅에도 걸린다
        expect(document.querySelector('.tbc-chat-badge')).not.toBeNull();
        expect(document.querySelector('.tbc-styled')!.previousElementSibling!.textContent).toContain('.tbc-chat-badge { display: none; }');
    });

    it('말풍선에서 켠 배치를 말풍선 설정에서 바로 되돌린다', async () => {
        renderPage();
        fireEvent.click(await screen.findByRole('button', { name: /^(말풍선|Bubble)$/ }));
        fireEvent.click(within(inspector(/^(말풍선|Bubble)$/)).getByRole('button', { name: /^(말풍선|Bubble)$/ }));
        await waitFor(() => expect(document.querySelector('.tbc-chat-bubble')).not.toBeNull());
        fireEvent.click(within(inspector(/^(말풍선|Bubble)$/)).getByRole('button', { name: /^(한 줄|One line)$/ }));
        await waitFor(() => expect(document.querySelector('.tbc-chat-bubble')).toBeNull());
    });

    it('목록의 눈 버튼으로 숨기고, 끌어서 순서를 바꾼다', async () => {
        renderPage();
        const eye = await screen.findByRole('button', { name: /^(배지|Badges) / });
        expect(eye.getAttribute('aria-pressed')).toBe('true');
        fireEvent.click(eye);
        expect(eye.getAttribute('aria-pressed')).toBe('false');
        await waitFor(async () => expect((await fakeBrowser.storage.local.get('chzzkTemplateStyle')).chzzkTemplateStyle?.badge.hide).toBe(true));
        const rows = () => [...document.querySelectorAll<HTMLElement>('[draggable="true"]')];
        const names = () => rows().map(r => r.querySelector('button')!.textContent);
        const [time, badge, nick, text] = names();
        fireEvent.dragStart(rows()[2]);
        fireEvent.drop(rows()[0]);
        await waitFor(() => expect(names()).toEqual([nick, time, badge, text]));
        await waitFor(async () => {
            const { chat } = (await fakeBrowser.storage.local.get('chzzkTemplates')).chzzkTemplates;
            expect(chat.indexOf('tbc-chat-nick')).toBeLessThan(chat.indexOf('tbcv2-chat-time'));
        });
    });

    it('완성된 스타일에서 값을 바꾸면 사용자 지정으로 보인다', async () => {
        renderPage();
        const select = await screen.findByRole('combobox', { name: /스타일 선택|Load a look/ });
        expect(select.textContent).toMatch(/기본|Default/);
        fireEvent.click(screen.getByRole('button', { name: /^(이모티콘|Emotes?|Emoji) / }));
        await waitFor(() => expect(select.textContent).toMatch(/사용자 지정|Custom/));
    });

    it('부분 글꼴은 목록에서 고르고, 목록 첫 항목 끄기로 지운다', async () => {
        renderPage();
        fireEvent.click(await screen.findByRole('button', { name: /^(닉네임|Nickname)$/ }));
        const dialog = inspector(/^(닉네임|Nickname)$/);
        fireEvent.click(within(dialog).getByRole('button', { name: /^(글자|Text)$/ }));
        const font = within(dialog).getByRole('combobox', { name: /^(글꼴|Font)$/ });
        const nickFont = async () => (await fakeBrowser.storage.local.get('chzzkTemplateStyle')).chzzkTemplateStyle?.nick.font;
        await pickOption(font, /^(명조|Serif)$/);
        await waitFor(async () => expect(await nickFont()).toBe('serif'));
        await pickOption(font, /^(지정 안 함|Off)$/);
        await waitFor(async () => expect(await nickFont()).toBe('inherit'));
    });

    it('정해진 모양과 다른 HTML이면 HTML 편집 옆에 점이 붙는다', async () => {
        const dot = () => screen.getByRole('button', { name: /HTML/ }).querySelector('span[aria-hidden="true"]:not(.material-icons-round)');
        renderPage();
        await screen.findByRole('button', { name: /HTML/ });
        expect(dot()).toBeNull();
        cleanup();
        await fakeBrowser.storage.local.set({ chzzkTemplates: { chat: '<b>{{nickname}}</b>' } });
        renderPage();
        await waitFor(() => expect(dot()).not.toBeNull());
    });

    it('직접 고친 템플릿이 저장돼 있으면 편집기에 그대로, 배치는 선택 없이 보인다', async () => {
        await fakeBrowser.storage.local.set({ chzzkTemplates: { chat: '<b>{{nickname}}</b>' } });
        renderPage();
        await openEditor();
        await waitFor(() => expect(editorValue()).toBe('<b>{{nickname}}</b>'));
        closeEditor();
        fireEvent.click(screen.getByRole('button', { name: /창 전체|Whole window/ }));
        expect(within(inspector(/창 전체|Whole window/)).getByRole('button', { name: /^(한 줄|One line)$/ }).getAttribute('aria-pressed')).toBe('false');
    });

    it('직접 고친 템플릿은 묻고 나서 덮는다 — 취소하면 그대로', async () => {
        await fakeBrowser.storage.local.set({ chzzkTemplates: { chat: '<b>{{nickname}}</b>' } });
        renderPage();
        await openEditor();
        await waitFor(() => expect(editorValue()).toBe('<b>{{nickname}}</b>'));
        closeEditor();
        fireEvent.click(screen.getByRole('button', { name: /창 전체|Whole window/ }));
        fireEvent.click(within(inspector(/창 전체|Whole window/)).getByRole('button', { name: /^(두 줄|Two lines)$/ }));
        const ask = await screen.findByRole('dialog', { name: /덮어씁니다|overwrite/i });
        fireEvent.click(within(ask).getByRole('button', { name: /취소|Cancel/ }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: /덮어씁니다|overwrite/i })).toBeNull());
        await openEditor();
        expect(editorValue()).toBe('<b>{{nickname}}</b>');
    });

    it('스타일은 미리보기에 바로 걸리고 저장되며, 바꾼 부분에 점이 붙는다', async () => {
        renderPage();
        const chip = await screen.findByRole('button', { name: /채팅 줄|Chat line/ });
        expect(chip.querySelector('span')).toBeNull();
        fireEvent.click(chip);
        const [divider] = within(inspector(/채팅 줄|Chat line/)).getAllByRole('switch');
        fireEvent.click(divider);
        expect(document.querySelector('.tbc-styled')!.previousElementSibling!.textContent).toContain('.tbc-chat ~ .tbc-chat::after');
        expect(chip.querySelector('span')).not.toBeNull();
        await waitFor(async () => {
            const stored = (await fakeBrowser.storage.local.get('chzzkTemplateStyle')).chzzkTemplateStyle;
            expect(stored.line.divider).toBe(true);
        });
        fireEvent.click(screen.getByRole('button', { name: /기본값으로 초기화|Reset this part/ }));
        expect(document.querySelector('.tbc-styled')!.previousElementSibling!.textContent).not.toContain('.tbc-chat ~ .tbc-chat::after');
    });

    it('미리보기의 닉네임을 누르면 닉네임 설정이 열린다', async () => {
        renderPage();
        fireEvent.click(await screen.findByRole('button', { name: /창 전체|Whole window/ }));
        fireEvent.click(document.querySelector('.tbc-chat-nick')!);
        expect(inspector(/^(닉네임|Nickname)$/)).not.toBeNull();
    });

    it('시각 표시는 채팅 시간 표시 설정과 같은 값이다', async () => {
        const { dispatch } = renderPage();
        fireEvent.click(await screen.findByRole('button', { name: /^(시각|Time\w*)$/ }));
        fireEvent.click(within(inspector(/^(시각|Time\w*)$/)).getByRole('switch'));
        expect(dispatch).toHaveBeenCalledWith({ type: 'SET_CHAT_TIME', payload: 'on' });
    });

    it('완성된 모양을 고르면 템플릿과 스타일을 함께 바꾼다', async () => {
        renderPage();
        await pickOption(await screen.findByRole('combobox', { name: /스타일 선택|Load a look/ }), /^(좁은 간격|Compact)$/);
        await waitFor(async () => {
            const r = await fakeBrowser.storage.local.get(['chzzkTemplates', 'chzzkTemplateStyle']);
            // 좁은 간격: 템플릿은 기본(한 줄, 배지 있음)이라 저장할 게 없고 배지는 스타일로 숨긴다
            expect(r.chzzkTemplates ?? {}).toEqual({});
            expect(r.chzzkTemplateStyle.line.zebra).toBe(true);
            expect(r.chzzkTemplateStyle.badge.hide).toBe(true);
        });
    });

    it('미리보기에서 후원 채팅을 누르면 후원 HTML로 바뀐다', async () => {
        renderPage();
        await openEditor();
        await waitFor(() => expect(editorValue()).toBe(DEFAULT_CHZZK_TEMPLATES.chat));
        fireEvent.click(document.querySelector('.tbc-chat--donation')!);
        await waitFor(() => expect(editorValue()).toBe(DEFAULT_CHZZK_TEMPLATES.donation));
    });

    it('저장하지 않은 HTML은 닫았다 열어도 남고, 그동안 AI에 템플릿을 바꾸지 말라고 알린다', async () => {
        const send = vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValue({ ok: true } as never);
        renderPage();
        await openEditor();
        await waitFor(() => expect(editorValue()).toBe(DEFAULT_CHZZK_TEMPLATES.chat));
        typeTemplate('<b>{{nickname}}</b>');
        closeEditor();
        await openEditor();
        expect(editorValue()).toBe('<b>{{nickname}}</b>');
        fireEvent.click(document.querySelector('.tbcv2-ask-examples button')!);
        await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ example: 'nick', keepTemplate: true })));
        send.mockRestore();
    });

    it('스타일 코드 적용 — 붙여 넣은 코드의 모양과 스타일을 저장하고, 틀린 코드는 알린다', async () => {
        const { exportStyleCode, withStyle, DEFAULT_STYLE } = await import('@/render/chzzk-style');
        const code = await exportStyleCode(withStyle(DEFAULT_STYLE, { line: { zebra: true } }), {});
        renderPage();
        fireEvent.click(await screen.findByRole('button', { name: /^(공유|Share)$/ }));
        const dialog = await screen.findByRole('dialog', { name: /^(공유|Share)$/ });
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'TBC2:nope' } });
        fireEvent.click(within(dialog).getByRole('button', { name: /^(적용|Apply)$/ }));
        expect(await within(dialog).findByRole('alert')).not.toBeNull();
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: code } });
        fireEvent.click(within(dialog).getByRole('button', { name: /^(적용|Apply)$/ }));
        await waitFor(async () => {
            const stored = (await fakeBrowser.storage.local.get('chzzkTemplateStyle')).chzzkTemplateStyle;
            expect(stored?.line.zebra).toBe(true);
        });
    });
});
