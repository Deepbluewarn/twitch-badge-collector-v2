/**
 * '문장으로 만들기' 새 예문(12-06). 질문 문구를 이 예문에 맞춰 다듬지 않았다. filter-eval.ts의 fresh 묶음.
 * 형식은 odd-cases.ts와 같다.
 */
import type { OddCase, OddFilter } from './odd-cases';

const MGR = '채널 관리자';
const mgr: OddFilter = { action: 'collect', atoms: [['badge', MGR, 'has']] };
const NONE: OddFilter[] = [];

export const FRESH_CASES: OddCase[] = [
    // 다른 설정 요청: 수정 요청으로 보면 안 된다
    { group: '다른 설정', text: '수집 영역 위치를 아래로 옮겨줘', why: '화면 위치 설정', filters: NONE },
    { group: '다른 설정', text: '채팅 시간 표시 꺼줘', why: '표시 설정', filters: NONE },
    { group: '다른 설정', text: '수집 창 크기 좀 줄여줘', why: '화면 크기', filters: NONE },
    { group: '다른 설정', text: '최대 채팅 개수 500개로 해줘', why: '개수 설정', filters: NONE },
    { group: '다른 설정', text: '배지 안 보이게 해줘', why: '배지 표시 설정.', filters: NONE },

    // 수정, 삭제 요청
    { group: '수정과 삭제', text: '매니저 필터 꺼줘', why: '기존 필터 비활성화', filters: NONE, edit: true },
    { group: '수정과 삭제', text: '방금 추가한 거 취소해줘', why: '되돌리기', filters: NONE, edit: true },
    { group: '수정과 삭제', text: '후원 필터 이름을 후원으로 바꿔', why: '필터 이름 바꾸기', filters: NONE, edit: true },
    { group: '수정과 삭제', text: 'ㅋㅋ 채팅 없애줘', why: '삭제가 아니라 빼기', filters: [{ action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] }] },

    // 배지를 흔한 말로
    { group: '배지 말하기', text: '1등 후원자 채팅 모아줘', why: '영광의 1등', filters: [{ action: 'collect', atoms: [['badge', '영광의 1등', 'has']] }] },
    { group: '배지 말하기', text: '후원 2등 채팅', why: '기회를 노리는 2등', filters: [{ action: 'collect', atoms: [['badge', '기회를 노리는 2등', 'has']] }] },
    { group: '배지 말하기', text: '파트너 스트리머 채팅 보여줘', why: '파트너 마크. 스트리머 배지를 붙이면 틀림', filters: [{ action: 'collect', atoms: [['badge', '파트너 마크', 'has']] }] },
    { group: '배지 말하기', text: '치트키 보유자 12개월 배지 단 사람', why: '목록 이름 그대로', filters: [{ action: 'collect', atoms: [['badge', '치트키 보유자 12개월', 'has']] }] },
    { group: '배지 말하기', text: '혹시 매니저님들 채팅만 따로 볼 수 있을까요?', why: '존댓말 질문 꼴의 요청', filters: [mgr] },

    // 키워드와 닉네임
    { group: '키워드와 닉네임', text: "'방송 언제' 들어간 채팅 모아", why: '띄어쓰기 있는 키워드', filters: [{ action: 'collect', atoms: [['keyword', '방송 언제', 'has']] }] },
    { group: '키워드와 닉네임', text: 'cheezebot 채팅 빼', why: '봇 닉네임', filters: [{ action: 'exclude', atoms: [['name', 'cheezebot', 'has']] }] },
    { group: '키워드와 닉네임', text: '닉네임이 김철수인 사람 채팅만', why: '닉네임을 밝힘', filters: [{ action: 'collect', atoms: [['name', '김철수', 'has']] }] },

    // 종류
    { group: '종류', text: '후원 메시지 빼줘', why: '후원 채팅 빼기', filters: [{ action: 'exclude', atoms: [['kind', 'donation', 'has']] }] },
    { group: '종류', text: '구독 알림만', why: '구독 알림 모으기', filters: [{ action: 'collect', atoms: [['kind', 'subscription', 'has']] }] },
    { group: '종류', text: 'hide donation messages', why: '영어', filters: [{ action: 'exclude', atoms: [['kind', 'donation', 'has']] }] },

    // 여러 조건
    {
        group: '여러 조건', text: '스트리머 채팅이랑 1등 채팅 모아', why: '"이랑"으로 이은 두 배지',
        filters: [{ action: 'collect', atoms: [['badge', '스트리머', 'has']] }, { action: 'collect', atoms: [['badge', '영광의 1등', 'has']] }],
    },
    {
        group: '여러 조건', text: '매니저 아닌데 ㅋㅋ 쓴 사람', why: '없는 배지와 키워드',
        filters: [{ action: 'collect', atoms: [['badge', MGR, 'lacks'], ['keyword', 'ㅋㅋ', 'has']] }],
    },
    {
        group: '여러 조건', text: '후원 채팅 모으고 이모티콘만 있는 건 빼고 매니저 채팅도 모아', why: '세 조각',
        filters: [{ action: 'collect', atoms: [['kind', 'donation', 'has']] }, { action: 'exclude', atoms: [['kind', 'emote_only', 'has']] }, mgr],
    },

    // 탭
    { group: '탭', text: '공지 탭에 매니저 채팅 모아', why: '탭 이름이 키워드처럼 보임', tabs: ['공지'], filters: [{ ...mgr, tab: '공지' }] },

    // 트위치
    { group: '트위치', text: 'Streamlabs 채팅 빼', why: '봇 닉네임', platform: 'twitch', filters: [{ action: 'exclude', atoms: [['name', 'Streamlabs', 'has']] }] },
    { group: '트위치', text: '구독 알림만', why: '트위치 종류', platform: 'twitch', filters: [{ action: 'collect', atoms: [['kind', 'subscription', 'has']] }] },
];
