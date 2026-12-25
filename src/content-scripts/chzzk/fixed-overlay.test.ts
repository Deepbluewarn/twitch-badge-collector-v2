// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FIXED_INSET_VAR, keepCollectClearOfFixedOverlay, syncFixedOverlay } from './fixed-overlay';

const inset = (el: HTMLElement) => el.style.getPropertyValue(FIXED_INSET_VAR);

const SEL = '[class*="_fixed_"]';

// 일반 설정(chzzkClearFixedOverlay) 저장소 stub
const stored: Record<string, unknown> = {};
const listeners = new Set<(c: Record<string, { newValue?: unknown }>) => void>();
vi.stubGlobal('browser', {
    storage: {
        local: {
            get: async (keys: string[]) => Object.fromEntries(keys.map(k => [k, stored[k]])),
            onChanged: { addListener: (f: never) => listeners.add(f), removeListener: (f: never) => listeners.delete(f) },
        },
    },
});
function setSetting(v: 'on' | 'off') {
    stored.chzzkClearFixedOverlay = v;
    for (const f of listeners) f({ chzzkClearFixedOverlay: { newValue: v } });
}

/** happy-dom은 레이아웃을 계산하지 않아 offset 값이 늘 0 — 실측 배치를 흉내 낸다. */
function box(el: Element, top: number, height: number) {
    Object.defineProperty(el, 'offsetTop', { value: top, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: height, configurable: true });
}

/** 수집 창 위(0+461), 막대, 원래 목록(493+198). 고정 영역은 치지직대로 맨 위(0+fixedHeight) */
function setup(collectUp = true, fixedHeight = 251) {
    document.body.innerHTML = `
        <div id="tbc-chzzk-chat-list-container" class="_container_1li40_1 _exist_fixed_message_1li40_12">
            <div id="chzzk-container"></div>
            <div id="handle-container"></div>
            <div class="_fixed_1li40_16"></div>
            <div id="tbc-chzzk-chat-list-wrapper"></div>
        </div>`;
    const container = document.getElementById('chzzk-container')!;
    const wrapper = document.getElementById('tbc-chzzk-chat-list-wrapper')!;
    const fixed = document.querySelector<HTMLElement>('._fixed_1li40_16')!;
    if (collectUp) { box(container, 0, 461); box(wrapper, 493, 198); }
    else { box(wrapper, 0, 461); box(container, 493, 198); }
    box(fixed, 0, fixedHeight);
    return { container, fixed };
}

describe('syncFixedOverlay', () => {
    it('수집 창이 위에 있으면 고정 영역 높이만큼 수집 창 내용을 내린다', () => {
        const { container, fixed } = setup();
        expect(syncFixedOverlay('chzzk', SEL, false)).toBe(fixed);
        expect(inset(container)).toBe('251px');
        // 여백을 수집 창(flex 항목) 자체에 주면 막대가 움직인다 — 변수만 넘긴다
        expect(container.style.paddingTop).toBe('');
    });

    it('치지직 고정 영역 자체는 건드리지 않는다', () => {
        const { fixed } = setup();
        syncFixedOverlay('chzzk', SEL, false);
        expect(fixed.getAttribute('style')).toBeNull();
    });

    it('미션을 접어 고정 영역이 줄면 여백도 준다', () => {
        const { container, fixed } = setup();
        syncFixedOverlay('chzzk', SEL, false);
        box(fixed, 0, 40);
        syncFixedOverlay('chzzk', SEL, false);
        expect(inset(container)).toBe('40px');
    });

    it('여백은 수집 창 높이를 넘지 않는다', () => {
        const { container } = setup(true, 600);
        syncFixedOverlay('chzzk', SEL, false);
        expect(inset(container)).toBe('461px');
    });

    it('수집 창이 아래면 여백을 두지 않는다', () => {
        const { container } = setup(false);
        syncFixedOverlay('chzzk', SEL, false);
        expect(inset(container)).toBe('');
    });

    it('고정 영역이 사라지거나 꺼진 채널이면 여백을 없앤다', () => {
        const { container, fixed } = setup();
        syncFixedOverlay('chzzk', SEL, false);
        expect(syncFixedOverlay('chzzk', SEL, true)).toBeNull();
        expect(inset(container)).toBe('');

        syncFixedOverlay('chzzk', SEL, false);
        fixed.remove();
        syncFixedOverlay('chzzk', SEL, false);
        expect(inset(container)).toBe('');
    });

    it('채팅 상자 자식이 아닌 _fixed_는 보지 않는다', () => {
        const { container, fixed } = setup();
        fixed.remove();
        const inner = document.createElement('div');
        inner.className = '_fixed_inner_1';
        box(inner, 0, 100);
        container.appendChild(inner);
        expect(syncFixedOverlay('chzzk', SEL, false)).toBeNull();
        expect(inset(container)).toBe('');
    });
});

describe('keepCollectClearOfFixedOverlay', () => {
    beforeEach(() => { vi.useFakeTimers(); delete stored.chzzkClearFixedOverlay; delete stored.slimChat; });
    afterEach(() => { vi.useRealTimers(); listeners.clear(); });

    it('기본은 치지직 그대로 — 설정을 켜지 않으면 여백을 두지 않는다', async () => {
        const { container } = setup();
        keepCollectClearOfFixedOverlay('chzzk', undefined, () => false);
        await vi.advanceTimersByTimeAsync(1000);
        expect(inset(container)).toBe('');
    });

    it('설정을 켜고 끄면 바로 따라간다', async () => {
        const { container } = setup();
        keepCollectClearOfFixedOverlay('chzzk', undefined, () => false);
        await vi.advanceTimersByTimeAsync(0);
        setSetting('on');
        expect(inset(container)).toBe('251px');
        setSetting('off');
        expect(inset(container)).toBe('');
    });

    it('채팅창 간소화를 켠 사람도 비킨다', async () => {
        const { container } = setup();
        stored.slimChat = 'on';
        keepCollectClearOfFixedOverlay('chzzk', undefined, () => false);
        await vi.advanceTimersByTimeAsync(0);
        expect(inset(container)).toBe('251px');
        for (const f of listeners) f({ slimChat: { newValue: 'off' } });
        expect(inset(container)).toBe('');
    });

    it('나중에 뜬 고정 영역도 맞추고, 멈추면 여백을 없앤다', async () => {
        const { container, fixed } = setup();
        fixed.remove();
        stored.chzzkClearFixedOverlay = 'on';
        const stop = keepCollectClearOfFixedOverlay('chzzk', undefined, () => false);
        await vi.advanceTimersByTimeAsync(0);
        expect(inset(container)).toBe('');

        document.getElementById('tbc-chzzk-chat-list-container')!.appendChild(fixed);
        vi.advanceTimersByTime(1000);
        expect(inset(container)).toBe('251px');

        stop();
        expect(inset(container)).toBe('');
    });
});
