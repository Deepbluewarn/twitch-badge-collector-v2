/**
 * 화면의 요소를 PNG로 그린다. 요소와 그 요소에 걸리는 CSS 규칙을 SVG 문서 하나에 담아 브라우저가 그리게 한다.
 *
 * 요소마다 계산된 스타일을 복사하는 라이브러리(html-to-image)를 쓰지 않는 이유: 치지직은 CSS 변수가 2천 개 가까이
 * 있고 모든 요소에 상속되어, 채팅 30개를 그리는 데 속성을 약 80만 번 복사했다(100개에 21초, 그동안 페이지가 멈춤).
 * 규칙은 한 번만 넣으면 되므로 채팅 수가 늘어도 시간이 거의 늘지 않는다.
 */

export type ToDataUrl = (url: string) => Promise<string | null>;

const URL_RE = /url\((['"]?)([^'")]+)\1\)/g;
const isRemote = (url: string) => !/^(data:|#)/.test(url);

/** css 안의 상대 주소를 절대 주소로 */
export function absolutize(css: string, base: string): string {
    return css.replace(URL_RE, (m, _q, url: string) => {
        if (!isRemote(url)) return m;
        try { return `url("${new URL(url, base).href}")`; } catch { return m; }
    });
}

/** css 안의 그림 주소를 데이터로. SVG 그림 안에서는 바깥 주소를 불러올 수 없다. 못 받은 그림은 뺀다 */
export async function inlineUrls(css: string, toData: ToDataUrl): Promise<string> {
    const urls = [...new Set([...css.matchAll(URL_RE)].map(m => m[2]).filter(isRemote))];
    if (urls.length === 0) return css;
    const data = new Map(await Promise.all(urls.map(async u => [u, await toData(u)] as const)));
    return css.replace(URL_RE, (m, _q, url: string) => isRemote(url) ? (data.get(url) ? `url("${data.get(url)}")` : 'none') : m);
}

/** 가상 요소는 matches()로 볼 수 없으므로 떼고 본다. 떼고 빈 자리는 *로 */
export function matchable(selector: string): string {
    return selector.replace(/([\s>+~,(]?)(?:::[\w-]+(?:\([^)]*\))?|:(?:before|after|first-line|first-letter)\b)/g,
        (_m, before: string, at: number) => before || at === 0 ? `${before}*` : '');
}

/** 이 규칙이 그릴 요소(root 안)나 그 조상에 걸리는지 */
function hits(selector: string, root: Element, chain: Element[]): boolean {
    const test = (s: string) => root.querySelector(s) !== null || chain.some(e => e.matches(s));
    try { return test(selector) || (/:/.test(selector) && test(matchable(selector))); } catch { return true; }
}

const GROUP_BODY = /^[^{]*/;

/** 쓰이는 규칙만 고른다. 화면 너비 조건은 SVG 안에서 달라지므로 지금 화면으로 판정해 벗긴다 */
export function pickRules(rules: Iterable<CSSRule>, root: Element, chain: Element[], out: string[] = []): string[] {
    for (const rule of rules) {
        const inner = (rule as CSSGroupingRule).cssRules;
        if ('selectorText' in rule) {
            if (hits((rule as CSSStyleRule).selectorText, root, chain)) out.push(rule.cssText);
        } else if (/^@media\b/.test(rule.cssText)) {
            if (matchMedia((rule as CSSMediaRule).media.mediaText).matches) pickRules(inner, root, chain, out);
        } else if (/^@(font-face|keyframes|-webkit-keyframes|import|namespace|charset)\b/.test(rule.cssText)) {
            continue; // 그림 안에서는 웹폰트를 못 쓰고, 움직임은 필요 없다
        } else if (inner && /^@(layer|supports|container)\b/.test(rule.cssText)) {
            const picked = pickRules(inner, root, chain);
            // 빈 @layer도 남긴다. 층의 순서를 정한다
            if (picked.length || /^@layer\b/.test(rule.cssText)) out.push(`${GROUP_BODY.exec(rule.cssText)![0]}{${picked.join('\n')}}`);
        } else out.push(rule.cssText);
    }
    return out;
}

async function sheetRules(sheet: CSSStyleSheet, toData: ToDataUrl): Promise<Iterable<CSSRule>> {
    try { return sheet.cssRules; } catch { /* 다른 출처라 읽을 수 없다. 원문을 받아 읽는다 */ }
    const data = sheet.href ? await toData(sheet.href) : null;
    if (!data) return [];
    return parse(new TextDecoder().decode(Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), c => c.charCodeAt(0))));
}

function parse(css: string): CSSRuleList {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet.cssRules;
}

/** XML에 넣을 수 없는 글자. 하나라도 있으면 그림 전체가 깨진다 */
// eslint-disable-next-line no-control-regex
export const xmlSafe = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

/** XML 이름이 될 수 없는 속성(@click 등)을 뗀다 */
function dropBadAttributes(root: Element) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
        for (const a of [...el.attributes]) if (!a.namespaceURI && !/^[A-Za-z_][\w.-]*$/.test(a.name)) el.removeAttribute(a.name);
    }
}

/** 조상을 내용 없이 다시 세운다. 바깥 class에 기대는 규칙(.theme_dark 등)과 상속이 그대로 걸리게 */
function wrapInAncestors(node: Element, chain: Element[]): Element {
    let top = node;
    for (const el of chain) {
        const shell = el.cloneNode(false) as HTMLElement;
        shell.style.setProperty('display', 'contents', 'important');
        shell.style.setProperty('font-size', getComputedStyle(el).fontSize, 'important');
        shell.append(top);
        top = shell;
    }
    return top;
}

export interface SnapshotOptions {
    backgroundColor: string;
    toData: ToDataUrl;
    /** document.styleSheets에 나오지 않는 CSS(콘텐츠 스크립트가 넣은 것). 페이지 CSS보다 먼저 걸린다 */
    extraCss?: string;
}

/**
 * stage: 그릴 요소. 문서에 붙어 있어야 하고(크기를 재고 규칙을 고른다), 화면 밖에 있어도 된다. 고치지 않는다.
 * 안의 <img>는 미리 데이터 주소로 바꿔 두어야 한다.
 */
export async function renderSnapshot(stage: HTMLElement, { backgroundColor, toData, extraCss }: SnapshotOptions): Promise<Blob> {
    const box = stage.getBoundingClientRect();
    const width = Math.ceil(box.width), height = Math.ceil(box.height);
    if (!width || !height) throw new Error('nothing to draw');
    const chain: Element[] = [];
    for (let p = stage.parentElement; p; p = p.parentElement) chain.push(p);

    const rules: string[] = extraCss ? pickRules(parse(extraCss), stage, [stage, ...chain]) : [];
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]) {
        if (sheet.disabled || (sheet.media.mediaText && !matchMedia(sheet.media.mediaText).matches)) continue;
        const picked = pickRules(await sheetRules(sheet, toData), stage, [stage, ...chain]);
        if (picked.length) rules.push(absolutize(picked.join('\n'), sheet.href ?? document.baseURI));
    }
    const css = await inlineUrls(rules.join('\n'), toData);

    const copy = stage.cloneNode(true) as HTMLElement;
    // 화면 밖에 두려고 준 자리는 지운다
    for (const [k, v] of [['position', 'relative'], ['inset', 'auto'], ['margin', '0'], ['width', `${box.width}px`]]) copy.style.setProperty(k, v, 'important');
    for (const el of copy.querySelectorAll<HTMLElement>('[style*="url("]')) el.setAttribute('style', await inlineUrls(el.getAttribute('style')!, toData));
    const page = wrapInAncestors(copy, chain);
    dropBadAttributes(page);

    // :root 규칙과 rem은 SVG 문서의 맨 위 요소를 본다. html의 class와 글자 크기를 옮긴다
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    const html = document.documentElement;
    for (const a of html.attributes) if (/^(class|lang|data-[\w-]+)$/.test(a.name)) svg.setAttribute(a.name, a.value);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('style', `font-size:${getComputedStyle(html).fontSize} !important;display:block !important;margin:0 !important;padding:0 !important;background:none !important`);
    const style = document.createElementNS(NS, 'style');
    style.textContent = css;
    const body = document.createElementNS(NS, 'foreignObject');
    body.setAttribute('width', '100%');
    body.setAttribute('height', '100%');
    // 아이콘이 문서 다른 곳의 그림을 가리키면(<use href="#id">) 함께 담는다
    const defs = document.createElementNS(NS, 'defs');
    for (const id of new Set([...copy.querySelectorAll('use')].map(u => u.getAttribute('href') ?? u.getAttribute('xlink:href') ?? ''))) {
        const target = id.startsWith('#') && id.length > 1 ? document.getElementById(id.slice(1)) : null;
        if (target && !stage.contains(target)) defs.append(target.cloneNode(true));
    }
    body.append(page);
    svg.append(style, defs, body);

    const img = new Image();
    // blob: 주소로 넣으면 Chrome이 canvas를 읽지 못하게 막는다
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xmlSafe(new XMLSerializer().serializeToString(svg)))}`;
    await img.decode();
    const ratio = window.devicePixelRatio || 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d')!;
    // Firefox는 안에 든 그림과 그라데이션 글자를 첫 번째 그리기에서 빠뜨린다. 한 번 그려 준비시키고 다시 그린다
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    await new Promise(r => setTimeout(r, 50));
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('blob is null')), 'image/png'));
}
