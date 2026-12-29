import { describe, expect, it } from 'vitest';
import { captureChatsOf } from '@/reducer/setting';
import { splitForImages } from './captureChat';

describe('이미지 나누기', () => {
    it('개수로 나눈다', () => {
        expect(splitForImages(Array(250).fill(30), 100, 30000)).toEqual([100, 100, 50]);
        expect(splitForImages(Array(100).fill(30), 100, 30000)).toEqual([100]);
        expect(splitForImages([], 100, 30000)).toEqual([]);
    });
    it('개수가 남아도 높이를 넘으면 나눈다', () => {
        expect(splitForImages([400, 400, 400, 100], 100, 1000)).toEqual([2, 2]);
    });
    it('혼자서 높이를 넘는 채팅도 빠뜨리지 않는다', () => {
        expect(splitForImages([2000, 100, 2000], 100, 1000)).toEqual([1, 1, 1]);
    });
    it('저장값을 쓸 수 있는 개수로 바꾼다', () => {
        expect([undefined, null, 'x', 0, 50, '30', 99999].map(captureChatsOf)).toEqual([200, 200, 200, 200, 50, 30, 1000]);
    });
});
