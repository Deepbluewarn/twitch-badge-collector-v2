// @vitest-environment happy-dom
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing';
import type { PlatformAdapter } from '@/platform';
import { createCollectedList, type CollectedList } from '@/collect/collected-list';

// 팝오버의 막대를 실제 수집 창, 수집 목록과 이어서 본다
vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => k } });
// happy-dom에는 없다. 스크롤을 따라가는 데만 쓴다
vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const { FloatingContainer } = await import('./floatingContainer');

let list: CollectedList, c: InstanceType<typeof FloatingContainer>;
const adapter = { type: 'chzzk', chatOrder: 'newest-top', getCurrentChannelId: () => 'a', getPageMode: () => 'live' } as unknown as PlatformAdapter;
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 150)); });
const add = (n: number) => act(async () => {
    const clone = document.createElement('div');
    clone.textContent = `글${n}`;
    list.add({ clone, key: `u${n}_${n}`, time: n, prevKey: '', arrival: n, nickname: '닉', text: `글${n}`, badges: [] });
});
const bar = () => document.querySelector<HTMLElement>('.tbcv2-float-bar')!;
const unread = () => document.querySelector('.tbcv2-float-unread')?.textContent ?? null;
const show = async () => { await act(async () => { c.create(); }); await settle(); };

beforeEach(() => {
    document.body.innerHTML = '<aside id="a"><header></header><div class="room"></div></aside>';
    list = createCollectedList({ order: 'newest-top', timed: true, channel: 'a' });
    c = new FloatingContainer(adapter, '#a', '.room', list);
});
afterEach(async () => { await act(async () => c.destroy()); document.body.innerHTML = ''; });

it('채팅이 있는 채로 뜨면 막대에 보이고, 안 읽은 것으로 세지 않는다', async () => {
    await add(1);
    await show();
    expect(bar().textContent).toBe('닉글1');
    expect(unread()).toBeNull();
});
it('닫혀 있는 동안 온 채팅만 세고, 열면 0이 된다', async () => {
    await show();
    await add(1);
    await add(2);
    expect(unread()).toBe('2');
    await act(async () => bar().click());
    expect(unread()).toBeNull();
    await add(3);
    expect(unread()).toBeNull();
    expect(bar().textContent).toBe('닉글3');
});
it('비우면 막대를 숨긴다', async () => {
    await show();
    await add(1);
    expect(bar().style.display).toBe('flex');
    await act(async () => list.clear());
    expect(bar().style.display).toBe('none');
    expect(unread()).toBeNull();
});
it('걷었다 다시 만들어도 최신 채팅이 보인다', async () => {
    await show();
    await add(1);
    await act(async () => c.destroy());
    await add(2);
    await show();
    expect(bar().textContent).toBe('닉글2');
    expect(unread()).toBeNull();
});
it('닫혀 있어도 채팅은 페이지에 그려져 있다 (업데이트 때 새 창이 읽는다)', async () => {
    await show();
    await add(1);
    expect(document.querySelectorAll('#tbc-floating-chzzk [data-tbc-chat-key]')).toHaveLength(1);
});
