import { describe, it, expect } from 'vitest';
import { badgeShortName, formatBadgeName, splitBadgeName } from './badge-name';

describe('배지 이름', () => {
    it('첫 ":"에서 그룹과 이름을 나눈다(이름 자체에 ":"가 있는 배지)', () => {
        expect(splitBadgeName('역할: 스트리머')).toEqual({ group: '역할', name: '스트리머' });
        expect(splitBadgeName('이벤트: 시즌: 1')).toEqual({ group: '이벤트', name: '시즌: 1' });
        expect(splitBadgeName('스트리머')).toEqual({ name: '스트리머' });
    });

    it('만든 이름을 다시 나누면 그대로', () => {
        expect(splitBadgeName(formatBadgeName('역할', '파트너 마크'))).toEqual({ group: '역할', name: '파트너 마크' });
    });

    it('칩, 문장의 이름은 그룹을 빼고, 이름 없는 옛 조건은 값(주소)을 그대로', () => {
        expect(badgeShortName({ badgeName: '이벤트: 시즌: 1', value: 'x' })).toBe('시즌: 1');
        expect(badgeShortName({ value: 'https://a.b/c.png' })).toBe('https://a.b/c.png');
    });
});
