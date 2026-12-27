import { onStorageChange } from '@/utils/extension-api';

/**
 * 치지직 고정 영역(진행 중인 미션, 예측, 고정 채팅)은 채팅 상자 맨 위(top: 0)에 떠서 아래 채팅을 덮는다.
 * 수집 창을 위에 두면 그 자리가 수집 창이라 맨 위 채팅이 가려진다(notes #69).
 * 치지직 화면은 건드리지 않고, 수집 창이 고정 영역 높이만큼 아래에서 시작하게 비킨다.
 * 일반 설정에서 켠 사람(chzzkClearFixedOverlay)과 채팅창 간소화를 켠 사람(slimChat)만. 기본은 치지직처럼 카드가 수집 창을 덮는다.
 *
 * 선택자는 OTA로 바꿀 수 있고(chatFixedOverlay), 없으면 아래 기본값. 채팅 상자의 자식만 본다.
 */
const FIXED = '[class*="_fixed_"]';
const SETTINGS = ['chzzkClearFixedOverlay', 'slimChat'];
/** 수집 창 안쪽(.tbcv2-local)이 이 값만큼 위 여백을 둔다(style.css) */
export const FIXED_INSET_VAR = '--tbcv2-fixed-inset';

function release(container: HTMLElement) {
    container.style.removeProperty(FIXED_INSET_VAR);
}

/** 지금 수집 창 여백을 한 번 맞춘다. 찾은 고정 영역을 돌려준다(없으면 null). */
export function syncFixedOverlay(type: string, selector: string, off: boolean): HTMLElement | null {
    const parent = document.getElementById(`tbc-${type}-chat-list-container`);
    const container = document.getElementById(`${type}-container`);
    const wrapper = document.getElementById(`tbc-${type}-chat-list-wrapper`);
    if (!container) return null;
    const fixed = off ? null : parent?.querySelector<HTMLElement>(`:scope > ${selector}`) ?? null;
    // 수집 창이 아래면(원래 목록이 맨 위) 고정 영역은 원래 채팅을 덮는다 — 치지직 화면 그대로
    if (!fixed || !wrapper || wrapper.offsetTop <= container.offsetTop) { release(container); return fixed; }
    // 채팅 상자가 position: relative라 offset 값이 곧 상자 안 위치
    const inset = Math.min(fixed.offsetTop + fixed.offsetHeight - container.offsetTop, container.offsetHeight);
    if (inset <= 0) { release(container); return fixed; }
    // 여백은 수집 창(flex 항목) 말고 그 안쪽에 둔다. 수집 창에 padding을 주면 막대 높이만큼 넘친 몫을
    // 나눠 줄일 때 비율이 달라져, 미션을 접고 펼칠 때마다 막대가 몇 px씩 움직인다
    container.style.setProperty(FIXED_INSET_VAR, `${inset}px`);
    return fixed;
}

/**
 * 막대를 끌 때와 미션을 접고 펼칠 때는 크기 변화(ResizeObserver)로 바로 따라가고, 고정 영역이 새로 생기거나
 * 위아래 배치가 바뀌는 건 1초마다 다시 찾아 맞춘다. 돌려준 함수를 부르면 멈추고 여백을 없앤다.
 */
export function keepCollectClearOfFixedOverlay(type: string, selector: string | undefined, isOff: () => boolean): () => void {
    const sel = selector ?? FIXED;
    const on = new Set<string>();
    browser.storage.local.get(SETTINGS).then(r => { SETTINGS.forEach(k => { if (r[k] === 'on') on.add(k); }); sync(); });
    const onSetting = (changes: Record<string, { newValue?: unknown }>) => {
        const keys = SETTINGS.filter(k => k in changes);
        if (!keys.length) return;
        keys.forEach(k => { if (changes[k].newValue === 'on') on.add(k); else on.delete(k); });
        sync();
    };
    const stopWatching = onStorageChange(onSetting);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => sync()) : null;
    const watched = new Set<Element>();
    const watch = (els: (Element | null)[]) => {
        if (!ro) return;
        const next = new Set(els.filter((e): e is Element => !!e));
        for (const e of watched) if (!next.has(e)) { ro.unobserve(e); watched.delete(e); }
        for (const e of next) if (!watched.has(e)) { ro.observe(e); watched.add(e); }
    };
    // 여백이 바뀌어도 수집 창 바깥 크기는 그대로라 관찰이 되풀이되지 않는다
    const sync = () => syncFixedOverlay(type, sel, !on.size || isOff());
    const tick = () => watch([document.getElementById(`${type}-container`), sync()]);
    tick();
    const t = window.setInterval(tick, 1000);
    return () => {
        window.clearInterval(t);
        ro?.disconnect();
        stopWatching();
        const container = document.getElementById(`${type}-container`);
        if (container) release(container);
    };
}
