import { describe, expect, it } from 'vitest';
import { CappedMap, CappedSet } from './capped';

describe('개수를 제한한 Set, Map', () => {
    it('넘으면 오래된 것부터 지운다', () => {
        const s = new CappedSet<string>(3), m = new CappedMap<string, number>(3);
        ['a', 'b', 'c', 'd', 'e'].forEach((k, i) => { s.add(k); m.set(k, i); });
        expect([...s]).toEqual(['c', 'd', 'e']);
        expect([...m]).toEqual([['c', 2], ['d', 3], ['e', 4]]);
    });

    it('이미 있는 것을 다시 넣으면 다른 것을 밀어내지 않는다', () => {
        const s = new CappedSet<string>(2), m = new CappedMap<string, number>(2);
        for (const k of ['a', 'b', 'b', 'b']) { s.add(k); m.set(k, 1); }
        expect([...s]).toEqual(['a', 'b']);
        expect([...m.keys()]).toEqual(['a', 'b']);
    });
});
