/**
 * 확장의 기능 목록. 시험, 빠짐 검사(features.test.ts), 실제 방송 결과 보고(ops/watch/features.ts)가 모두 이 목록을 쓴다.
 *
 * 새 기능을 더할 때 (docs/e2e.md)
 *  1. 여기에 한 줄을 적는다. toggle이나 choice를 적으면 설정 화면 시험은 저절로 생긴다
 *  2. 그 기능이 실제로 하는 일을 시험으로 쓴다: test('…', covers('기능 id'), async ({ ext, open }) => { … })
 *  3. 치지직, 트위치 화면에 기대는 기능이면 live: true로 두고 제목에 @live를 붙인다
 * 하나라도 빠지면 `npx vitest run tests/e2e`가 무엇이 빠졌는지 알려 준다
 */
export interface Feature {
    /** 보고에 나오는 이름 */
    name: string;
    /** 이 기능의 설정 값 (SettingInterface의 키) */
    settings?: string[];
    /** 이용 기록 항목 (telemetry/flags.ts) */
    flags?: string[];
    /** 간소화가 접는 카드의 문구 키 (slim-chat.ts) */
    cards?: string[];
    /** 일반 설정의 줄 (GeneralSetting.tsx의 key). 안 적으면 toggle, choice의 key와 같다 */
    rows?: string[];
    /** 설정 화면의 켜고 끄는 줄 */
    toggle?: { key: string; label: string; def: boolean };
    /** 설정 화면의 고르는 줄 */
    choice?: { key: string; label: string; options: [label: string, value: string][] };
    /** true면 실제 방송에서도 시험한다. 아니면 하지 않는 까닭 */
    live: true | string;
}

const OWN = '확장 자체 화면이라 방송 페이지와 관계없음';
const LOGIN = '로그인해야 볼 수 있음';
const CONTENT = '정해진 채팅이 올라와야 함';
const RARE = '방송에 늘 있지는 않은 화면';
const define = <K extends string>(list: Record<K, Feature>) => list;

export const FEATURES = define({
    // 여러 기능을 함께 (combos.spec.ts)
    'combo': { name: '설정 조합', live: true },
    'scenario': { name: '사용 시나리오', live: CONTENT },

    // 수집
    'collect': { name: '채팅 수집', settings: ['platform'], flags: ['collected', 'chzzk', 'twitch'], live: true },
    'collect:filters': { name: '필터 종류마다 수집', flags: ['filterBadge', 'filterName', 'filterKeyword', 'filterPerson'], live: CONTENT },
    'collect:kind-min': { name: '구독자, 후원 금액과 구독 개월과 비트 수 이상', live: CONTENT },
    'collect:socket-only': { name: '원본 줄 없이 소켓으로 수집', live: CONTENT },
    'collect:html-fallback': { name: '소켓 없이 원본 줄로 수집', live: CONTENT },
    'collect:arrival-order': { name: '원본 채팅창과 같은 순서로 수집(치지직)', live: true },
    'collect:on-screen': { name: '페이지를 열 때 이미 화면에 있던 채팅 수집', live: '실제 방송은 언제 그려졌는지 정할 수 없어 가짜 페이지로만 본다' },
    'collect:blind': { name: '가려진 채팅을 따라 가림', live: CONTENT },
    'collect:cleanbot': { name: '클린봇이 가린 채팅 표시', settings: ['chzzkCleanbot'], choice: { key: 'chzzkCleanbot', label: '클린봇이 가린 채팅', options: [['원문 표시', 'show'], ['눌러서 보기', 'fold']] }, live: '클린봇이 가리는 채팅이 언제 올라올지 정할 수 없어 가짜 페이지로만 본다' },
    'collect:block-list': { name: '차단한 사람 제외', live: LOGIN },
    'collect:vod-channel': { name: '채널용 필터를 그 채널의 다시보기에 적용', live: '영상 정보 응답이 필요해 가짜 페이지로만 본다' },
    'collect:channel-move': { name: '채널 이동', live: CONTENT },
    'collect:room-redraw': { name: '이동 없이 다시 그려진 채팅방 수집', live: CONTENT },
    'collect:vod': { name: '다시보기 수집', flags: ['vod'], live: 'ovm의 live 작업이 본다' },
    'marker': { name: '원본 채팅의 수집 표시', settings: ['collectedChatMarker'], flags: ['markerOff'], toggle: { key: 'collectedChatMarker', label: '원본 채팅창에 수집 표시', def: true }, live: true },
    'marker:color': { name: '수집 표시 색', live: CONTENT },

    // 수집 창
    'position': { name: '수집 창 위치', settings: ['position'], flags: ['positionDown'], choice: { key: 'position', label: '수집 창 위치', options: [['아래쪽', 'down'], ['위쪽', 'up']] }, live: true },
    'ratio': { name: '수집 창 크기 조절', settings: ['containerRatio'], flags: ['resize'], live: true },
    'chatTime': { name: '채팅 시각 표시', settings: ['chatTime'], flags: ['chatTime'], toggle: { key: 'chatTime', label: '채팅 시각 표시', def: false }, live: true },
    'maxChats': { name: '최대 채팅 개수', settings: ['maximumNumberChats'], flags: ['maxChats'], rows: ['maximumNumberChats'], live: true },
    'jumpBottom': { name: '맨 아래로 버튼', settings: ['jumpToBottomButton'], flags: ['jumpBottom', 'jumpBottomOff'], toggle: { key: 'jumpToBottomButton', label: '맨 아래로 버튼 표시', def: true }, live: true },
    'jumpToOriginal': { name: '원본 채팅으로 이동', settings: ['jumpToOriginal'], flags: ['jumpToOriginal'], toggle: { key: 'jumpToOriginal', label: '채팅을 누르면 원본 채팅으로 이동', def: false }, live: true },
    'tabPicker': { name: '수집 창 탭 전환', settings: ['collectTabPicker'], flags: ['tabPicker', 'tabSwitch'], toggle: { key: 'collectTabPicker', label: '수집 창에서 탭 전환', def: false }, live: true },
    'persistence': { name: '새로고침 후 채팅 유지', settings: ['chatPersistence'], flags: ['persistOff'], toggle: { key: 'chatPersistence', label: '새로고침 후 채팅 유지', def: true }, live: true },
    'floating': { name: '팝오버 표시', settings: ['displayMode'], flags: ['floating'], choice: { key: 'displayMode', label: '표시 방식', options: [['팝오버', 'floating'], ['채팅창 분할', 'inline']] }, live: true },
    'floating:color': { name: '팝오버 배경색', settings: ['floatingBgColor'], flags: ['floatingBg'], rows: ['floatingBgColor'], live: true },
    'pane:disconnected': { name: '확장과 연결이 끊긴 동안 채팅 유지', live: '실제 업데이트 시험(scripts/real-update-test.mjs)이 본다' },
    'filter-live-update': { name: '필터 변경 즉시 적용', live: true },
    'capture': { name: '채팅 캡처', flags: ['capture'], live: true },
    'channelOff': { name: '채널별 사용 여부', settings: ['disabledChannels'], flags: ['channelOff', 'channelToggle'], live: true },
    'platformOff': { name: '플랫폼별 사용 여부', settings: ['disabledPlatforms'], rows: ['useOnChzzk', 'useOnTwitch'], live: true },
    'fullscreen': { name: '전체 화면에서 수집', live: '전체 화면으로 바꾸고 채팅창을 접어야 함' },
    'visibility': { name: '숨긴 탭에서도 수집', live: '브라우저 창이 가려진 상태를 만들어야 함' },
    'pane:select-text': { name: '수집 창 글자 선택', live: CONTENT },
    'pane:follow-bottom': { name: '새 채팅 따라가기', live: CONTENT },
    'pane:order-restore': { name: '채팅 순서 유지', live: CONTENT },
    'pane:divider': { name: '채팅 구분선', live: CONTENT },
    'pane:row-height': { name: '채팅 줄 높이', live: CONTENT },

    // 방송 화면을 바꾸는 기능
    'pointBox': { name: '포인트 상자 자동 받기', settings: ['pointBoxAuto'], flags: ['pointBoxOff'], live: LOGIN },
    'slimChat': { name: '채팅창 간소화', settings: ['slimChat'], toggle: { key: 'slimChat', label: '채팅창 간소화', def: false }, live: true },
    'slimChat:cards': { name: '간소화가 접는 카드', cards: ['slimChatPrediction', 'slimChatMission', 'slimChatParty', 'slimChatBroadcast', 'slimChatFever', 'slimChatBoard', 'slimChatEvent'], live: RARE },
    'chatSide': { name: '채팅창 왼쪽 배치', settings: ['chzzkChatSide'], flags: ['chatSideLeft'], choice: { key: 'chzzkChatSide', label: '채팅창 위치', options: [['왼쪽', 'left'], ['오른쪽', 'right']] }, live: true },
    'chatWidth': { name: '채팅창 폭 조절', settings: ['chzzkChatResize', 'chzzkChatWidth'], toggle: { key: 'chzzkChatResize', label: '채팅창 폭 조절', def: false }, live: true },
    'scramble': { name: '채팅 스크램블', settings: ['chzzkScramble'], toggle: { key: 'chzzkScramble', label: '채팅 스크램블', def: false }, live: true },
    'copyId': { name: '프로필 ID 복사', settings: ['chzzkProfileCopyId'], flags: ['copyId', 'copyIdOff'], toggle: { key: 'chzzkProfileCopyId', label: '프로필 창에 ID 복사 버튼 표시', def: true }, live: true },
    'clearOverlay': { name: '고정 메시지 비키기', settings: ['chzzkClearFixedOverlay'], toggle: { key: 'chzzkClearFixedOverlay', label: '고정 메시지, 미션에 수집 채팅이 가려지지 않게 표시', def: false }, live: RARE },

    // 채팅 스타일
    'template': { name: '채팅 스타일', settings: ['chzzkCustomTemplate'], flags: ['template', 'templateEdit'], live: true },
    'template:preset': { name: '스타일 선택', live: OWN },
    'template:parts': { name: '부분별 모양', live: OWN },
    'template:ask': { name: 'AI로 스타일 변경', flags: ['styleAsk'], live: OWN },
    'template:share': { name: '스타일 코드 공유', live: OWN },
    'template:html': { name: '모양 HTML 편집', live: OWN },
    'template:sanitize': { name: '모양 HTML 정리', live: OWN },
    'template:preview-theme': { name: '미리 보기 테마', live: OWN },

    // 팝업
    'popup:open': { name: '팝업 조작 목록', flags: ['popupOpen'], live: OWN },
    'popup:tabs': { name: '팝업의 탭 선택', live: OWN },
    'clear': { name: '수집 창 비우기', flags: ['clearChats'], live: true },
    'popup:ratio': { name: '비율 초기화', flags: ['ratioReset'], live: OWN },
    'popup:open-settings': { name: '팝업에서 설정 열기', flags: ['settingOpen'], live: OWN },
    'popup:links': { name: '바깥 링크', flags: ['guideOpen'], live: OWN },

    // 필터 설정
    'filter:add': { name: '필터 추가', flags: ['filterEdit', 'filterNote', 'filterChannel', 'filterKind', 'filterExclude'], live: OWN },
    'filter:advanced': { name: '고급 필터', settings: ['advancedFilter'], flags: ['advancedFilter'], live: OWN },
    'filter:platform': { name: '필터의 플랫폼 전환', live: OWN },
    'filter:help': { name: '필터 기능 설명', live: OWN },
    'filter:list': { name: '필터 목록에서 고치기', flags: ['filterSleep', 'filterMarker'], live: OWN },
    'filter:delete': { name: '필터 삭제와 되돌리기', live: OWN },
    'filter:search': { name: '필터 검색과 점검', live: OWN },
    'filter:tester': { name: '필터 시험', live: OWN },
    'filter:tabs': { name: '탭 관리', flags: ['tabsAdded'], live: OWN },
    'filter:file': { name: '필터 가져오기, 내보내기', live: OWN },
    'filter:ai-paste': { name: 'AI 프롬프트 복사, JSON 붙여넣기', flags: ['aiPromptCopy', 'jsonPaste'], live: OWN },
    'filter:jev': { name: 'AI로 필터 만들기', flags: ['jevMake', 'jevOwnKey'], live: OWN },

    // 보관함, 내 채팅
    'archive': { name: '채팅 보관함', flags: ['archiveOn', 'archiveOpen'], live: OWN },
    'archive:channel-move': { name: '채널을 옮겨도 채팅을 그 채널에 보관', live: CONTENT },
    'archive:days': { name: '보관 기간', flags: ['archiveDays'], live: OWN },
    'archive:search': { name: '보관함 검색', flags: ['archiveSearch'], live: OWN },
    'archive:export': { name: '보관함 내보내기', flags: ['archiveExport'], live: OWN },
    'captureSize': { name: '캡처 이미지 한 장의 채팅 수', settings: ['captureChatsPerImage'], rows: ['captureChatsPerImage'], live: OWN },
    'archive:capture': { name: '보관함 이미지 저장', live: OWN },
    'archive:blind': { name: '가려진 채팅의 보관 글 삭제', live: CONTENT },
    'archive:delete': { name: '보관함 지우기', live: OWN },
    'mychats': { name: '내 채팅 기록', live: LOGIN },

    // 설정 화면과 백그라운드
    'theme': { name: '테마', settings: ['darkTheme'], flags: ['theme'], rows: ['theme'], choice: { key: 'darkTheme', label: '테마', options: [['라이트', 'light'], ['다크', 'dark'], ['시스템', 'system']] }, live: OWN },
    'stats': { name: '익명 사용 통계', settings: ['anonymousStats'], toggle: { key: 'anonymousStats', label: '익명 사용 통계', def: true }, live: '시험이 통계를 보내면 안 됨' },
    'settings:off-channels': { name: '꺼 둔 채널 목록', live: OWN },
    'settings:live-update': { name: '설정 즉시 적용', live: OWN },
    'settings:search': { name: '설정 검색', live: OWN },
    'settings:nav': { name: '설정 화면 이동', live: OWN },
    'install': { name: '설치 기본값', live: OWN },
    'install:open-tab': { name: '설치 전부터 열려 있던 방송에서 새로고침 없이 수집', live: '설치 순간을 만드는 시험이라 가짜 페이지로 충분함' },
    'ota': { name: '선택자 원격 갱신', live: 'ovm의 main 작업이 본다' },
    'off-icon': { name: '꺼진 채널의 아이콘', live: OWN },
    'isolation': { name: '시험이 우리 서버에 요청하지 않음', live: true },
});
export type FeatureId = keyof typeof FEATURES;

export const featureList = Object.entries(FEATURES).map(([id, f]) => ({ id: id as FeatureId, ...(f as Feature) }));
export const toggles = featureList.filter(f => f.toggle).map(f => ({ id: f.id, ...f.toggle! }));
export const choices = featureList.filter(f => f.choice).map(f => ({ id: f.id, ...f.choice! }));

/** 'setting:키', 'popup:capture'처럼 화면의 이름으로 적은 것을 기능 id로 바꾼다 */
const ALIAS: Record<string, FeatureId> = {
    ...Object.fromEntries(featureList.flatMap(f => (f.settings ?? []).map(k => [`setting:${k}`, f.id]))),
    'popup:capture': 'capture', 'pane:capture': 'capture', 'popup:clear': 'clear', 'popup:channel': 'channelOff',
};
export function featureId(id: string): FeatureId {
    const found = id in FEATURES ? id as FeatureId : ALIAS[id];
    if (!found) throw new Error(`기능 목록에 없는 id: ${id} (tests/e2e/features.ts에 적는다)`);
    return found;
}
