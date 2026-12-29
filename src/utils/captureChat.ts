import { captureChatsOf } from '@/reducer/setting';
import { markUsage } from '@/telemetry/usage-mark';
import { renderSnapshot } from './render-snapshot';

/**
 * 채팅 이미지 캡처.
 *
 * 고른 채팅만 담은 복사본을 화면 밖에 만들어 그린다. 수집 창은 건드리지 않으므로 저장하는 동안에도 스크롤되고
 * 새 채팅이 들어온다. 그리는 방법은 render-snapshot.ts.
 * 그림은 background가 받는다. 페이지에서 받으면 CORS로 막히고, 확장 background만 host_permissions로 받을 수 있다.
 */

interface FetchImageResponse {
    dataUrl?: string;
    error?: string;
}

async function fetchImageAsDataUrl(url: string): Promise<string | null> {
    try {
        const res = (await browser.runtime.sendMessage({
            type: 'fetchImageAsDataUrl',
            url,
        })) as FetchImageResponse | undefined;
        if (!res) {
            console.warn('[tbcv2 capture] no response from background', url);
            return null;
        }
        if (res.error) {
            console.warn('[tbcv2 capture] background fetch failed', url, res.error);
            return null;
        }
        return res.dataUrl ?? null;
    } catch (e) {
        console.warn('[tbcv2 capture] sendMessage threw', url, e);
        return null;
    }
}

async function downloadPng(dataUrl: string, filename: string): Promise<void> {
    const res = await browser.runtime.sendMessage({
        type: 'downloadDataUrl',
        dataUrl,
        filename,
    });
    if (res?.error) throw new Error(res.error);
}

/**
 * 한 PNG의 최대 높이(기기 픽셀). PNG 규격(약 21억)이 아니라 그리는 canvas가 한계다. Chrome은 65,535를 넘으면 실패한다.
 */
const MAX_IMAGE_HEIGHT = 60_000;

/** 채팅을 이미지마다 나눈다. 개수와 높이 가운데 먼저 닿는 쪽에서 끊는다. 돌려주는 값은 이미지마다의 채팅 수 */
export function splitForImages(heights: number[], perImage: number, maxHeight: number): number[] {
    const out: number[] = [];
    let count = 0, height = 0;
    for (const h of heights) {
        if (count > 0 && (count >= perImage || height + h > maxHeight)) {
            out.push(count);
            count = height = 0;
        }
        count++;
        height += h;
    }
    if (count > 0) out.push(count);
    return out;
}

interface CaptureOptions {
    container: HTMLElement;
    selectedKeys: Set<string>;
    keyAttr: string;
    filename: string;
    backgroundColor?: string;
    /** document.styleSheets에 나오지 않는 CSS (콘텐츠 스크립트의 CSS) */
    extraCss?: string;
}

type ToData = (url: string) => Promise<string | null>;

export async function captureChats(opts: CaptureOptions): Promise<void> {
    const { container, selectedKeys, keyAttr, filename } = opts;
    if (selectedKeys.size === 0) return;
    markUsage('capture');

    const { captureChatsPerImage } = await browser.storage.local.get('captureChatsPerImage');
    const rows = Array.from(container.querySelectorAll(`[${keyAttr}]`)).filter(el => selectedKeys.has(el.getAttribute(keyAttr)!));
    if (rows.length === 0) return;
    // 채팅 사이 여백까지 넉넉히 센다
    const heights = rows.map(el => el.getBoundingClientRect().height + 12);
    const counts = splitForImages(heights, captureChatsOf(captureChatsPerImage), MAX_IMAGE_HEIGHT / (window.devicePixelRatio || 1));

    // 그리는 사이 채팅이 밀려 나가도 고른 채팅이 빠지지 않게 복사본을 먼저 모두 만든다
    const stages: HTMLElement[] = [];
    let from = 0;
    for (const n of counts) {
        stages.push(copySelected(container, new Set(rows.slice(from, from + n).map(el => el.getAttribute(keyAttr)!)), keyAttr));
        from += n;
    }

    // 같은 그림(배지, 이모티콘)은 한 번만 받는다
    const cache = new Map<string, Promise<string | null>>();
    const toData: ToData = url => {
        if (!cache.has(url)) cache.set(url, fetchImageAsDataUrl(url));
        return cache.get(url)!;
    };
    for (let i = 0; i < stages.length; i++) {
        // 하나면 원본 파일명, 여럿이면 _1, _2
        const name = stages.length === 1 ? filename : filename.replace(/(\.png)?$/i, `_${i + 1}.png`);
        await captureStage(stages[i], container, name, toData, opts);
    }
}

/** 고른 채팅만 담은 복사본. 고르지 않은 채팅은 빈 껍데기로 남긴다(마지막 줄 같은 순서 규칙이 달라지지 않게) */
export function copySelected(container: HTMLElement, keys: Set<string>, keyAttr: string): HTMLElement {
    const copy = (node: Node): Node => {
        const out = node.cloneNode(false);
        if (out instanceof HTMLElement) {
            const key = out.getAttribute(keyAttr);
            if (key !== null && !keys.has(key)) {
                out.style.setProperty('display', 'none', 'important');
                return out;
            }
            // 선택 표시는 이미지에 넣지 않는다
            out.classList.remove('tbcv2-capture-selected', 'tbcv2-capture-mode');
        }
        node.childNodes.forEach(c => out.appendChild(copy(c)));
        return out;
    };
    return copy(container) as HTMLElement;
}

/** 좁은 창에서 줄임표로 잘리는 닉네임을 이미지에서는 다 보인다 */
const NO_ELLIPSIS_CLASS = 'tbcv2-capture-no-ellipsis';
const NO_ELLIPSIS_CSS = `
.${NO_ELLIPSIS_CLASS} * { text-overflow: clip !important; overflow: visible !important; max-width: none !important; }
.${NO_ELLIPSIS_CLASS} [class*="username"], .${NO_ELLIPSIS_CLASS} [class*="username"] * { white-space: nowrap !important; }
`;

async function captureStage(stage: HTMLElement, container: HTMLElement, filename: string, toData: ToData, opts: CaptureOptions): Promise<void> {
    stage.classList.add(NO_ELLIPSIS_CLASS);
    const place: Record<string, string> = {
        position: 'fixed', left: '-99999px', top: '0', height: 'auto', 'max-height': 'none', overflow: 'visible',
        'box-sizing': 'border-box', width: `${container.clientWidth}px`,
    };
    for (const [k, v] of Object.entries(place)) stage.style.setProperty(k, v, 'important');
    const style = document.createElement('style');
    style.textContent = NO_ELLIPSIS_CSS;
    await Promise.all(Array.from(stage.querySelectorAll('img'), async img => {
        const src = img.currentSrc || img.src;
        img.removeAttribute('srcset');
        img.removeAttribute('loading');
        if (!src || src.startsWith('data:')) return;
        const data = await toData(src);
        // 못 받은 그림은 비워 둔다. 자리는 CSS 크기로 남는다
        if (data) img.src = data; else img.removeAttribute('src');
    }));
    try {
        // 규칙과 상속이 그대로 걸리게 수집 창과 같은 자리에 둔다
        document.head.append(style);
        container.after(stage);
        await Promise.all(Array.from(stage.querySelectorAll('img[src]'), img => (img as HTMLImageElement).decode().catch(() => {})));
        const blob = await renderSnapshot(stage, { backgroundColor: opts.backgroundColor ?? '#0e0e10', toData, extraCss: opts.extraCss });
        // blob URL은 host origin에 묶여 Firefox가 거부한다. data URL로 바꿔 background에 넘긴다
        const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
        await downloadPng(dataUrl, filename);
    } finally {
        stage.remove();
        style.remove();
    }
}
