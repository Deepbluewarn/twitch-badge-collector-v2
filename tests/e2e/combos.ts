/**
 * 섞어 볼 설정과, 어떤 두 설정의 값을 골라도 한 번은 함께 켜지는 조합 목록 (combos.spec.ts, docs/e2e.md).
 * 전부 섞으면 수만 가지라, 두 개씩의 모든 짝이 한 번 이상 나오는 가장 적은 수에 가깝게 고른다.
 * 설정을 새로 만들면 여기 AXES나 ALONE에 적는다. 안 적으면 features.test.ts가 실패한다.
 */
export interface Axis { values: [first: string, second: string]; names: [first: string, second: string] }

/** 첫 값이 설치 때의 값이다. socket은 설정이 아니라 수집 경로 */
export const AXES: Record<string, Axis> = {
    displayMode: { values: ['inline', 'floating'], names: ['채팅창 분할', '팝오버'] },
    position: { values: ['up', 'down'], names: ['위', '아래 배치'] },
    chzzkChatSide: { values: ['right', 'left'], names: ['오른쪽', '채팅창 왼쪽'] },
    slimChat: { values: ['off', 'on'], names: ['', '간소화'] },
    chzzkScramble: { values: ['off', 'on'], names: ['', '스크램블'] },
    chzzkCustomTemplate: { values: ['off', 'on'], names: ['', '채팅 스타일'] },
    collectTabPicker: { values: ['off', 'on'], names: ['', '탭 전환'] },
    chatTime: { values: ['off', 'on'], names: ['', '채팅 시각'] },
    chatPersistence: { values: ['on', 'off'], names: ['', '채팅 유지 끔'] },
    jumpToOriginal: { values: ['off', 'on'], names: ['', '원본으로 이동'] },
    collectedChatMarker: { values: ['on', 'off'], names: ['', '수집 표시 끔'] },
    jumpToBottomButton: { values: ['on', 'off'], names: ['', '맨 아래로 버튼 끔'] },
    chzzkClearFixedOverlay: { values: ['off', 'on'], names: ['', '고정 메시지 비키기'] },
    socket: { values: ['1', '0'], names: ['SOCKET', 'DOM'] },
};
/** 섞지 않는 설정과 까닭 */
export const ALONE: Record<string, string> = {
    platform: '설정 화면에서 보던 플랫폼',
    darkTheme: '설정 화면의 색',
    advancedFilter: '설정 화면의 모양. 고급 필터의 수집은 시나리오가 본다',
    pointBoxAuto: '로그인해야 하고 수집 창과 관계없음',
    maximumNumberChats: '값이 여럿이라 따로 시험한다',
    captureChatsPerImage: '값이 여럿이라 따로 시험한다',
    floatingBgColor: '팝오버의 색만 바꾼다',
    chzzkChatResize: '끌어서 폭을 바꿔야 차이가 난다. 켜기만 하면 손잡이만 더한다',
    chzzkCleanbot: '클린봇이 가린 채팅이 있어야 차이가 난다. 따로 시험한다',
    chzzkProfileCopyId: '원본의 프로필 창에 버튼만 더한다',
    anonymousStats: '화면에 나타나지 않는다',
};

export type Combo = Record<string, string>;
const KEYS = Object.keys(AXES);
const pairsOf = (c: Combo) => KEYS.flatMap((a, i) => KEYS.slice(i + 1).map(b => `${a}=${c[a]} ${b}=${c[b]}`));
export const allPairs = () => KEYS.flatMap((a, i) => KEYS.slice(i + 1).flatMap(b => AXES[a].values.flatMap(x => AXES[b].values.map(y => `${a}=${x} ${b}=${y}`))));
export const covered = (list: Combo[]) => new Set(list.flatMap(pairsOf));

const with_ = (over: Combo = {}): Combo => ({ ...Object.fromEntries(KEYS.map(k => [k, AXES[k].values[0]])), ...over });
/** 늘 넣는 조합. 설치 때 그대로와, 2026-12-25에 함께 켜면 고장 났던 것 */
const FIXED: Combo[] = [
    with_(),
    with_({ displayMode: 'floating', collectTabPicker: 'on', jumpToOriginal: 'on', chzzkChatSide: 'left' }),
];

/** 아직 안 나온 짝을 가장 많이 담는 조합을 하나씩 더한다. 실행할 때마다 같은 목록이 나온다 */
function build(): Combo[] {
    const list = [...FIXED];
    const left = new Set(allPairs());
    for (const p of covered(list)) left.delete(p);
    while (left.size) {
        const c: Combo = {};
        for (const part of [...left][0].split(' ')) { const [k, v] = part.split('='); c[k] = v; }
        for (const [i, k] of KEYS.entries()) {
            if (c[k]) continue;
            const gain = (v: string) => Object.keys(c).filter(o => left.has(KEYS.indexOf(o) < i ? `${o}=${c[o]} ${k}=${v}` : `${k}=${v} ${o}=${c[o]}`)).length;
            const [x, y] = AXES[k].values;
            const d = gain(x) - gain(y);
            c[k] = d ? (d > 0 ? x : y) : AXES[k].values[(i + list.length) % 2];
        }
        for (const p of pairsOf(c)) left.delete(p);
        list.push(c);
    }
    return list;
}
export const COMBOS = build();

/** 설치 때와 다른 것만 적는다 */
export const comboName = (c: Combo) => KEYS.filter(k => k !== 'socket' && c[k] !== AXES[k].values[0]).map(k => AXES[k].names[1]).concat(AXES.socket.names[AXES.socket.values.indexOf(c.socket)]).join(', ');
/** 실제 방송에서는 한 번에 두 가지씩 돌아가며 본다 (ops/watch/features.ts가 차례를 정한다) */
export const livePair = (turn: number) => [0, 1].map(i => (turn * 2 + i) % COMBOS.length);
