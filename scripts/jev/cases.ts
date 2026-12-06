/**
 * Jev 설정 기능 시험 예문. 기대값은 지금 필터·모양 구조로 사람이 만들었을 결과다.
 */

export type Pol = 'has' | 'lacks';
export type Atom = ['badge' | 'name' | 'keyword', string, Pol];
export interface FilterCase {
    text: string;
    action: 'collect' | 'exclude' | null;   // null: 필터 요청이 아님
    atoms: Atom[];
    /** 같은 결과로 볼 다른 답 (배지 이름 등) */
    alt?: { action: FilterCase['action']; atoms: Atom[] }[];
}

const MGR = '채널 관리자';

export const FILTER_CASES: FilterCase[] = [
    { text: '매니저 채팅만 모아줘', action: 'collect', atoms: [['badge', MGR, 'has']] },
    { text: '스트리머가 친 채팅 보고 싶어', action: 'collect', atoms: [['badge', '스트리머', 'has']] },
    { text: '스트리머는 빼고 매니저만', action: 'collect', atoms: [['badge', MGR, 'has'], ['badge', '스트리머', 'lacks']] },
    { text: '주간 후원 1등 채팅 모아', action: 'collect', atoms: [['badge', '영광의 1등', 'has']] },
    { text: '후원 순위 2위 하는 사람 채팅', action: 'collect', atoms: [['badge', '기회를 노리는 2등', 'has']] },
    { text: '치트키 12개월 배지 단 사람만', action: 'collect', atoms: [['badge', '치트키 보유자 12개월', 'has']] },
    { text: "닉네임이 '똘복이'인 사람 채팅 모아줘", action: 'collect', atoms: [['name', '똘복이', 'has']] },
    { text: 'ㅋㅋ 들어간 채팅은 다 빼줘', action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] },
    { text: "'광고' 라는 단어 있는 채팅 안 보이게", action: 'exclude', atoms: [['keyword', '광고', 'has']] },
    { text: '치지직 운영자 공지 모아', action: 'collect', atoms: [['badge', '치지직 운영자', 'has']] },
    { text: '파트너 스트리머 채팅', action: 'collect', atoms: [['badge', '파트너 마크', 'has']] },
    { text: '구독권 1000개 선물한 사람 채팅 보고 싶어', action: 'collect', atoms: [['badge', '뭐든 줄게! 서프라이즈 산타', 'has']] },
    {
        text: '누적 1억 치즈 후원한 팬 채팅', action: 'collect', atoms: [['badge', '괜찮겠어? 난 멈추는 방법을 모르는 팬인데.', 'has']],
        alt: [{ action: 'collect', atoms: [['badge', '오늘도 괜찮겠어? 난 멈추는 방법을 모르는 팬인데.', 'has']] }],
    },
    { text: '매니저인데 닉네임이 nightbot 인 건 빼', action: 'exclude', atoms: [['badge', MGR, 'has'], ['name', 'nightbot', 'has']] },
    { text: '질문 있어요 라는 말 들어간 채팅만', action: 'collect', atoms: [['keyword', '질문 있어요', 'has']] },
    { text: "관리자 배지 없는 사람이 '!명령어' 쓰는 거 모아", action: 'collect', atoms: [['badge', MGR, 'lacks'], ['keyword', '!명령어', 'has']] },
    { text: '스트리머 채팅 말고 다 보여줘', action: 'collect', atoms: [['badge', '스트리머', 'lacks']] },
    { text: '유니 팝업스토어 배지 있는 사람', action: 'collect', atoms: [['badge', '유니', 'has']] },
    { text: '공식 인증 계정 채팅만', action: 'collect', atoms: [['badge', '공식 마크', 'has']] },
    { text: '24년 올타임 시청자 배지 단 사람', action: 'collect', atoms: [['badge', '24년 올타임 시청자', 'has']] },
    { text: "'ㄱㄱ' 쓴 채팅 무시", action: 'exclude', atoms: [['keyword', 'ㄱㄱ', 'has']] },
    { text: '봇 계정 ssakdook 채팅 빼줘', action: 'exclude', atoms: [['name', 'ssakdook', 'has']] },
    { text: '첫 후원한 사람 채팅 보고 싶어', action: 'collect', atoms: [['badge', '방금 입덕 완료', 'has']] },
    { text: '후원 1등이면서 매니저인 사람', action: 'collect', atoms: [['badge', '영광의 1등', 'has'], ['badge', MGR, 'has']] },
    { text: '구독권 10개 선물한 팬 채팅만', action: 'collect', atoms: [['badge', '감동 주는 팬', 'has']] },
    { text: '채팅 운영자 채팅', action: 'collect', atoms: [['badge', MGR, 'has']] },
    { text: "'http' 들어간 채팅은 빼고 싶어", action: 'exclude', atoms: [['keyword', 'http', 'has']] },
    { text: '치락실 TENGAI 1등 배지 있는 사람', action: 'collect', atoms: [['badge', '치락실 TENGAI 1등', 'has']] },
    { text: '챌린저 스트리머가 하는 말 모아줘', action: 'collect', atoms: [['badge', '챌린저 마크', 'has']] },
    { text: '매니저가 쓴 채팅 중에 공지 라는 글자 있는 것만', action: 'collect', atoms: [['badge', MGR, 'has'], ['keyword', '공지', 'has']] },
    { text: '채팅창 글씨 좀 키워줘', action: null, atoms: [] },
];

/** 바뀌어야 할 칸: `부분.칸` → 값. 범위 밖 값은 그대로 적고 out에 표시한다. */
export interface StyleCase { text: string; set: Record<string, string | number | boolean>; out?: string[] }

export const STYLE_CASES: StyleCase[] = [
    { text: '닉네임 색 #ff4d4f로 바꿔줘', set: { 'nick.color': '#ff4d4f' } },
    { text: '전체 글자 크기 18픽셀', set: { 'window.size': 18 } },
    { text: '본문 글씨 16px', set: { 'window.size': 16 } },
    { text: '시각은 회색 #888888, 크기 80%', set: { 'time.color': '#888888', 'time.size': 80 } },
    { text: '카드 배경 #222222, 모서리 12px', set: { 'card.bg': '#222222', 'card.radius': 12 } },
    { text: '채팅 줄 사이 간격 6px', set: { 'line.gap': 6 } },
    { text: '채팅 줄 배경 #00000033, 좌우 여백 10px', set: { 'line.bg': '#00000033', 'line.padX': 10 } },
    { text: '배지 크기 24px', set: { 'badge.size': 24 } },
    { text: '이모티콘 32px로 키워', set: { 'emoji.size': 32 } },
    { text: '구분선 넣고 색은 #444', set: { 'line.divider': true, 'line.dividerColor': '#444444' } },
    { text: '말풍선 배경 #1e90ff40, 모서리 16', set: { 'bubble.bg': '#1e90ff40', 'bubble.radius': 16 } },
    { text: '닉네임 굵기 700', set: { 'nick.weight': 700 } },
    { text: '줄 높이 1.6', set: { 'window.lineHeight': 1.6 } },
    { text: '창 배경 #101010', set: { 'window.bg': '#101010' } },
    { text: '본문 글자색 #eeeeee', set: { 'text.color': '#eeeeee' } },
    { text: '후원 금액 색 #ffd700', set: { 'card.amountColor': '#ffd700' } },
    { text: '가려진 채팅 진하기 40%', set: { 'hidden.opacity': 40 } },
    { text: '채팅 줄 테두리 2px, 테두리 색 #ff0000', set: { 'line.borderWidth': 2, 'line.borderColor': '#ff0000' } },
    { text: '번갈아 배경 켜고 색은 #ffffff10', set: { 'line.zebra': true, 'line.zebraColor': '#ffffff10' } },
    { text: '닉네임 크기 120%', set: { 'nick.size': 120 } },
    { text: '채팅 줄 위아래 여백 4px 좌우 8px', set: { 'line.padY': 4, 'line.padX': 8 } },
    { text: '시각 글자 크기 70%, 색 #999999', set: { 'time.size': 70, 'time.color': '#999999' } },
    { text: '후원 카드 글씨 110%', set: { 'card.size': 110 } },
    { text: '전체 글씨 30px', set: { 'window.size': 30 }, out: ['window.size'] },
    { text: '닉네임 배경 #333333 테두리 1px', set: { 'nick.bg': '#333333', 'nick.borderWidth': 1 } },
    { text: '글자색 #f0f0f0', set: { 'window.color': '#f0f0f0' } },
    { text: '후원 카드 금액 굵기 800', set: { 'card.amountWeight': 800 } },
    { text: '배지 숨겨줘', set: { 'badge.hide': true } },
    { text: '닉네임 효과 끄고 본문은 기울임', set: { 'nick.effects': false, 'text.italic': true } },
    { text: '배지는 첫 번째 것만 보이게, 인증 마크는 빼', set: { 'badge.firstOnly': true, 'badge.verified': false } },
    { text: '시각은 고정폭 숫자로', set: { 'time.mono': true } },
];

/** 질문 문구를 다듬은 뒤에 쓴 예문. 다듬는 데 쓰지 않았다. */
export const HOLDOUT_FILTER: FilterCase[] = [
    { text: '관리자들 채팅만 따로 보고 싶음', action: 'collect', atoms: [['badge', MGR, 'has']] },
    { text: '방장 채팅 모아 보기', action: 'collect', atoms: [['badge', '스트리머', 'has']] },
    { text: "'ㅎㅇ' 인사 채팅 안 보이게 해줘", action: 'exclude', atoms: [['keyword', 'ㅎㅇ', 'has']] },
    { text: '주간 후원 3위 배지', action: 'collect', atoms: [['badge', '무한한 잠재력의 3등', 'has']] },
    { text: '닉네임 cheezebot 은 수집에서 제외', action: 'exclude', atoms: [['name', 'cheezebot', 'has']] },
    { text: '치트키 36개월 된 사람 채팅', action: 'collect', atoms: [['badge', '치트키 보유자 36개월', 'has']] },
    { text: "매니저 아닌 사람이 쓴 '공지' 채팅 모아줘", action: 'collect', atoms: [['badge', MGR, 'lacks'], ['keyword', '공지', 'has']] },
    { text: '구독권 100개 선물한 팬 채팅', action: 'collect', atoms: [['badge', '이 채널 홍보대사', 'has']] },
    { text: '레바 팝업 배지 단 사람 채팅 보기', action: 'collect', atoms: [['badge', '레바', 'has']] },
    { text: "'@' 들어간 채팅 빼", action: 'exclude', atoms: [['keyword', '@', 'has']] },
    { text: '스트리머랑 매니저 둘 다인 사람', action: 'collect', atoms: [['badge', '스트리머', 'has'], ['badge', MGR, 'has']] },
    { text: '수집 영역 위치를 아래로 옮겨줘', action: null, atoms: [] },
];

export const HOLDOUT_STYLE: StyleCase[] = [
    { text: '닉네임을 #7fffd4 색으로', set: { 'nick.color': '#7fffd4' } },
    { text: '창 전체 글자 20px로 키워줘', set: { 'window.size': 20 } },
    { text: '후원 카드 모서리 4px, 배경 #3a2a00', set: { 'card.radius': 4, 'card.bg': '#3a2a00' } },
    { text: '이모티콘 크기 20px', set: { 'emoji.size': 20 } },
    { text: '줄마다 구분선 보이게', set: { 'line.divider': true } },
    { text: '시각 숨기진 말고 크기만 90%', set: { 'time.size': 90 } },
    { text: '배지 다시 보이게 해줘', set: { 'badge.hide': false } },
    { text: '채팅 줄 둥글기 10px, 위아래 여백 6px', set: { 'line.radius': 10, 'line.padY': 6 } },
    { text: '본문 굵기 500', set: { 'text.weight': 500 } },
    { text: '가려진 채팅 글자색 #aaaaaa', set: { 'hidden.color': '#aaaaaa' } },
];
