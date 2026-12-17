import { describe, it, expect } from 'vitest';
import type { AtomicFilterElement } from '@/interfaces/filter';
import { changeCategory, draftsToFilters, setRowText } from './draft';

const row = (over: Partial<AtomicFilterElement> = {}): AtomicFilterElement => ({ id: 'r', category: 'keyword', type: 'include', value: '안녕', ...over });

describe('changeCategory', () => {
    it('채팅 종류로 바꾸면 그 플랫폼 첫 종류, 벗어나면 빈 칸', () => {
        expect(changeCategory(row(), 'kind', 'twitch').value).toBe('bits');
        expect(changeCategory(row(), 'kind', 'chzzk').value).toBe('donation');
        expect(changeCategory(row({ category: 'kind', value: 'bits' }), 'keyword', 'twitch').value).toBe('');
    });

    it('그 밖에는 적던 글자를 이어 가고, 고른 사람은 뗀다', () => {
        const person = row({ category: 'name', value: '홍길동', userId: 'u1', userImage: 'img' });
        const next = changeCategory(person, 'keyword', 'chzzk');
        expect(next).toEqual({ id: 'r', category: 'keyword', type: 'include', value: '홍길동' });
        expect(changeCategory(row(), 'name', 'chzzk', '칸 글자').value).toBe('칸 글자');
    });

    it('줄 객체를 고치지 않는다', () => {
        const r = row({ userId: 'u1' });
        changeCategory(r, 'kind', 'chzzk');
        expect(r).toEqual(row({ userId: 'u1' }));
    });
});

describe('setRowText', () => {
    it('배지는 이름 칸, 나머지는 값 칸', () => {
        expect(setRowText(row({ category: 'badge', value: 'url', badgeName: '역할: 스트리머' }), '스트리머')).toMatchObject({ value: 'url', badgeName: '스트리머' });
        expect(setRowText(row(), '반가워').value).toBe('반가워');
    });
});

describe('draftsToFilters', () => {
    it('초안마다 필터 하나, 적용 채널은 모두에, 탭은 정한 초안만', () => {
        const list = draftsToFilters([
            { type: 'exclude', rows: [row()], note: '메모', tabId: 'don' },
            { type: 'include', rows: [row({ id: 'r2' })] },
        ], { id: 'c1', name: '채널' }, 'chzzk');
        expect(list.map(f => [f.filterType, f.filterNote, f.tabId, f.filterChannelId, f.platform])).toEqual([
            ['exclude', '메모', 'don', 'c1', 'chzzk'],
            ['include', '', undefined, 'c1', 'chzzk'],
        ]);
        expect(list[0].id).not.toBe(list[1].id);
        expect('tabId' in list[1]).toBe(false);
    });
});
