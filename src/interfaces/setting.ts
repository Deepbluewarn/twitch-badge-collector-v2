export interface SettingInterface {
    position: 'up' | 'down';
    pointBoxAuto: 'on' | 'off';
    darkTheme: 'system' | 'light' | 'dark';
    chatTime: 'on' | 'off';
    maximumNumberChats: number;
    advancedFilter: 'on' | 'off';
    platform: 'twitch' | 'chzzk';
    /** 호스트 채팅창에서 수집된 채팅 좌측에 마커 표시할지. default 'on'. */
    collectedChatMarker: 'on' | 'off';
    /** 모아보기 컨테이너 "맨 아래로" FAB 표시 여부. default 'on'. */
    jumpToBottomButton: 'on' | 'off';
    /** 새로고침/탭전환 후 수집된 채팅 복원 기능. default 'on'. off면 매번 빈 상태로 시작. */
    chatPersistence: 'on' | 'off';
    /** 모아보기 표시 방식. inline=원본 채팅창과 합쳐 표시 (기본). floating=별도 아이콘+팝오버. */
    displayMode: 'inline' | 'floating';
    /** floating 모드 팝오버 배경색. 빈 문자열이면 자동 감지(다크/라이트). hex/rgba. */
    floatingBgColor?: string;
    /** 클린봇이 가린 채팅을 수집 창에서 접어 두고 누르면 펼지(fold), 바로 원문으로 보일지(show). 치지직의 클린봇 설정과 관계없다. default 'fold'. */
    chzzkCleanbot: 'fold' | 'show';
    /** 치지직 전용 — 호스트 채팅 사이드바를 비디오 좌/우 어느 쪽에 둘지. default 'right'(치지직 기본). */
    chzzkChatSide: 'right' | 'left';
    /** 치지직 채팅창 가장자리를 끌어 폭을 바꾼다(content-scripts/chzzk/chat-width.ts). default 'off' */
    chzzkChatResize: 'on' | 'off';
    /** 치지직 원래 채팅의 프로필 창에 "ID 복사" 버튼을 붙일지. default 'on'. */
    chzzkProfileCopyId: 'on' | 'off';
    /** 치지직 고정 카드(미션, 예측) 아래부터 수집 창을 그린다. 수집 창이 위에 있을 때만 */
    chzzkClearFixedOverlay: 'on' | 'off';
    /** 치지직 원래 채팅의 닉네임을 가명으로 보이고 배지를 숨긴다(채팅 스크램블). default 'off'. */
    chzzkScramble: 'on' | 'off';
    /** 라이브 채팅의 입력창, 후원 순위, 위쪽 카드(승부예측, 미션, 하이프 트레인 등)를 접는다(채팅창 간소화). default 'off'. */
    slimChat: 'on' | 'off';
    /**
     * 치지직 라이브 — 모아보기 채팅을 사용자 템플릿으로 그릴지. default 'off'.
     * off면 치지직 원본을 복제한다(원본 우선, 원본이 늦으면 기본 템플릿으로 대체).
     * 템플릿 본문은 storage.local의 별도 키(src/render/template-store.ts).
     */
    chzzkCustomTemplate: 'on' | 'off';
    /** 익명 사용 통계(src/telemetry). default 'on'. Firefox 빌드에선 쓰지 않는다. */
    anonymousStats: 'on' | 'off';
    /** 수집 창에서 바로 탭 고르기(손잡이 막대, 팝오버 창 머리 줄). default 'off' — 기본은 팝업에서 고른다. */
    collectTabPicker: 'on' | 'off';
    /** 수집 창의 채팅을 누르면 원본 채팅창을 그 채팅으로 옮긴다. default 'off'. */
    jumpToOriginal: 'on' | 'off';
    /** 캡처 이미지 한 장에 담는 최대 채팅 수. 넘으면 여러 장으로 나눈다. default 200. */
    captureChatsPerImage: number;
}

export interface SettingReducerActionTypes {
    SET_POSITION: "SET_POSITION";
    SET_POINT_BOX_AUTO: "SET_POINT_BOX_AUTO";
    SET_DARK_THEME: "SET_DARK_THEME";
    SET_CHAT_TIME: "SET_CHAT_TIME";
    SET_MAXIMUM_NUMBER_CHATS: "SET_MAXIMUM_NUMBER_CHATS";
    SET_ADVANCED_FILTER: "SET_ADVANCED_FILTER";
    SET_PLATFORM: "SET_PLATFORM";
    SET_COLLECTED_CHAT_MARKER: "SET_COLLECTED_CHAT_MARKER";
    SET_JUMP_TO_BOTTOM_BUTTON: "SET_JUMP_TO_BOTTOM_BUTTON";
    SET_CHAT_PERSISTENCE: "SET_CHAT_PERSISTENCE";
    SET_DISPLAY_MODE: "SET_DISPLAY_MODE";
    SET_FLOATING_BG_COLOR: "SET_FLOATING_BG_COLOR";
    SET_CHZZK_CHAT_SIDE: "SET_CHZZK_CHAT_SIDE";
    SET_CHZZK_PROFILE_COPY_ID: "SET_CHZZK_PROFILE_COPY_ID";
    SET_CHZZK_CHAT_RESIZE: "SET_CHZZK_CHAT_RESIZE";
    SET_CHZZK_CLEAR_FIXED_OVERLAY: "SET_CHZZK_CLEAR_FIXED_OVERLAY";
    SET_CHZZK_SCRAMBLE: "SET_CHZZK_SCRAMBLE";
    SET_SLIM_CHAT: "SET_SLIM_CHAT";
    SET_CHZZK_CUSTOM_TEMPLATE: "SET_CHZZK_CUSTOM_TEMPLATE";
    SET_ANONYMOUS_STATS: "SET_ANONYMOUS_STATS";
    SET_COLLECT_TAB_PICKER: "SET_COLLECT_TAB_PICKER";
    SET_CHZZK_CLEANBOT: "SET_CHZZK_CLEANBOT";
    SET_JUMP_TO_ORIGINAL: "SET_JUMP_TO_ORIGINAL";
    SET_CAPTURE_CHATS_PER_IMAGE: "SET_CAPTURE_CHATS_PER_IMAGE";
    SET_MULTIPLE: "SET_MULTIPLE";
}

export interface SettingReducerAction {
    type: SettingReducerActionTypes[keyof SettingReducerActionTypes];
    payload?: any;
}

export type SettingRecord = Record<keyof SettingInterface, SettingInterface[keyof SettingInterface]>;