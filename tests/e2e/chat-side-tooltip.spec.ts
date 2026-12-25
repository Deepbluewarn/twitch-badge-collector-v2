import { covers, expect, test } from './harness';

/** 채팅창을 왼쪽에 두면 내비가 오른쪽 끝으로 간다. 항목 툴팁이 화면 밖으로 나가 잘리면 안 된다 */
for (const [label, width, cls] of [['펼친', 240, '_is_expanded_1'], ['접은', 82, '']] as const)
    test(`채팅창이 왼쪽이면 ${label} 내비의 툴팁이 항목 왼쪽에 온전히 뜬다`, covers('setting:chzzkChatSide'), async ({ ext, open }) => {
        await ext.set({ chzzkChatSide: 'left' });
        const { page } = await open('chzzk');
        // 2026-12-25 치지직의 내비 구조와 규칙
        await page.evaluate(([w, c]) => {
            document.head.insertAdjacentHTML('beforeend', `<style>
                #sidebar { position: fixed; left: 0; top: 60px; width: ${w}px; height: 600px; z-index: 9999; transform: translateY(0) }
                ._content_1 { overflow: auto; height: 100%; padding: 5px 20px 40px } ._content_1._show_tooltip_1 { margin-right: -200px; padding-right: 220px }
                ._item_1 { position: relative; display: flex; min-height: 42px; margin-top: 60px }
                ._tooltip_1 { position: absolute; top: 50%; left: 100%; transform: translateY(-50%); padding-left: 17px } ._is_expanded_1 ._tooltip_1 { padding-left: 5px }
                ._tooltip_inner_1 { width: 200px; height: 60px }</style>`);
            document.querySelector('#sidebar')!.innerHTML = `<div class="_content_1 _show_tooltip_1"><div class="_item_1 ${c}">항목<div class="_tooltip_1"><div class="_tooltip_inner_1">설명</div></div></div></div>`;
        }, [width, cls] as const);
        await expect(page.locator('html')).toHaveAttribute('data-tbc-chzzk-sidebar-swapped', '');
        const tip = page.locator('._tooltip_inner_1');
        await expect(tip).toBeInViewport({ ratio: 1 }); // 스크롤 상자에 잘린 것도 잡는다
        const [t, i] = [(await tip.boundingBox())!, (await page.locator('._item_1').boundingBox())!];
        expect(t.x + t.width).toBeLessThanOrEqual(i.x);
        expect(Math.round(i.width)).toBe(width - 40); // 항목 자리는 그대로
    });
