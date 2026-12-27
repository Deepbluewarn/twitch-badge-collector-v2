/** 색 계산. 색은 #rrggbb 또는 #rrggbbaa */
export type Hsl = [h: number, s: number, l: number];
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');

export function toHsl(hex: string): Hsl {
    const [r, g, b] = rgb(hex);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    if (!d) return [0, 0, l];
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
export function fromHsl([h, s, l]: Hsl): string {
    const a = Math.min(1, s) * Math.min(l, 1 - l);
    const f = (n: number) => { const k = (n + h / 30) % 12; return byte(l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return `#${f(0)}${f(8)}${f(4)}`;
}
export const alphaOf = (hex: string) => hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1;
export const withAlpha = (hex: string, alpha: number) => alpha >= 0.995 ? hex.slice(0, 7) : hex.slice(0, 7) + byte(alpha);

function luminance(hex: string) {
    const [r, g, b] = rgb(hex).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
    const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
}
/** 이 배경 위에서 읽히는 글자색 */
export const inkOn = (bg: string) => contrast('#ffffff', bg) >= contrast('#111111', bg) ? '#ffffff' : '#111111';
/** 색감은 두고 배경과 구별될 때까지 밝기만 옮긴다 */
export function readableOn(color: string, bg: string, min = 3): string {
    const [h, s, l] = toHsl(color);
    const to = inkOn(bg) === '#ffffff' ? 1 : 0;
    for (let t = 0; t <= 1; t += 0.1) {
        const c = fromHsl([h, s, l + (to - l) * t]);
        if (contrast(c, bg) >= min) return c;
    }
    return inkOn(bg);
}
