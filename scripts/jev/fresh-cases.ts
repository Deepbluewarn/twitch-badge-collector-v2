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

    {
        group: '키워드와 닉네임', text: "'나나양', '홍길동' 닉네임을 가진 채팅을 모아줘", why: '닉네임 둘. 한 사람이 두 닉네임일 수 없어 필터 둘(12-06 직접 써 봄)',
        filters: [{ action: 'collect', atoms: [['name', '나나양', 'has']] }, { action: 'collect', atoms: [['name', '홍길동', 'has']] }],
    },

    {
        group: '키워드와 닉네임', text: "닉네임 '나나양'은 모으고 '홍길동'은 빼.", why: '"닉네임"은 앞에만. 뒤 값도 닉네임(12-06 직접 써 봄)',
        filters: [{ action: 'collect', atoms: [['name', '나나양', 'has']] }, { action: 'exclude', atoms: [['name', '홍길동', 'has']] }],
        alt: [[{ action: 'collect', atoms: [['name', '나나양', 'has'], ['name', '홍길동', 'lacks']] }]],
    },

    {
        group: '키워드와 닉네임', text: "'nightbot' 빼", why: '닉네임인지 글자인지 애매하다. 어느 쪽이든 채우면 폼에서 고친다',
        filters: [{ action: 'exclude', atoms: [['name', 'nightbot', 'has']] }], alt: [[{ action: 'exclude', atoms: [['keyword', 'nightbot', 'has']] }]],
    },
    {
        group: '키워드와 닉네임', text: "'abc123' 모아줘", why: '닉네임인지 글자인지 애매하다. 어느 쪽이든 채우면 폼에서 고친다',
        filters: [{ action: 'collect', atoms: [['name', 'abc123', 'has']] }], alt: [[{ action: 'collect', atoms: [['keyword', 'abc123', 'has']] }]],
    },

    {
        group: '채널', text: '챌린저 마크가 있는 채팅만 모아줘. 근데 이 필터는 나나양 채널에서만 동작했으면 좋겠어.', why: '따옴표 없는 채널 이름도 낱말에서 고른다(12-06 직접 써 봄)',
        filters: [{ action: 'collect', atoms: [['badge', '챌린저 마크', 'has']] }], channel: '나나양',
    },
    { group: '채널', text: '풍월량 방송에서는 매니저 채팅만 모아줘', why: '채널 이름이 배지 이름(팝업스토어 풍월량)과 같다', filters: [mgr], channel: '풍월량' },
    {
        group: '채널', text: '챌린저 마크가 있는 채팅만 모아줘. 근데 이 필터는 "나나양" 채널에서만 동작했으면 좋겠어.', why: '따옴표 채널 이름은 적용 채널로',
        filters: [{ action: 'collect', atoms: [['badge', '챌린저 마크', 'has']] }], channel: '나나양',
    },
    {
        group: '채널', text: '나나양 채널의 후원 채팅만 모아줘.', why: '"채널의"가 채널 구독 배지처럼 보인다(12-06 직접 써 봄)',
        filters: [{ action: 'collect', atoms: [['kind', 'donation', 'has']] }], channel: '나나양',
    },
    { group: '채널', text: "'풍월량' 방송에서는 매니저 채팅만 모아줘", why: '따옴표 채널 이름. 배지 이름과 같아도 채널', filters: [mgr], channel: '풍월량' },
    {
        group: '채널', text: '"나나양" 채널에서 "ㅋㅋ" 들어간 채팅 빼줘', why: '채널과 키워드 따옴표가 함께',
        filters: [{ action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] }], channel: '나나양',
    },
    { group: '채널', text: '"홍길동" 닉네임 채팅 모아줘. "나나양" 방송에서만', why: '닉네임과 채널', filters: [{ action: 'collect', atoms: [['name', '홍길동', 'has']] }], channel: '나나양' },
    { group: '채널', text: '"nana" 채널에서 구독 알림만 모아줘', why: '트위치는 검색이 없어 폼에서 고르게 안내', platform: 'twitch', filters: NONE, hint: 'channelManual' },
    { group: '채널', text: '리제 채팅만 모아보고 싶어', why: '닉네임을 채널 이름으로도 골라 조건이 지워졌다(12-09 직접 써 봄)', filters: [{ action: 'collect', atoms: [['name', '리제', 'has']] }] },
    { group: '채널', text: '리제 채팅 빼줘', why: '닉네임, 채널과 겹칠 수 있다', filters: [{ action: 'exclude', atoms: [['name', '리제', 'has']] }] },
    { group: '채널', text: '우왁굳 채팅만 보고 싶어', why: '유명 스트리머 이름도 "OO 채팅"이면 닉네임', filters: [{ action: 'collect', atoms: [['name', '우왁굳', 'has']] }] },
    // 12-11 질문 다듬을 때 쓴 문장
    { group: '키워드와 닉네임', text: 'ㄹㅇ 채팅 빼', why: '이름이 아닌 말 뒤 채팅은 글자', filters: [{ action: 'exclude', atoms: [['keyword', 'ㄹㅇ', 'has']] }] },
    { group: '키워드와 닉네임', text: '광고 채팅 안 보이게', why: '이름이 아닌 말 뒤 채팅은 글자', filters: [{ action: 'exclude', atoms: [['keyword', '광고', 'has']] }] },
    { group: '키워드와 닉네임', text: '이모티콘만 있는 채팅 빼고 나머지 다 모아', why: '종류의 없는 쪽. 가진 쪽으로 읽으면 정반대 필터', filters: [{ action: 'collect', atoms: [['kind', 'emote_only', 'lacks']] }] },
    { group: '키워드와 닉네임', text: '안녕이 들어간 채팅 빼줘', why: '"안녕 채팅 빼"가 안 될 때 다시 말할 문장', filters: [{ action: 'exclude', atoms: [['keyword', '안녕', 'has']] }] },
    { group: '입력 예시', text: '2등 채팅 빼', why: '배지를 짧게 부름', filters: [{ action: 'exclude', atoms: [['badge', '기회를 노리는 2등', 'has']] }] },
    { group: '채널', text: '리제 방송에서 리제 채팅만 모아줘', why: '같은 값이 채널이자 닉네임', filters: [{ action: 'collect', atoms: [['name', '리제', 'has']] }], channel: '리제' },

    {
        group: '키워드와 닉네임', text: '물음표가 포함된 채팅만 모아줘.', why: '글자를 말로 설명했다. "?"로 바꾸지 못하니 "물음표"를 채우고 폼에서 고친다(12-06 직접 써 봄)',
        filters: [{ action: 'collect', atoms: [['keyword', '물음표', 'has']] }], alt: [NONE],
    },
    { group: '키워드와 닉네임', text: '"?"가 포함된 채팅만 모아줘.', why: '기호 하나도 따옴표로', filters: [{ action: 'collect', atoms: [['keyword', '?', 'has']] }] },

    // 처음 쓰는 사람이 쓸 만한 기본 문장(한때 입력칸 예시였다)
    { group: '입력 예시', text: '매니저 채팅만 모아줘', why: '배지', filters: [mgr] },
    {
        group: '입력 예시', text: '매니저 채팅 모으고, "홍길동" 닉네임 채팅은 제외', why: '입력칸 예시 그대로(12-06)',
        filters: [mgr, { action: 'exclude', atoms: [['name', '홍길동', 'has']] }],
    },
    { group: '입력 예시', text: '"ㅋㅋ" 들어간 채팅은 제외', why: '따옴표 키워드', filters: [{ action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] }] },
    { group: '입력 예시', text: '"홍길동" 닉네임 채팅 모아줘', why: '따옴표 닉네임', filters: [{ action: 'collect', atoms: [['name', '홍길동', 'has']] }] },
    {
        group: '입력 예시', text: '후원 채팅 모으고, 이모티콘만 있는 채팅은 제외', why: '종류와 필터 둘',
        filters: [{ action: 'collect', atoms: [['kind', 'donation', 'has']] }, { action: 'exclude', atoms: [['kind', 'emote_only', 'has']] }],
    },
    { group: '입력 예시', text: '"ㅋㅋ" 들어간 채팅은 제외', why: '따옴표 키워드', platform: 'twitch', filters: [{ action: 'exclude', atoms: [['keyword', 'ㅋㅋ', 'has']] }] },
    { group: '입력 예시', text: '"홍길동" 닉네임 채팅 모아줘', why: '따옴표 닉네임', platform: 'twitch', filters: [{ action: 'collect', atoms: [['name', '홍길동', 'has']] }] },
    {
        group: '입력 예시', text: '비트 응원 채팅 모으고, 이모티콘만 있는 채팅은 제외', why: '종류와 필터 둘', platform: 'twitch',
        filters: [{ action: 'collect', atoms: [['kind', 'bits', 'has']] }, { action: 'exclude', atoms: [['kind', 'emote_only', 'has']] }],
    },

    // 돈처럼 들리는 닉네임을 후원 채팅으로도 읽었다(12-27)
    { group: '닉네임', text: '고차비 채팅만 모아줘', why: '돈처럼 들리는 닉네임', filters: [{ action: 'collect', atoms: [['name', '고차비', 'has']] }] },
    { group: '닉네임', text: '고차비 채팅 빼줘', why: '돈처럼 들리는 닉네임', filters: [{ action: 'exclude', atoms: [['name', '고차비', 'has']] }] },
    { group: '닉네임', text: '치즈냥 채팅만 모아줘', why: '돈처럼 들리는 닉네임', filters: [{ action: 'collect', atoms: [['name', '치즈냥', 'has']] }] },
    { group: '닉네임', text: '고차비가 후원한 채팅만 모아줘', why: '닉네임과 후원 둘 다', filters: [{ action: 'collect', atoms: [['name', '고차비', 'has'], ['kind', 'donation', 'has']] }] },
    { group: '닉네임', text: "'고차비' 닉네임의 후원 채팅만 모아줘", why: '닉네임과 후원 둘 다', filters: [{ action: 'collect', atoms: [['name', '고차비', 'has'], ['kind', 'donation', 'has']] }] },

    { group: '닉네임', text: '괴물쥐가 후원한 채팅만 모아줘', why: '후원을 배지로도 읽는다', filters: [{ action: 'collect', atoms: [['name', '괴물쥐', 'has'], ['kind', 'donation', 'has']] }] },
    { group: '닉네임', text: '울프가 후원한 채팅은 안 보이게 해줘', why: '후원을 배지로도 읽는다', filters: [{ action: 'exclude', atoms: [['name', '울프', 'has'], ['kind', 'donation', 'has']] }] },
    { group: '닉네임', text: "매니저인 '달콤이'가 후원한 채팅만", why: '진짜 배지는 남긴다', filters: [{ action: 'collect', atoms: [['badge', MGR, 'has'], ['name', '달콤이', 'has'], ['kind', 'donation', 'has']] }] },

    // 트위치
    { group: '트위치', text: 'Streamlabs 채팅 빼', why: '봇 닉네임', platform: 'twitch', filters: [{ action: 'exclude', atoms: [['name', 'Streamlabs', 'has']] }] },
    { group: '트위치', text: '구독 알림만', why: '트위치 종류', platform: 'twitch', filters: [{ action: 'collect', atoms: [['kind', 'subscription', 'has']] }] },
];
