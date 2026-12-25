import { CHANNEL_OFF_CLASS, isChannelOffNow } from './channel-off-flag';

/**
 * 채팅창 간소화(slimChat): 라이브 채팅에서 채팅이 아닌 부분을 접는다. 일반 설정에서 켠 사람만.
 *  - 입력 영역: 아래 얇은 바로 여닫는다. 여닫은 상태를 기억한다.
 *  - 승부예측, 미션, 하이프 트레인 같은 위쪽 카드: 위 얇은 바로 여닫는다. 카드가 있을 때만 바가 있고, 방송에 들어올 때마다 접혀 있다.
 *  - 후원 순위 띠: 바 없이 숨긴다.
 * 고정 메시지처럼 아는 카드가 아닌 것은 그대로 둔다.
 *
 * 호스트가 그린 요소는 건드리지 않고 <style>로만 숨긴다. 바는 채팅 패널의 마지막 자식으로 붙이고 자리는
 * CSS order로 잡아, 호스트(React)가 자기 요소를 넣고 빼는 데 끼어들지 않는다.
 *
 * 입력 영역에는 포인트 버튼(통나무 파워, 채널 포인트 상자)이 있고, 이 확장(pointBoxAuto)과 다른 확장이 이를
 * 찾아 자동으로 누른다. display: none이나 visibility: hidden이면 보이는지 확인하고 누르는 확장이 멈추므로,
 * 크기와 화면 안 위치를 그대로 두고 자리만 비운 채 투명하게 한다. inert도 같은 이유로 쓰지 않는다.
 *
 * 선택자와 색은 플랫폼마다 넘긴다(chzzk/slim-chat.ts, twitch/slim-chat.ts). 못 찾으면 아무것도 숨기지 않는다.
 */
export interface SlimChatCard {
    /** 바에 쓸 이름(_locales 키) */
    label: string;
    selector: string;
    /** 카드 하나에 여러 개가 묶일 때 개수가 적힌 요소. 없으면 카드 수를 센다 */
    count?: string;
}

export interface SlimChatHost {
    /** 채팅 패널. 세로 flex이고 아래 요소들의 부모다 */
    panel: string;
    list: string;
    inputArea: string;
    ranking: string;
    /** 입력 영역 안에 뜨는 창(후원 창 등). 있으면 접혀 있어도 입력 영역을 보인다. 카드의 버튼으로도 열린다 */
    inputPopup?: string;
    /** 채팅 위에 뜨는 카드 */
    cards?: {
        /** 카드와 고정 메시지가 함께 들어가는 상자와 그 안의 항목. 항목이 모두 카드면 접을 때 상자째 숨긴다 */
        box: string;
        entries: string;
        items: SlimChatCard[];
        /** 접었을 때만 더할 규칙 [선택자, 선언] */
        folded?: [string, string][];
    };
    /** 호스트 CSS 변수. 호스트 테마를 그대로 따라간다 */
    colors: { line: string; text: string; hoverText: string; hoverBg: string; focus: string };
}

const SETTING = 'slimChat';
const INPUT_OPEN = 'slimChatInputOpen';
export const STYLE_ID = 'tbc-slim-chat-style';
export const CARDS_BAR_ID = 'tbc-slim-cards';
export const INPUT_BAR_ID = 'tbc-slim-input';

const ON = `html:not(.${CHANNEL_OFF_CLASS})`;
const INPUT_CSS = 'position: absolute !important; bottom: 0 !important; left: 0 !important; width: 100% !important; opacity: 0 !important; pointer-events: none !important;';

/** 변수가 없어지면 선은 투명하게, 글자는 물려받은 색으로 */
const barCss = (c: SlimChatHost['colors']) => `.tbc-slim-bar {
    flex: none; display: flex; align-items: center; justify-content: space-between;
    box-sizing: border-box; width: 100%; height: 28px; padding: 0 20px; border: 0;
    background: transparent; color: var(${c.text}, inherit); font-size: 12px; line-height: 1; cursor: pointer;
}
.tbc-slim-bar > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.4; }
#${CARDS_BAR_ID} { border-bottom: 1px solid var(${c.line}, transparent); }
#${INPUT_BAR_ID} { order: 2; border-top: 1px solid var(${c.line}, transparent); }
.tbc-slim-bar:hover { background: var(${c.hoverBg}, transparent); color: var(${c.hoverText}, inherit); }
.tbc-slim-bar:focus-visible { outline: 2px solid var(${c.focus}, currentColor); outline-offset: -2px; }
.tbc-slim-bar::after {
    content: ''; flex: none; width: 6px; height: 6px; margin: 0 3px; border: solid currentColor; border-width: 0 1.5px 1.5px 0;
    transform: translateY(-2px) rotate(45deg);
}
#${CARDS_BAR_ID}[aria-expanded="true"]::after,
#${INPUT_BAR_ID}[aria-expanded="false"]::after { transform: translateY(2px) rotate(225deg); }`;

const queryAll = (sel: string, root: ParentNode = document) => {
    try { return [...root.querySelectorAll<HTMLElement>(sel)]; } catch { return []; }
};

function makeBar(id: string, onClick: () => void): HTMLButtonElement {
    const bar = document.createElement('button');
    bar.type = 'button';
    bar.id = id;
    bar.className = 'tbc-slim-bar';
    bar.append(document.createElement('span'));
    // 누른 뒤 포커스가 바에 남으면 스페이스로 영상을 멈추려다 바를 다시 누르게 된다
    bar.addEventListener('mousedown', e => e.preventDefault());
    bar.addEventListener('click', onClick);
    return bar;
}

function updateBar(bar: HTMLButtonElement, label: string, open: boolean) {
    const text = bar.firstElementChild!;
    if (text.textContent !== label) text.textContent = label;
    if (bar.getAttribute('aria-expanded') !== String(open)) bar.setAttribute('aria-expanded', String(open));
}

/** 돌려준 함수는 감시를 멈춘다. disconnected면 원래대로 되돌리고, 새 스크립트에 넘기는 중이면 그대로 둔다. */
export function setupSlimChat(host: SlimChatHost): (disconnected: boolean) => void {
    const items = host.cards?.items ?? [];
    const closedInput = `:is(${host.inputArea})${host.inputPopup ? `:not(:has(${host.inputPopup}))` : ''}`;
    // 확장이 끊긴 뒤에는 읽을 수 없어 미리 읽어 둔다
    const msg = (key: string) => browser.i18n.getMessage(key as any);
    const inputLabel = msg('slimChatInput');
    const cardLabels = items.map(i => msg(i.label));

    let on = false;
    let inputOpen = false;
    let cardsOpen = false;
    let path = location.pathname;
    let timer: number | undefined;

    const inputBar = makeBar(INPUT_BAR_ID, () => {
        inputOpen = !inputOpen;
        browser.storage.local.set({ [INPUT_OPEN]: inputOpen }).catch(() => { /* 이미 끊김 */ });
        sync();
    });
    const cardsBar = makeBar(CARDS_BAR_ID, () => { cardsOpen = !cardsOpen; sync(); });

    const clear = () => {
        for (const id of [STYLE_ID, CARDS_BAR_ID, INPUT_BAR_ID]) document.getElementById(id)?.remove();
    };

    const place = (bar: HTMLElement, panel: Element | null, show: boolean) => {
        const old = document.getElementById(bar.id);
        // 업데이트 전 스크립트가 남긴 바는 눌러도 반응하지 않는다
        if (old && old !== bar) old.remove();
        if (!panel || !show) bar.remove();
        else if (bar.parentElement !== panel) panel.append(bar);
    };

    /** 규칙마다 따로 둔다. 선택자 하나가 깨져도 나머지는 산다 */
    const css = (onlyCards: boolean) => [
        barCss(host.colors),
        // 채팅과 그 뒤 요소(아래 광고 등)를 바보다 뒤로 보낸다. 채팅만 보내면 뒤 요소가 채팅 위로 올라온다
        `${ON} :is(${host.list}), ${ON} :is(${host.list}) ~ :not(.tbc-slim-bar) { order: 1; }`,
        `${ON} :is(${host.inputArea}), ${ON} :is(${host.inputArea}) ~ :not(.tbc-slim-bar) { order: 3 !important; }`,
        `${ON} :is(${host.ranking}) { display: none !important; }`,
        !inputOpen && `${ON} ${closedInput} { ${INPUT_CSS} }`,
        !inputOpen && `${ON} ${closedInput} * { pointer-events: none !important; }`,
        // 펼친 카드는 바 아래, 채팅 위에
        host.cards && `${ON} :is(${host.cards.box}) { order: 1; }`,
        ...items.map(i => `${ON} :is(${i.selector}) { ${cardsOpen ? 'order: 1;' : 'display: none !important;'} }`),
        ...(cardsOpen ? [] : host.cards?.folded ?? []).map(([sel, css]) => `${ON} :is(${sel}) { ${css} }`),
        // 카드만 있던 고정 영역은 여백까지 치운다
        !cardsOpen && onlyCards && `${ON} :is(${host.cards!.box}) { display: none !important; }`,
    ].filter(Boolean).join('\n');

    // 안 보이는 입력창에 Tab으로 들어가 모르는 사이 채팅을 보내지 않게 한다
    const dropFocus = (el: EventTarget | null) => {
        if (!on || inputOpen || isChannelOffNow() || !(el instanceof HTMLElement)) return;
        if (queryAll(closedInput).some(area => area.contains(el))) el.blur();
    };
    const onFocus = (e: FocusEvent) => dropFocus(e.target);

    function sync() {
        if (!on || isChannelOffNow()) { clear(); return; }
        if (path !== location.pathname) { path = location.pathname; cardsOpen = false; }
        const panel = document.querySelector(host.panel);
        const found = items.map(i => queryAll(i.selector));
        const cards = new Set(found.flat());
        const entries = host.cards ? queryAll(host.cards.entries) : [];
        const onlyCards = entries.length > 0 && entries.every(e => cards.has(e));

        // 개수는 여럿일 때만 쓴다
        const labels = items.flatMap((item, i) => {
            if (!found[i].length) return [];
            const n = item.count ? Number(found[i][0].querySelector(item.count)?.textContent?.match(/\d+/)?.[0]) : found[i].length;
            return [n > 1 ? `${cardLabels[i]} ${n}` : cardLabels[i]];
        });
        updateBar(cardsBar, labels.join(', '), cardsOpen);
        updateBar(inputBar, inputLabel, inputOpen);
        place(cardsBar, panel, cards.size > 0);
        place(inputBar, panel, queryAll(host.inputArea).length > 0);

        let style = document.getElementById(STYLE_ID);
        if (!style) {
            style = document.createElement('style');
            style.id = STYLE_ID;
            document.head.append(style);
        }
        const next = css(onlyCards);
        if (style.textContent !== next) style.textContent = next;
        dropFocus(document.activeElement);
    }

    const setOn = (next: boolean) => {
        on = next;
        window.clearInterval(timer);
        // 카드가 생기고 사라지는 것, 호스트가 채팅 패널을 새로 그리는 것을 따라간다. 숨기는 일은 CSS가 바로 한다
        if (on) timer = window.setInterval(sync, 1000);
        sync();
    };

    let stopped = false;
    let changed = false;
    const onSetting = (changes: Record<string, { newValue?: unknown }>) => {
        if (!(SETTING in changes)) return;
        changed = true;
        setOn(changes[SETTING].newValue === 'on');
    };
    document.addEventListener('focusin', onFocus, true);
    browser.storage.local.onChanged.addListener(onSetting);
    browser.storage.local.get([SETTING, INPUT_OPEN]).then(r => {
        if (stopped) return;
        inputOpen = r[INPUT_OPEN] === true;
        setOn(changed ? on : r[SETTING] === 'on');
    });

    return disconnected => {
        stopped = true;
        window.clearInterval(timer);
        document.removeEventListener('focusin', onFocus, true);
        if (disconnected) clear();
        try { browser.storage.local.onChanged.removeListener(onSetting); } catch { /* 이미 끊김 */ }
    };
}
