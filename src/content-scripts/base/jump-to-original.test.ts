// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { findOriginal, jumpFrom, jumpRowOf, jumpToOriginal } from './jump-to-original';

const UID = 'a'.repeat(32);
const row = (key: string) => `<div data-tbc-chat-key="${key}"><span>x</span></div>`;
/** happy-dom에는 배치가 없어 스크롤 크기를 직접 정한다 */
function setup(type: string, rows: string[]) {
    document.body.innerHTML = `<div id="tbc-${type}-chat-list-wrapper" style="overflow-y: auto; display: flex; flex-direction: ${type === 'chzzk' ? 'column-reverse' : 'column'}">${rows.map(row).join('')}</div><div id="tbc-clone__${type}ui">${row('only-clone')}</div>`;
    const list = document.getElementById(`tbc-${type}-chat-list-wrapper`)!;
    Object.defineProperty(list, 'scrollHeight', { value: 1000 });
    Object.defineProperty(list, 'clientHeight', { value: 300 });
    return list;
}

describe('jump-to-original', () => {
    afterEach(() => { document.body.innerHTML = ''; window.getSelection()?.removeAllRanges(); });

    it('소켓 key(uid_time)와 host key 그대로, 둘 다 원본을 찾는다', () => {
        setup('chzzk', [`${UID}_100_r1`, `${UID}_1000_r2`]);
        expect(findOriginal('chzzk', `${UID}_100`)?.getAttribute('data-tbc-chat-key')).toBe(`${UID}_100_r1`);
        expect(findOriginal('chzzk', `${UID}_1000_r2`)?.getAttribute('data-tbc-chat-key')).toBe(`${UID}_1000_r2`);
        setup('twitch', ['m1', 'm2']);
        expect(findOriginal('twitch', 'm2')).toBeTruthy();
        expect(findOriginal('twitch', 'only-clone')).toBeNull();
    });

    it('안 그려진 채팅은 조금 올려 그려지면 찾는다', async () => {
        const list = setup('chzzk', [`${UID}_2_r`]);
        requestAnimationFrame(() => list.insertAdjacentHTML('beforeend', row(`${UID}_1_r`)));
        expect(await jumpToOriginal('chzzk', `${UID}_1`)).toBe('moved');
    });

    it('원본이 없으면 있던 자리로 되돌리고 아무 일도 하지 않는다', async () => {
        const list = setup('chzzk', [`${UID}_2_r`]);
        expect(await jumpToOriginal('chzzk', `${UID}_1`)).toBe('missing');
        expect(list.scrollTop).toBe(0);
        list.scrollTop = -200;
        expect(await jumpToOriginal('chzzk', `${UID}_1`)).toBe('missing');
        expect(list.scrollTop).toBe(-200);
    });

    it('트위치는 원본이 없으면 스크롤도 건드리지 않고, 있으면 올린 뒤에 휠 이벤트를 보낸다', async () => {
        const list = setup('twitch', ['m1']);
        list.scrollTop = 700;
        const seen: number[] = [];
        list.addEventListener('wheel', () => seen.push(list.scrollTop));
        expect(await jumpToOriginal('twitch', 'gone')).toBe('missing');
        expect([list.scrollTop, seen.length]).toEqual([700, 0]);
        expect(await jumpToOriginal('twitch', 'm1')).toBe('moved');
        // 맨 아래에서 24px보다 더 올라가 있어야 트위치가 멈춘다
        expect(700 - seen[0]).toBeGreaterThan(24);
    });

    it('치지직이 되돌리지 않게 한 번에 500px 넘게 올리지 않는다', async () => {
        const list = setup('chzzk', [`${UID}_1_r`]);
        list.scrollTop = -20;
        // 원본이 1500px 위에 있는 배치. 스크롤한 만큼 내려온다
        const at = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON() {} }) as DOMRect;
        list.getBoundingClientRect = () => at(0, 300);
        (list.firstElementChild as HTMLElement).getBoundingClientRect = () => at(135 - 1500 - (list.scrollTop + 20), 30);
        const tops = [list.scrollTop];
        let top = list.scrollTop;
        Object.defineProperty(list, 'scrollTop', { get: () => top, set: v => { top = v; tops.push(v); } });
        expect(await jumpToOriginal('chzzk', `${UID}_1`)).toBe('moved');
        expect(list.scrollTop).toBe(-1520);
        expect(Math.max(...tops.slice(1).map((t, i) => tops[i] - t))).toBeLessThanOrEqual(500);
    });

    it('올려 둔 동안 온 새 채팅이면 맨 아래로 내려 그려지게 한 뒤 찾는다', async () => {
        const list = setup('chzzk', [`${UID}_100_r`]);
        list.scrollTop = -300;
        let top = -300;
        Object.defineProperty(list, 'scrollTop', { get: () => top, set: v => {
            top = v;
            if (v === 0 && !findOriginal('chzzk', `${UID}_200`)) list.insertAdjacentHTML('afterbegin', row(`${UID}_200_r`));
        } });
        expect(await jumpToOriginal('chzzk', `${UID}_200`)).toBe('moved');
    });

    it('올려 둔 동안 오래되어 지워진 채팅을 누르면 보던 자리를 옮기지 않는다', async () => {
        const list = setup('chzzk', [`${UID}_100_r`]);
        list.scrollTop = -300;
        expect(await jumpToOriginal('chzzk', `${UID}_50`)).toBe('missing');
        expect(list.scrollTop).toBe(-300);
        const twitch = setup('twitch', ['m2']);
        document.getElementById('tbc-clone__twitchui')!.innerHTML = row('m1') + row('m2');
        twitch.scrollTop = 100;
        expect(await jumpToOriginal('twitch', 'm1')).toBe('missing');
        expect(twitch.scrollTop).toBe(100);
    });

    it('팝오버 모드처럼 원본 목록에 id가 없어도 찾는다', async () => {
        document.body.innerHTML = `<aside id="aside-chatting"><div class="x_wrapper_1">${row(`${UID}_1_r`)}<div class="x_list_bottom_1"></div></div></aside>`;
        expect(await jumpToOriginal('chzzk', `${UID}_1`)).toBe('moved');
    });

    it('누른 줄은 바로 반응하고, 원본이 없을 때만 한 번 더 흔들린다', async () => {
        setup('twitch', ['m1']);
        const clicked = (key: string) => {
            const el = document.createElement('div');
            el.setAttribute('data-tbc-chat-key', key);
            el.animate = vi.fn();
            return el;
        };
        const there = clicked('m1'), gone = clicked('gone');
        const done = jumpFrom('twitch', there);
        expect(there.animate).toHaveBeenCalledTimes(1);
        await done;
        expect(there.animate).toHaveBeenCalledTimes(1);
        await jumpFrom('twitch', gone);
        expect(gone.animate).toHaveBeenCalledTimes(2);
    });

    it('링크를 누르거나 글자를 선택했으면 옮기지 않는다', () => {
        document.body.innerHTML = `<div data-tbc-chat-key="k"><b>글자</b><a href="https://x.test">링크</a></div>`;
        const b = document.querySelector('b')!;
        expect(jumpRowOf(b)?.getAttribute('data-tbc-chat-key')).toBe('k');
        expect(jumpRowOf(document.querySelector('a')!)).toBeNull();
        const range = document.createRange();
        range.selectNodeContents(b);
        window.getSelection()!.addRange(range);
        expect(jumpRowOf(b)).toBeNull();
    });
});

it('가려진 채팅의 안내 문구를 누르면 원문만 펴고 원본으로 옮기지 않는다', () => {
    document.body.innerHTML = '<div data-tbc-chat-key="k"><b>닉</b><details class="tbc-chat-cleanbot"><summary>가림</summary><i>원문</i></details></div>';
    expect(jumpRowOf(document.querySelector('summary')!)).toBeNull();
    expect(jumpRowOf(document.querySelector('b')!)).not.toBeNull();
});
