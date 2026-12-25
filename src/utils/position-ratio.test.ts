import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from '@webext-core/fake-browser';
import { flipRatioOnPositionChange as flip } from './position-ratio';

vi.stubGlobal('browser', fakeBrowser);
const ratio = async () => (await fakeBrowser.storage.local.get('containerRatio')).containerRatio;

describe('수집 창 위치를 바꾸면 비율을 뒤집는다', () => {
    beforeEach(async () => { fakeBrowser.reset(); await fakeBrowser.storage.local.set({ containerRatio: 20 }); });

    it('위에서 아래로', async () => {
        await flip({ oldValue: 'up', newValue: 'down' });
        expect(await ratio()).toBe(80);
    });
    it('연달아 바꾸면 제자리', async () => {
        await Promise.all([flip({ oldValue: 'up', newValue: 'down' }), flip({ oldValue: 'down', newValue: 'up' })]);
        expect(await ratio()).toBe(20);
    });
    it('키가 처음 생겼거나 다른 설정이 바뀌면 그대로', async () => {
        await flip({ newValue: 'up' });
        await flip(undefined);
        expect(await ratio()).toBe(20);
    });
    it('비율이 없으면 기본값 30에서', async () => {
        await fakeBrowser.storage.local.remove('containerRatio');
        await flip({ oldValue: 'up', newValue: 'down' });
        expect(await ratio()).toBe(70);
    });
});
