# Badge Collector

A browser extension that injects a secondary chat panel into Twitch and Chzzk (Naver) live/VOD pages. The panel collects messages from the host page's native chat that match user-defined rules, letting viewers track specific chatters or topics without scrolling the firehose.

## Language

### Core artifacts

**Container**:
The secondary chat panel injected into the host page, alongside the native chat. Messages flow into it from the host's chat stream once they pass the user's filters.
In Korean UI copy the panel is **수집 영역**, the chats in it are **수집된 채팅**, and the act is **수집**.
_Avoid_: wrapper, list-container, chat area, mini, panel; in UI copy, 모아보기.

**Collected List**:
The chats of the channel being watched that passed the user's filters, in order. The **Container** only shows it; the list exists whether or not a Container is on screen.
In Korean: **수집 목록**. The panel that shows it is the **수집 창** (Container).
_Avoid_: buffer, savedChats, 채팅 버퍼, 저장된 채팅 (that is what 채팅 유지 writes to storage).

**Host page**:
The Twitch or Chzzk page the extension attaches to. The user interacts with both the host's native chat and the **Container** simultaneously.
_Avoid_: target site, page.

**Platform**:
Either `twitch` or `chzzk`. Determines which DOM contracts, badge formats, and inject scripts apply.
_Avoid_: site, service, provider.

**Platform Adapter**:
A runtime carrier of all Platform-specific behaviour — chat extraction, current-channel detection, page-mode detection, drag-ratio math. Each Host page has exactly one Adapter (`TwitchAdapter` or `ChzzkAdapter`) implementing the `PlatformAdapter` interface in [src/platform/](src/platform/). Consumers (Container, Handle, Local view, Filter Group evaluator caller) depend on the Interface, not the concrete Platform.
_Avoid_: platform helper, platform utils.

### Filter system

The filter system is a **fixed two-level tree** that decides which chat messages from the **Host page** flow into the **Container**.

**Filter Group**:
The user's complete filter configuration; an ordered list of composite **Filter Elements**.
_Avoid_: filter list, filter set, top-level filter.

**Filter Element**:
A node in the filter tree. Top-level Filter Elements (members of a **Filter Group**) are always *composite* — they hold a **Channel Scope**, a **Filter Type**, and a nested **Filter**. Nested Filter Elements (members of a **Filter**) are always *atomic* — a primitive match (**Filter Category** + value + Filter Type).
_Avoid_: rule, condition, sub-filter.

**Filter**:
A conjunction of atomic Filter Elements wrapped inside a composite Filter Element. *All* atomic elements must match for the composite element to fire.
_Avoid_: inner filter, sub-rule.

**Filter Type**:
The same enum (`include`/`exclude`/`sleep`) plays two roles depending on whether it sits on a *composite* Filter Element or an *atomic* one. Both encodings are intentional and produce a consistent user-facing model.

| Value | On a composite Filter Element (terminal action) | On an atomic Filter Element (boolean modifier) |
|---|---|---|
| `include` | Admit the chat; keep evaluating later composites in case one overrides | Identity — take the primitive match as-is |
| `exclude` | Drop the chat immediately and short-circuit the rest of the **Filter Group** | NOT — negate the primitive match (used to express "absence of …") |
| `sleep` | Skip this composite — it has no effect on the verdict | The atomic always evaluates false, which collapses its parent composite to *no effect on the verdict* (same observable outcome as a composite-level `sleep`) |

The atomic-level `exclude` is what lets a single composite express both presence and absence — e.g. `(NOT has 스트리머-badge) AND (has 매니저-badge)` is one composite with two atomics, the first set to `exclude`, the second to `include`.

**확정되지 않은 필드 (unavailable)**:
Host page 구조가 바뀌어 **Platform Adapter**가 어떤 필드를 못 뽑았을 때, 그 사실을
`ChatInfo.unavailable`에 실어 보낸다.

`evaluateFilterGroup`은 이 값을 **한 가지 경우에만** 쓴다 — 해당 Category에 `exclude`
atomic이 걸린 composite를 평가에서 제외한다. 값을 모르면 atomic이 false가 되는데,
`exclude`가 그걸 뒤집어 true로 만들어서 "이 배지 없는 사람" 같은 조건이 전원 매칭으로
변하기 때문이다.

**`include` atomic은 막지 않는다.** 값을 모르면 매칭이 안 될 뿐이고 그건 정직한 결과다.
composite를 통째로 건너뛰면 판정이 틀렸을 때 멀쩡히 동작하던 필터까지 같이 꺼진다 —
사용자에게 아무 이득 없이 기능만 잃는 실패다.

현재 **`ChzzkAdapter`가 `name`에 대해서만** 채운다 (작성자 없는 채팅은 없으므로 채팅
단위로 바로 확정 가능). `badge`는 출처를 둘로 둬서(React props 유래 data 속성 + selector)
selector가 깨져도 동작하므로 판정이 필요 없고, `keyword`는 판정할 독립 근거가 없어
다루지 않는다. `TwitchAdapter`는 채우지 않는다.
_Avoid_: missing, empty, null 필드.

**Filter Category**:
Which chat property an atomic Filter Element checks. One of `badge`, `name`, `keyword`, `kind`.
`kind`(채팅 종류)는 후원, 구독자, 구독 알림(선물 포함), 비트, 이모티콘만이다. 구독자는 구독자가 쓴 채팅이고 구독 알림은 알림 채팅이다. 후원(금액), 구독자(누적 개월), 비트(개수)에는 `min`("N 이상")을 붙일 수 있고, 수는 `kindAmounts`에 온다. 수나 구독 여부만 못 읽은 채팅은 그 조건을 불일치로 쓴 필터에서만 빠진다. 플랫폼마다 쓰는 값이 다르고(치지직은 비트 없음, 트위치는 후원 없음, `PlatformAdapter.chatKinds`), 값을 못 읽으면 `unavailable`에 `kind`를 싣는다.
치지직 `name`은 사람으로 고를 수 있다(`userId` = userIdHash = 그 사람의 채널 ID). 그러면 `value`는 고른 때의 닉네임(표시용)이고 판정은 ID로 하므로 닉네임을 바꿔도 맞는다. 채팅에서 ID를 못 꺼내면(`ChatInfo.userId` 없음) 닉네임으로 맞춘다.

**Channel Scope**:
An optional restriction on a composite Filter Element making it fire only when the chat originates from a specific channel (Twitch `channelLogin` / `channelId`, Chzzk `channelId`). Unscoped composites apply across all channels.

**Collect Tab**:
A named partition of the **Filter Group** that splits the **Container** into tabs ([src/filter/tabs.ts](src/filter/tabs.ts)). Each composite Filter Element belongs to one tab via `tabId`; a missing or deleted `tabId` means the first tab, so filters made before tabs existed need no migration. Tabs are shared by both **Platforms**.
Each chat is evaluated **per tab, in isolation**: a tab's `exclude` only affects that tab. The chat is collected if any tab passes, and remembers which tabs it passed. Every tab always collects; choosing a tab (popup, or the in-Container button when enabled) only changes which chats the **Container** shows. The chat cap is counted per tab.
Marker color: the first passing tab that has a color, else the composite's marker color, else the default yellow.
In Korean UI copy the feature is **수집 창 탭**; inside the screen just **탭**.
_Avoid_: set, 벌, filter set; **필터 그룹** (that is the whole **Filter Group**); 수집 탭.

## Relationships

- A **Host page** has exactly one **Container** injected by the extension.
- A **Container** is bound to exactly one **Platform**.
- A **Filter Group** contains zero or more composite **Filter Elements** (evaluated in order).
- A composite **Filter Element** wraps exactly one **Filter**.
- A **Filter** contains one or more atomic **Filter Elements** joined by AND.
- The filter tree is fixed at depth 1 — atomic Filter Elements never wrap another Filter.

## Example dialogue

> **Dev:** "If a user creates a Filter Group with two composite Filter Elements — one `include` for `badge:subscriber` on channel `cohh`, and one `exclude` for `keyword:spam` — and a chat comes in matching both, what ends up in the Container?"
>
> **Domain expert:** "An `exclude` Filter Element short-circuits the Filter Group as soon as its inner Filter matches — the chat is dropped. An `include` only sets the admit verdict but keeps evaluating in case a later `exclude` overrides it. So in this case the spam keyword wins: the chat is dropped from the Container regardless of the subscriber badge."

## Domain modules

- **수집**: [src/collect/](src/collect/). 수집 창(React) 밖에서 돌고, 콘텐츠 스크립트가 페이지마다 한 벌 만든다([ADR 0004](docs/adr/0004-collected-list-outside-pane.md)). 수집 창은 [usePaneChats](src/hooks/usePaneChats.tsx)로 목록을 구독해 그리기만 한다.
  - [collector.ts](src/collect/collector.ts) 수집기: 채팅을 받아 판정한다. 같은 채팅은 한 번만 판정하고 결과를 판정 기록 하나에 적는다. 걸리지 않은 채팅도 적는다.
  - [collected-list.ts](src/collect/collected-list.ts) **Collected List**: 순서, 중복, 최대 개수, 저장. 필터는 모른다.
  - [session.ts](src/collect/session.ts): 둘을 묶고 설정, 필터, 지금 보는 방송을 따라가게 한다. 방송 이동은 메시지를 처리하기 직전에 주소를 읽어 안다. 목록과 판정 기록을 함께 지우는 일(방송 이동, 끄기, 되감기)은 여기서만 한다.
- **Filter Group evaluation**: [src/filter/evaluate.ts](src/filter/evaluate.ts) — `evaluateFilterGroup(chat, filterGroup, channelId?) → { pass, markerColor }`. Pure function, no React/DOM. 수집 창은 탭마다 `evaluateTabs`로 부른다. 필터 시험처럼 줄마다, 조건마다 결과가 필요하면 `explainFilterGroup`을 읽는다. 두 판정은 `compositeSkip`(판정에서 빠지는 composite)과 `conditionMatches`(조건 하나)를 같이 써서 어긋나지 않는다.
- **Filter 저장소**: [src/filter/store.ts](src/filter/store.ts) — 필터(`filter`)와 **Collect Tab**(`collectTabs`)은 한 덩어리라 함께 읽고 함께 쓴다. 저장된 값은 `normalizeFilterGroup`으로 한 번 다듬는다(조건 없는 필터, 값이 문자열이 아닌 필터는 버리고, 플랫폼 없는 옛 필터는 트위치). React 밖(보관함 피드)은 `watchFilterState`, 팝업은 `useFilterState`, 설치와 업데이트 이전은 `updateStoredFilters`. 수집 창에 보이는 탭(`collectTabActive`)은 화면 상태라 `useActiveTab`이 따로 다룬다.
- **Filter Group 명령**: [src/filter/commands.ts](src/filter/commands.ts) — `runFilterCommand(state, command) → 다음 상태 + 결과`. 필터와 탭을 바꾸는 일(추가, 고치기, 조건 빼기, 삭제, 탭 옮기기, 탭 지우기, 가져오기)은 모두 여기를 지난다. 같은 필터 기준은 [duplicate.ts](src/filter/duplicate.ts) 하나이고, 마지막 조건을 빼면 필터를 지운다. [useFilterGroup](src/hooks/useFilterGroup.ts)은 `run(command)`으로 명령을 돌려 저장하고 거절을 알리는 adapter다.
- **배지 조건**: [src/filter/badge.ts](src/filter/badge.ts) `badgeCondition`이 배지를 atomic Filter Element로 만든다. 이름 "그룹: 이름"을 만들고 나누는 일은 의존성 없는 [src/filter/badge-name.ts](src/filter/badge-name.ts)(background 이전도 쓴다). 이름 자체에 ':'가 있는 배지가 있어 첫 ':'에서 나눈다.
- **Filter validation**: [src/filter/validate.ts](src/filter/validate.ts) — `validateFilterList(filter)` returns `{valid:true}` or `{valid:false, error: FilterValidationError}` (error code, not localized string).
- **Container layout**: [src/content-scripts/base/layout.ts](src/content-scripts/base/layout.ts) — `applyPosition`, `applyRatio`. Owns the 3 element ID convention, `order`/`height` rules.
- **Platform adapters**: [src/platform/](src/platform/) — `PlatformAdapter` interface + `TwitchAdapter`/`ChzzkAdapter` impls. Each carries `extract`, `getCurrentChannelId`, `getPageMode`, `computeDragRatio`.
- **Selector 건강 검사**: [src/platform/selector-health.ts](src/platform/selector-health.ts) — `inspectSelectors`. **진단 리포트 전용**이고 런타임 동작에는 영향을 주지 않는다. 판정은 3상태(`ok`/`broken`/`unknown`)이며, 채팅이 0개면 채팅 의존 selector는 판정하지 않는다 — 리포트를 읽는 사람이 "멀쩡함"과 "판단 근거 없음"을 구별해야 오진하지 않는다.
  - 한때 이 판정으로 필터를 끄고 배너까지 띄웠으나 전부 걷어냈다. "badge selector 0건"은 배지 단 사람이 아무도 없을 때도 성립해서, 그 오탐이 멀쩡한 사용자의 배지 필터를 통째로 껐다. 감지해서 끄는 것보다 **깨져도 동작하게** 만드는 쪽이 맞다 (배지 이중 출처).
- **치지직 소켓 렌더 모드**: [src/content-scripts/chzzk/ws-tap.ts](src/content-scripts/chzzk/ws-tap.ts) → [src/platform/chzzk-socket.ts](src/platform/chzzk-socket.ts) → [src/render/chzzk-render.ts](src/render/chzzk-render.ts). 치지직 라이브는 HTML(selector) 대신 **채팅 소켓 패킷**으로 수집하고 템플릿으로 직접 그린다 — host DOM이 바뀌어도 수집이 깨지지 않게 하려는 것. MAIN world가 `WebSocket` 생성자를 감싸 채팅 소켓에 listener만 하나 더 붙이고(연결을 새로 만들지 않는다), ISOLATED의 수집기가 그 채팅을 필터, 렌더해 수집 목록에 넣는다. 프로토콜 실측 근거와 결정 사항은 [docs/reports/2026-10-10-chzzk-socket-protocol.md](docs/reports/2026-10-10-chzzk-socket-protocol.md).
  - 프로토콜 변화는 소켓 카나리(ovm에서 매시간, [docs/monitoring.md](docs/monitoring.md), 판정 [scripts/canary/socket-check.ts](scripts/canary/socket-check.ts))가 소켓 응답만으로 잡는다 — 확장 동작은 보지 않는다. 처음 보는 cmd·메시지 종류 등은 경고, 파서가 의존하는 필드 소실은 오류.
  - OTA로 비율 배포한다: `constants.socketRenderPercent`(설치별 무작위 숫자 0~99가 이보다 작으면 켬), `constants.socketRender: 0`은 전원 비상 끄기. 탭 신호가 한 번도 안 오면 HTML 경로로 자동 대체된다. 꺼진 사용자에겐 설정 페이지 사이드바의 "채팅 스타일"도 숨긴다(커스텀 템플릿은 소켓 모드에서만 동작). v2.20.0은 rev 16(`socketRenderPercent: 0`)으로 꺼진 채 배포 — [docs/ota-selectors.md](docs/ota-selectors.md) 시나리오 D. 원격 조절은 OTA `constants.socketRenderPercent`/`socketRender` ([docs/ota-selectors.md](docs/ota-selectors.md) 시나리오 D).
  - 다시보기는 소켓이 아니라 REST(`/videos/{no}/chats`, ~45초 분량 선행)라 [src/content-scripts/chzzk/rest-tap.ts](src/content-scripts/chzzk/rest-tap.ts)가 XHR/fetch 응답을 엿본다. 받아 둔 채팅은 host가 재생에 맞춰 원본을 그리는 순간 판정하고(필터가 그사이 바뀔 수 있어서) 원본을 복제한다 — 시점·모양은 기존 HTML 경로와 같다. 받아 두지 못한 채팅은 HTML 경로로 처리한다(다시보기는 어차피 원본 시점이라 대체 비용이 없다). 다시보기 host key는 랜덤 꼬리 없이 `${userIdHash}_${messageTime}`.
  - 차단: host는 로그인 시청자가 차단한 사용자의 채팅을 그리지 않는다(권한 있는 매니저 등은 예외). rest-tap이 차단 목록(`privateUserBlocks/allUserIdHash`) 응답을 엿보고, 차단 사용자의 채팅은 "원본이 안 오면 직접 그리기"를 하지 않는다 — host가 그렸을 때만 넣는다. 그래서 권한 여부를 따로 알 필요가 없다.
  - 필터 판정은 원문 기준이다. 클린봇·운영자 블라인드는 표시 단계에서만 가린다(클린봇은 클릭하면 원문 이탤릭).
  - 표시는 원본 우선이다(설정 없음). 필터를 통과한 소켓 채팅의 host 원본을 기다렸다가 복제한다 — 원본이 그려지면 기존 HTML 경로와 같은 결과이고, 1.2초(실측 p95 근처) 안에 안 그려지면 일단 직접 그리고, 원본이 10초 안에 오면 원본으로 교체한다(최악이 한 번 바뀌는 정도). 템플릿 렌더러는 이 대체 경로와 블라인드 표시에 쓰인다. host는 소켓 도착 후 실측 p50 ~0.4초, max ~2.1초 뒤에 그린다.
  - 사용자 템플릿: 설정 페이지 `/template`에서 편집하고(진입은 설정 페이지 사이드바의 "채팅 스타일"), 설정 `chzzkCustomTemplate`(그 화면의 "채팅 스타일 사용")을 켜면 원본을 기다리지 않고 그 템플릿으로 그린다(끄면 원본 우선). 화면은 위에 AI 입력, 아래에 부분 목록([PartList](src/components/template/PartList.tsx)), 미리보기, 고른 부분의 설정이고, "HTML 편집"을 누르면 미리보기 옆이 편집기([HtmlEditor](src/components/template/HtmlEditor.tsx))로 바뀐다. 편집기의 값과 조건 목록은 [value-completion.ts](src/components/template/value-completion.ts). 저장하지 않은 HTML이 있으면 AI는 템플릿을 바꾸지 않는다(`keepTemplate`). 본문은 storage.local `chzzkTemplates`([src/render/template-store.ts](src/render/template-store.ts)), 기본값과 같은 종류는 저장하지 않는다. 채팅 데이터는 항상 escape되고, 렌더 결과는 DOMPurify + 2차 scrub을 거친다.
  - 확장과 끊긴 동안(업데이트의 빈틈): 페이지에서 도는 코드는 문구와 저장소 감시를 [extension-api.ts](src/utils/extension-api.ts)로만 쓴다(시험이 import를 따라가 확인). 수집 창의 버튼은 [PartBoundary](src/components/Extension/PartBoundary.tsx)로 감싸, 버튼에서 난 예외가 채팅을 지우지 않게 한다. 새 버튼은 컴포넌트로 만들어 감싼다.
  - AI로 스타일 변경(실험 기능): [src/render/jev/](src/render/jev/). 입력([StyleAsk](src/components/style-ask/StyleAsk.tsx))은 채팅 스타일 설정 화면에만 있고(2026-12-27 결정: 수집 창 안에서 난 예외가 수집한 채팅까지 지운다), 요청과 저장은 백그라운드 `runStyleAsk` 한 곳이 한다. 코드가 문장을 절로 나누고([questions.ts](src/render/jev/questions.ts) `clausesOf`), Jev는 1차에서 절마다 부분과 항목을, 2차에서 그 항목의 방향, 세기, 색상, 밝기, 선명도, 위치를 고르고, [plan.ts](src/render/jev/plan.ts)가 지금 스타일에 적용한다. 변경은 최근 10번까지 차례로 되돌리고, 그 뒤에 직접 바꾼 값은 남긴다(`undoChange`). 배치와 조각 순서(`TemplateLook.arrange`)는 정해진 조각을 [chzzk-templates.ts](src/render/chzzk-templates.ts)가 조립한다. 템플릿이 바뀌면 이미 그려진 채팅도 소켓 원본으로 다시 그린다. 새로고침 전 채팅은 원본이 없어 그대로다. 정확도 시험은 `scripts/jev/style-eval.ts`. 지금 스타일 값은 Jev에 보내지 않는다. 내 키와 전체 토큰 한도는 필터의 AI로 만들기와 함께 쓰고, 대기 시간과 하루 횟수는 따로 센다(`JevState.styleQuota`). 입력칸 아래 예시 버튼은 Jev를 부르지 않고 정해 둔 변경을 적용한다(`runStyleExample`). `questions.ts`는 사이트 리포 `lib/style-jev-questions.ts`와 같은 파일이다.
- **프로필 창의 ID 복사 (치지직 전용)**: [src/content-scripts/chzzk/profile-actions.ts](src/content-scripts/chzzk/profile-actions.ts) — 원래 채팅에서 닉네임을 누르면 뜨는 프로필 창에 "ID 복사"를 붙인다. 설정 페이지 닉네임 칸에 붙여 넣으면 그 사람으로 고른다. 창에는 사람 ID가 없어서, 누르는 순간 그 채팅의 host key에서 꺼내 둔다. 치지직이 창 높이를 잰 뒤에 붙으므로 넘친 만큼 창을 올린다. 선택자는 OTA `profilePopup`, `profilePopupActions`로 바꿀 수 있고 번들 JSON에는 넣지 않았다(기본값은 코드에).
  - 창에서 필터를 바로 넣고 빼는 버튼은 만들었다가 걷었다. 그 사람이 든 배열 필터, 닉네임으로만 넣은 필터, 채널 지정 필터와 겹칠 때 창에 보일 상태가 복잡해져서, 필터 설정은 설정 페이지에서만 한다.
- **Selector 문법 헬퍼**: [src/platform/selector-syntax.ts](src/platform/selector-syntax.ts) — `splitSelectorBranches` / `extractClassHashes`. 의존성 0이라 확장 런타임과 canary 스크립트가 공유. rev 14부터 fragile selector는 콤마 selector list로 이중화되어 있고, branch 하나가 죽어도 전체는 매칭되므로 branch 단위로 쪼개 봐야 조기 감지가 된다.
- **영상 양옆 영역 맞교환 (치지직 전용)**: [src/content-scripts/chzzk/chat-side.ts](src/content-scripts/chzzk/chat-side.ts) — 설정 `chzzkChatSide`. 기본 `[전역 내비][영상][채팅]`을 `[채팅][영상][전역 내비]`로 통째로 뒤집는다. **`position`(위/아래)과는 다른 축**: `position`은 채팅 사이드바 *안에서* 수집 영역과 원본 채팅의 상하 순서다.
  - 두 영역은 배치 방식이 달라 스위치도 둘이다. **채팅 사이드바**는 부모가 flex row에 [영상, aside] 순서라 `order: -1` 한 줄이면 끝 — 측정이 필요 없어 호스트 DOM보다 먼저 켜둘 수 있다(깜빡임 없음). **전역 내비**는 `position: fixed; left: 0`에 `#layout-body`가 `padding-left`로 자리를 비워주는 구조라, `right: 0`으로 보내면서 padding도 반대쪽으로 옮겨야 한다.
  - 그 폭이 펼침/접힘에 따라 달라진다(실측 240px ↔ 82px). 상수로 박거나 hash 붙은 `_is_expanded_` 클래스로 분기하는 대신 **호스트가 실제로 그린 폭을 ResizeObserver로 읽어 CSS 변수(`--tbc-sidebar-w`)로 넘긴다.** 그래서 전역 내비 스위치는 폭 측정에 성공해야만 켜진다 — 추측값으로 켜면 내비가 영상을 덮거나(과소) 오른쪽에 빈 띠가 생긴다(과다).
  - 스타일을 호스트 노드에 직접 박지 않고 `<html>` 속성/변수 + CSS로 건다. 두 aside 모두 치지직 React 소유라 reconcile 때 inline style이 날아갈 수 있지만 `<html>`은 React 트리 밖이다. 덕분에 설정 변경이 reload 없이 즉시 먹는다.
  - 전체화면 keep-alive와 충돌하지 않는다. 그쪽은 채팅 aside를 `position: absolute`로 화면 밖에 빼는데 흐름에서 빠지면 order는 무의미하고, HIDE_PROPS에 order가 없어 override 해제 시 규칙이 그대로 다시 산다.
- **Selectors manifest 전달 (realm 2개)**: [src/platform/host-selectors.ts](src/platform/host-selectors.ts) — 확장은 페이지당 ISOLATED(content script)와 MAIN(inject) 두 벌이 돈다. MAIN은 `browser` API가 없어 storage를 못 읽으므로, **OTA manifest가 MAIN에 닿는 유일한 경로는 ISOLATED의 `postMessage`다.** `manifestReady`는 "manifest를 받았다"가 아니라 "이제 시작해도 된다"를 뜻한다 — MAIN은 기다리지 않고 bundled로 즉시 resolve하고, 대신 수신 리스너를 세션 내내 열어둔다.
  - 예전엔 MAIN이 200ms 기다렸다가 타임아웃되면 리스너까지 제거했다. chzzk MAIN은 `document_start`, ISOLATED는 `document_idle`이라 그 사이에 HTML 파싱 전체가 들어간다 — 200ms는 늘 타임아웃됐고, 뒤늦게 온 manifest는 받는 사람이 없어 버려졌다. **OTA를 push해도 MAIN world는 영원히 bundled로 동작했고, 아무 신호도 남지 않았다.** 지금은 양방향 핸드셰이크(ISOLATED push + MAIN의 `tbcv2-selectors-request`)라 누가 먼저 뜨든 한쪽은 걸린다. 자세한 절차는 [docs/ota-selectors.md](docs/ota-selectors.md).
- **Chat attribute contract**: [src/interfaces/chat-attributes.ts](src/interfaces/chat-attributes.ts) — `CHAT_ATTR` 상수 객체와 `PROCESSED_CHAT_CLASS`. inject 스크립트가 host page 채팅 노드에 박는 `data-tbc-chat-*` 속성과, 수집기가 원본 줄에 붙이는 표시 클래스를 한 곳에 명시. inject ↔ Adapter.extract / collector가 모두 이 상수를 참조해 컴파일 타임 sync.
- **GlobalSetting cross-entrypoint sync**: [src/hooks/useGlobalSettingExtension.ts](src/hooks/useGlobalSettingExtension.ts) — `browser.storage.local`이 source of truth. 4개 entrypoint(popup/setting/welcome/Container)가 각자 hook을 호출하지만 `storage.onChanged` 리스너로 다른 entrypoint의 변경을 자기 state에 자동 반영. 자기 변경의 echo는 비교 후 no-op이라 루프 없음.
- **번역 (두 체계 공존)**: surface에 따라 다른 걸 쓴다 — 섞으면 화면에 번역 키가 그대로 찍힌다.
  - `browser.i18n.getMessage` + [public/_locales/](public/_locales/) — **popup, content script, Container**. 브라우저가 항상 먼저 준비하고 ko/en/ru를 커버한다. 치환이 필요한 메시지는 `placeholders`를 선언할 것 (`$1` 위치 치환만으로는 브라우저별 동작 보장 안 됨).
  - `useTranslation` + [src/translate/](src/translate/) — **설정 페이지 entrypoint 전용**. `@/translate/i18n` import가 [src/entrypoints/setting/main.tsx](src/entrypoints/setting/main.tsx)에만 있어서, 다른 entrypoint에서 `useTranslation`을 쓰면 init이 안 된 상태로 키 문자열이 노출된다.
  - 남은 함정: [useFilterGroup](src/hooks/useFilterGroup.ts)이 `t()`로 alert 메시지를 만드는데 Container 트리에도 들어 있다. Container는 `checkFilter`만 써서 그 경로에 도달하지 않아 현재는 문제가 없지만, Container에서 filter 추가/검증 경로를 쓰게 되면 키가 노출된다. Container에 i18next를 init하면 content script 번들이 ~57KB 늘어나므로(실측), 그때는 해당 메시지를 `_locales`로 옮기는 쪽이 낫다.

## Flagged ambiguities

- API client classes live as plain factories at [src/api/](src/api/) — `createTwitchAPI()` / `createChzzkAPI()`. Consumers call the factory directly (`useChannelInfo` via `useMemo`, Adapter at construction). No more legacy hook/Context layering.
