import { describe, it, expect } from 'vitest';
import { hashFromLegacy } from './legacy-path';

const BASE = 'chrome-extension://abc/setting.html';

describe('설정 페이지 옛 주소', () => {
    it('?initialPath=를 해시 주소로 바꾸고 쿼리는 지운다', () => {
        expect(hashFromLegacy(`${BASE}?initialPath=archive`)).toBe(`${BASE}#/archive`);
        expect(hashFromLegacy(`${BASE}?initialPath=my-chats`)).toBe(`${BASE}#/my-chats`);
    });

    it('해시 주소는 그대로 둔다', () => {
        expect(hashFromLegacy(`${BASE}#/archive/chzzk%3Aabc%3Alive`)).toBeNull();
        expect(hashFromLegacy(BASE)).toBeNull();
    });

    it('옛 쿼리와 해시가 같이 있으면 해시를 따른다', () => {
        expect(hashFromLegacy(`${BASE}?initialPath=filter#/general`)).toBe(`${BASE}#/general`);
    });
});
