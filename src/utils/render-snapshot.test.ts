import { describe, expect, it, vi } from 'vitest';
import { absolutize, inlineUrls, matchable, xmlSafe } from './render-snapshot';

describe('render-snapshot', () => {
    it('상대 주소는 CSS 파일 기준으로 바꾸고 data:와 #은 둔다', () => {
        expect(absolutize('a{b:url(../x.png)} c{d:url("data:image/png;base64,A")} e{f:url(#m)}', 'https://a.test/css/s.css'))
            .toBe('a{b:url("https://a.test/x.png")} c{d:url("data:image/png;base64,A")} e{f:url(#m)}');
    });
    it('그림은 한 번만 받고, 못 받은 그림은 뺀다', async () => {
        const get = vi.fn(async (u: string) => u.includes('ok') ? 'data:ok' : null);
        expect(await inlineUrls('url(https://ok) url("https://ok") url(https://no)', get)).toBe('url("data:ok") url("data:ok") none');
        expect(get).toHaveBeenCalledTimes(2);
    });
    it('가상 요소를 떼고 남은 선택자로 본다', () => {
        expect(matchable('.a::before')).toBe('.a');
        expect(matchable('.a > ::after')).toBe('.a > *');
        expect(matchable('::selection')).toBe('*');
        expect(matchable('.a, ::after')).toBe('.a, *');
        expect(matchable('.a:has(.b)')).toBe('.a:has(.b)');
    });
    it('XML을 깨뜨리는 글자를 빼고 이모지는 둔다', () => {
        expect(xmlSafe('가\u0000\u000b나\ud83d\ude00다\ud83d라\udc00\n')).toBe('가나\ud83d\ude00다라\n');
    });
});
