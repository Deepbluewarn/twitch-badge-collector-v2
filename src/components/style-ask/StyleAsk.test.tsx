// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeBrowser } from '@webext-core/fake-browser';

const sendMessage = vi.fn();
vi.stubGlobal('browser', { ...fakeBrowser, i18n: { getMessage: (k: string) => k, getUILanguage: () => 'ko' }, runtime: { ...fakeBrowser.runtime, id: 'x', sendMessage } });
const { StyleAsk } = await import('./StyleAsk');

beforeEach(() => { fakeBrowser.reset(); sendMessage.mockReset(); });
afterEach(cleanup);
const asks = () => sendMessage.mock.calls.filter(c => c[0].type === 'tbc-style-ask');
const type = (v: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: v } });
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

it('처음에는 전송을 안내하고, 확인해야 보낸다. 다음부터는 바로 보낸다', async () => {
    sendMessage.mockImplementation(async m => {
        await fakeBrowser.storage.local.set({ styleJevHistory: m.type === 'tbc-style-ask' ? [{}] : [] });
        return { ok: true };
    });
    render(<StyleAsk />);
    type('닉네임 크게');
    await click('styleAskRun');
    await screen.findByText('styleAskNotice');
    expect(asks()).toHaveLength(0);
    await click('styleAskNoticeOk');
    await screen.findByText('styleAskDone');
    type('배지 크게');
    await click('styleAskRun');
    await waitFor(() => expect(asks()).toHaveLength(2));
    await click('styleAskUndo');
    await screen.findByText('styleAskUndone');
    expect(screen.queryByRole('button', { name: 'styleAskUndo' })).toBeNull();
});
it('되돌릴 것이 있으면 다시 열어도, 한도에 걸려도 되돌리기가 보인다', async () => {
    await fakeBrowser.storage.local.set({ styleJevHistory: [{}], filterJev: { styleQuota: { limit: { kind: 'user', resetAt: Date.now() + 60_000 } } } });
    sendMessage.mockResolvedValue({ ok: true });
    render(<StyleAsk />);
    await screen.findByText('styleAskLimit');
    await click('styleAskUndo');
    await waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'tbc-style-undo' }));
});
it('쿨타임 중에도 되돌리라는 말은 안내 없이 바로 한다', async () => {
    await fakeBrowser.storage.local.set({ filterJev: { styleQuota: { cooldownUntil: Date.now() + 9000 } } });
    sendMessage.mockResolvedValue({ ok: true, undone: true });
    render(<StyleAsk />);
    await screen.findByRole('button', { name: /styleAskRun \(/ });
    type('닉네임 크게');
    expect((screen.getByRole('button', { name: /styleAskRun/ }) as HTMLButtonElement).disabled).toBe(true);
    type('원래대로');
    await click(/styleAskRun/ as never);
    await screen.findByText('styleAskUndone');
});
it('필터 AI의 한도에 걸려도 스타일은 막히지 않는다', async () => {
    await fakeBrowser.storage.local.set({ filterJev: { quota: { limit: { kind: 'user', resetAt: Date.now() + 60_000 } } } });
    render(<StyleAsk />);
    type('닉네임 크게');
    await waitFor(() => expect((screen.getByRole('button', { name: 'styleAskRun' }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText('styleAskLimit')).toBeNull();
});
it('예시는 한도에 걸려도 전송 안내 없이 바로 적용하고, 쓰던 문장은 남긴다. 끝나면 입력칸으로 돌아간다', async () => {
    await fakeBrowser.storage.local.set({ filterJev: { styleQuota: { cooldownUntil: Date.now() + 9000 } } });
    sendMessage.mockResolvedValue({ ok: true });
    render(<StyleAsk />);
    type('쓰던 말');
    await click('styleAskEx_badge');
    await screen.findByText('styleAskDone');
    expect(asks().map(c => c[0])).toEqual([{ type: 'tbc-style-ask', example: 'badge' }]);
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('쓰던 말');
    expect(document.activeElement).toBe(screen.getByRole('textbox'));
});
it('실패하면 까닭을 보이고 입력한 문장은 남긴다', async () => {
    await fakeBrowser.storage.local.set({ styleJevNotice: true });
    sendMessage.mockResolvedValue({ ok: false, why: 'unclear' });
    render(<StyleAsk />);
    type('안녕');
    await click('styleAskRun');
    await screen.findByText('styleAskUnclear');
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('안녕');
    expect(screen.queryByRole('button', { name: 'styleAskUndo' })).toBeNull();
});
it('입력한 글자가 치지직 단축키로 새지 않고, Esc로 닫는다', () => {
    const host = vi.fn(), close = vi.fn();
    render(<div onKeyDown={host}><StyleAsk onClose={close} /></div>);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'm' });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(host).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
});
