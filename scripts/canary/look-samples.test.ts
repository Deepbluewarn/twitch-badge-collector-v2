import { describe, expect, it } from 'vitest';
import { parseChzzkPacket } from '@/platform/chzzk-socket';
import { CHZZK_MIRROR } from '@/render/chzzk-mirror';
import { LOOK_SAMPLES, samplePacket } from '../../ops/watch/look-samples.ts';

describe('예시', () => {
    it('따라 그리는 장식마다 있다', () => {
        for (const m of CHZZK_MIRROR) {
            const list = LOOK_SAMPLES.filter((s) => s.mirror === m.id);
            expect(list.length, m.id).toBeGreaterThan(0);
        }
    });
    it('확장이 채팅으로 읽는다', () => {
        for (const s of LOOK_SAMPLES) expect(parseChzzkPacket(samplePacket({ bdy: [{}] }, s, 1000))[0], s.id).toMatchObject({ type: s.type, message: s.msg });
        expect(new Set(LOOK_SAMPLES.map((s) => s.id)).size).toBe(LOOK_SAMPLES.length);
    });
});
