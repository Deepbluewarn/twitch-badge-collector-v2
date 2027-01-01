// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import type { PlatformAdapter } from '@/platform';
import type { CollectedList } from '@/collect/collected-list';

vi.stubGlobal('browser', { runtime: { id: 't' }, i18n: { getMessage: (k: string) => k }, storage: { local: { get: async () => ({}) } } });
vi.mock('@/components/Extension/App', () => ({ default: () => null }));
const { FloatingContainer } = await import('./floatingContainer');

const roots = () => document.querySelectorAll('#tbc-floating-chzzk').length;
const tick = () => new Promise(r => setTimeout(r, 30));
afterEach(() => { document.body.innerHTML = ''; });

it('걷은 팝오버는 새 채팅이 와도 다시 생기지 않고, create로는 다시 생긴다', async () => {
    document.body.innerHTML = '<aside id="a"><header></header><div class="room"></div></aside>';
    const c = new FloatingContainer({ type: 'chzzk' } as PlatformAdapter, '#a', '.room', {} as CollectedList);
    const chat = async () => { document.querySelector('.room')!.append(document.createElement('p')); await tick(); };
    c.create();
    await vi.waitFor(() => expect(roots()).toBe(1));
    c.destroy();
    await chat();
    expect(roots()).toBe(0);
    c.create();
    await vi.waitFor(() => expect(roots()).toBe(1));
    c.destroy();
});

it('보이는 탭이 비면 막대의 이전 채팅은 지우고 막대는 남긴다. 채팅이 모두 비면 막대도 숨긴다', async () => {
    document.body.innerHTML = '<aside id="a"><header></header><div class="room"></div></aside>';
    const c = new FloatingContainer({ type: 'chzzk' } as PlatformAdapter, '#a', '.room', {} as CollectedList);
    c.create();
    const bar = () => document.querySelector<HTMLElement>('.tbcv2-float-bar')!;
    await vi.waitFor(() => expect(bar()).toBeTruthy());
    await tick();
    window.dispatchEvent(new CustomEvent('tbc-filtered-chat', { detail: { nickname: '닉', text: '이전 탭 채팅', time: 1 } }));
    await vi.waitFor(() => expect(bar().textContent).toContain('이전 탭 채팅'));
    window.dispatchEvent(new CustomEvent('tbc-tab-empty'));
    await vi.waitFor(() => expect(bar().textContent).toBe(''));
    expect(bar().style.display).toBe('flex');
    window.dispatchEvent(new CustomEvent('tbc-chats-cleared'));
    await vi.waitFor(() => expect(bar().style.display).toBe('none'));
    c.destroy();
});

it('가려진 채팅은 이모티콘으로 표시하지 않고, 같은 채팅을 다시 보낸 것은 안 읽은 수에 넣지 않는다', async () => {
    document.body.innerHTML = '<aside id="a"><header></header><div class="room"></div></aside>';
    const c = new FloatingContainer({ type: 'chzzk' } as PlatformAdapter, '#a', '.room', {} as CollectedList);
    c.create();
    const bar = () => document.querySelector<HTMLElement>('.tbcv2-float-bar')!;
    await vi.waitFor(() => expect(bar()).toBeTruthy());
    await tick();
    const send = (detail: object) => window.dispatchEvent(new CustomEvent('tbc-filtered-chat', { detail: { nickname: '닉', time: 1, ...detail } }));
    send({ text: '본문' });
    await vi.waitFor(() => expect(bar().textContent).toContain('본문'));
    const before = bar().textContent!;
    send({ text: '', covered: true, again: true });
    await vi.waitFor(() => expect(bar().textContent).toBe(before.replace('본문', '가려진 채팅입니다')));
    c.destroy();
});
