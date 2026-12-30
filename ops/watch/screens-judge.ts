/**
 * 방송 화면 확인(screens.ts, screens-page.ts)의 판정. 파일과 네트워크를 쓰지 않는다. 시험은 screens-judge.test.ts
 */
export interface Frame {
    /** <찍은 시각>_<채널 ID>. 그림 파일 이름이기도 하다 */
    id: string;
    at: number;
    channelId: string;
    channelName: string;
    viewers: number;
    title: string;
    /** 치지직 채팅창처럼 보이는 세로 띠가 있는지 */
    panel: boolean;
    /** 치지직이나 트위치의 채팅창이 있을 확률(screens-jev.ts). 아직 묻지 못했으면 없음 */
    jev?: number;
}
export type Answer = 'yes' | 'no';
/** 사람이 표시한 답. 채널 이름과 시각을 같이 적어 화면이 지워진 뒤에도 남는다 */
export interface Label { answer: Answer; at: number; frameAt: number; channelId: string; channelName: string }
export type Labels = Record<string, Label>;

/**
 * 이 이상이면 채팅창이 보이는 화면. 합성한 화면에서 팝오버만 띄운 48장 중 45장, 채팅창이 통째로 보이는 것은 모두 넘었다(2026-12-30).
 * 놓치는 것보다 잘못 남기는 편이 낫다. 실제 화면은 셋 중 하나가 넘는다
 */
export const CHAT_AT = 0.2;
/** Jev에 묻지 못한 화면은 배경색 규칙(hasPanel)을 따른다 */
export const showsChat = (f: Frame) => (f.jev === undefined ? f.panel : f.jev >= CHAT_AT);

const DAY = 86_400_000;
export const KEEP = 30 * DAY;
/** 하루 한 장. 매시 도는 작업이라 조금 당겨 같은 시각에 다시 찍힌다 */
const AGAIN = 23 * 3_600_000;
/** 채팅창이 보였는데 쓰지 않던 채널은 이만큼 뒤에 다시 본다 */
const AGAIN_NO = 7 * DAY;

/** 이번에 찍을 채널. lives는 시청자 많은 순. 확장을 쓰는 것으로 표시한 채널은 다시 찍지 않는다 */
export function pickTargets<T extends { channelId: string }>(lives: T[], frames: Frame[], labels: Labels, now: number, n: number): T[] {
    const using = new Set(Object.values(labels).filter((l) => l.answer === 'yes').map((l) => l.channelId));
    const until = new Map<string, number>();
    for (const f of frames) {
        const wait = labels[f.id]?.answer === 'no' && showsChat(f) ? AGAIN_NO : AGAIN;
        until.set(f.channelId, Math.max(until.get(f.channelId) ?? 0, f.at + wait));
    }
    return lives.filter((l) => !using.has(l.channelId) && (until.get(l.channelId) ?? 0) <= now).slice(0, n);
}

/** 오래된 화면을 버린다. 확장을 쓰는 화면은 남긴다 */
export const keepFrame = (f: Frame, labels: Labels, now: number) => labels[f.id]?.answer === 'yes' || now - f.at < KEEP;

/** 확인할 화면. 같은 채널을 이미 쓰는 것으로 표시했으면 뺀다. 채팅창일 확률이 높은 것부터(묻지 못한 것은 맨 뒤), 같으면 최근 것부터 */
export function pending(frames: Frame[], labels: Labels, chat: boolean): Frame[] {
    const using = new Set(Object.values(labels).filter((l) => l.answer === 'yes').map((l) => l.channelId));
    return frames.filter((f) => showsChat(f) === chat && !labels[f.id] && !using.has(f.channelId)).sort((a, b) => (b.jev ?? -1) - (a.jev ?? -1) || b.at - a.at);
}

export interface User { channelId: string; channelName: string; first: number; id: string }
/** 확장을 쓰는 채널. 처음 본 날이 최근인 것부터 */
export function users(labels: Labels): User[] {
    const by = new Map<string, User>();
    for (const [id, l] of Object.entries(labels)) {
        if (l.answer !== 'yes') continue;
        const was = by.get(l.channelId);
        if (!was || l.frameAt < was.first) by.set(l.channelId, { channelId: l.channelId, channelName: l.channelName, first: l.frameAt, id });
    }
    return [...by.values()].sort((a, b) => b.first - a.first);
}

export const PANEL_W = 480, PANEL_H = 270;
/** 이 폭(전체의 7%)보다 좁은 띠는 채팅창으로 보지 않는다 */
const MIN_BAND = 34;
/** 세로줄에서 배경색이 이만큼 이상이면 채팅창 배경. 글자와 후원 카드가 나머지를 덮는다(후원이 많은 방송에서 0.3-0.5) */
const MIN_SHARE = 0.3;
/** 글자가 이어지는 줄은 배경이 적다. 띠 안에서 이만큼은 건너뛴다 */
const GAP = 6;

const dark = (r: number, g: number, b: number) => r >= 11 && r <= 24 && g >= 15 && g <= 28 && b >= 15 && b <= 30 && g > r;
const light = (r: number, g: number, b: number) => r >= 250 && g >= 250 && b >= 250;

/**
 * 치지직 채팅창(어두운 테마 #141517쯤, 밝은 테마 흰색)의 배경색이 이어지는 세로 띠를 찾는다. 놓치는 것보다 잘못 남기는 편이 낫다.
 * rgb는 PANEL_W x PANEL_H로 줄인 rgb24.
 */
export function hasPanel(rgb: Uint8Array): boolean {
    for (const bg of [dark, light]) {
        let start = -1, last = -1;
        for (let x = 0; x < PANEL_W; x++) {
            let n = 0;
            for (let y = 0; y < PANEL_H; y++) {
                const i = (y * PANEL_W + x) * 3;
                if (bg(rgb[i], rgb[i + 1], rgb[i + 2])) n++;
            }
            if (n < PANEL_H * MIN_SHARE) continue;
            if (start < 0 || x - last > GAP) start = x;
            last = x;
            if (last - start + 1 >= MIN_BAND) return true;
        }
    }
    return false;
}
