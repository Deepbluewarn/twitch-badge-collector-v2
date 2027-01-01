# OTA — host selector hotfix

호스트(트위치/치지직)가 채팅창 class를 바꾸면 확장이 깨짐. 이 시스템으로 **코드 재배포 없이 selector만 JSON으로 push**해서 hotfix.

## 어떻게 동작하나

**v2.18.16+ 빌드 (신):**
- 번들 fallback: `src/platform/bundled-selectors.prod.json` (확장에 포함, build-time).
- OTA target: `https://cdn.jsdelivr.net/gh/Deepbluewarn/twitch-badge-collector-v2@master/src/platform/bundled-selectors.prod.json`
- → master의 `bundled-selectors.json`은 dev 작업 공간(자유 편집). 신 사용자 영향 X.

**v2.18.15 이전 빌드 (구):**
- 번들 fallback + OTA target = `bundled-selectors.json` (단일 파일).
- 옛 코드가 박힌 URL이라 변경 불가. master `bundled-selectors.json` 푸시 = 옛 사용자에게 즉시 배포됨. **신중히.**

**공통:**
- 사용자측 SW가 깰 때마다 `fetchIfStale()` → jsDelivr CDN에서 fetch.
- 받은 manifest는 `browser.storage.local`에 저장. content-script는 `manifestReady` 후 init.
- 1시간 stale 판정 + `rev` 비교. 활성 사용자는 SW wake가 잦아 ~1시간 내 갱신.
  받은 시각은 rev가 그대로여도 남긴다 (예전엔 적용될 때만 남겨서 SW wake마다 받았다 — 사용자당 하루 ~40번).

### realm 두 개 — MAIN은 storage를 못 읽는다

확장은 페이지당 두 벌이 돈다. ISOLATED(content script)는 `browser.storage`를 직접 읽지만,
MAIN(inject, React props 접근용)은 `browser` 자체가 없다. **MAIN이 manifest를 받는 유일한
경로는 ISOLATED의 `postMessage`다.**

- ISOLATED: storage 읽기가 끝나면 `manifestReady` resolve. 그 값이 곧 최신.
- MAIN: **기다리지 않는다.** bundled로 즉시 resolve하고, 대신 수신 리스너를 세션 내내 열어둔다.
  `reactPropsPaths`처럼 매 채팅 다시 읽는 값은 늦게 받아도 그 시점부터 최신이 된다.
  `init()`이 Observer로 붙잡아두는 `chatRoomLive`/`chatRoomVod`는 `onManifestChange`로 새 selector에 다시 붙는다.
  (예전엔 다음 SPA 이동까지 옛 selector를 감시해서, 번들 selector가 깨졌을 때 OTA를 push해도
  새로고침/직접 진입한 첫 페이지는 채팅이 비었다.)
- 핸드셰이크는 양방향이다. ISOLATED는 뜨면서 manifest를 한 번 push하고, MAIN은 로드 시
  `tbcv2-selectors-request`를 쏜다. 어느 쪽이 먼저 뜨든 두 경로 중 하나는 걸린다.

즉 `manifestReady`는 "manifest를 받았다"가 아니라 **"이제 시작해도 된다"**는 뜻이다.

> 예전엔 MAIN이 200ms 기다렸다가 타임아웃되면 **리스너까지 제거**했다. chzzk MAIN은
> `document_start`(host React보다 먼저 visibility를 위조해야 함), ISOLATED는 `document_idle`
> — 그 사이에 HTML 파싱 전체가 들어가므로 200ms는 늘 타임아웃됐고, 뒤늦게 도착한 manifest는
> 받는 사람이 없어 버려졌다. 결과적으로 **OTA를 push해도 MAIN world는 영원히 bundled로
> 동작했다.** 회귀 테스트: `src/platform/host-selectors-realm.test.ts`.

## 평소 사용법 (selector 한 줄 갱신)

### 신 빌드 사용자 (v2.18.16+) 대상

1. DevTools로 새 selector 확인.
2. (선택) `src/platform/bundled-selectors.json`에서 먼저 실험 — dev 빌드는 이걸 안 봄.
   하지만 옛 사용자에겐 즉시 전파됨 (구 빌드 OTA target이라). 신중히.
3. 검증되면 같은 변경을 `src/platform/bundled-selectors.prod.json`에 적용.
4. **`rev` 값 +1** (필수, strict monotonic).
5. master에 커밋 + 푸시. pre-push가 선택자 문법과 주소 규칙(`livePathRegex`, `vodPathRegex`, `channelIdPathIndex`)을 시험한다.
   사이트의 주소 형식이 실제로 바뀌어 규칙을 고쳤으면 `src/platform/host-selectors.test.ts`의 주소 예시도 함께 바꾼다.
   확장은 규칙의 형식만 검사한다(2.37.1 다음 버전부터). 형식이 깨진 manifest는 통째로 버리고 원래 것을 사용한다.
6. jsDelivr 캐시: ovm `ota` 작업이 10분 안에 리포와 비교해 purge한다. 새 rev가 닿으면 선택자 카나리와 주 경로 시험을 바로 돌리고,
   30분 넘게 안 닿으면 위험 알림이 온다([docs/monitoring.md](monitoring.md)). ovm이 멈췄을 때만 손으로 purge:
   ```
   https://purge.jsdelivr.net/gh/Deepbluewarn/twitch-badge-collector-v2@master/src/platform/bundled-selectors.prod.json
   ```
7. 사용자 측: 다음 SW wake 때 자동 갱신(받은 지 1시간 지났을 때). 주 경로 시험이 빈 프로필의 확장에 적용된 rev를 보고,
   jsDelivr rev보다 낮으면(형식 번호가 안 맞아 버려짐 등) `main:ota-rev` 위험을 낸다.

### 구 빌드 사용자 (v2.18.15 이하) 대상

`bundled-selectors.json` (확장자 .prod 없음) 수정 + 같은 절차. 두 파일 다 동기화 유지 권장
(옛 사용자 + 신 사용자 모두 같은 selector 받도록).

옛 사용자 비율이 충분히 낮아지면 `bundled-selectors.json`을 dev playground로 전환 가능
— 그땐 자유 편집해도 사용자 영향 X.

## selector 작성 원칙 (rev 14+)

### class hash에 의존하지 말 것

chzzk는 CSS-module hash를 빌드마다 재생성한다. `_container_` 하나만 봐도
`o04z9` → `zw6kq` → `1mc5x` 로 세 번 롤링했고, 매번 확장이 통째로 죽었다.

**hash 대신 구조/동작 앵커를 쓴다:**

| 앵커 종류 | 예 | 안정성 |
|---|---|---|
| aria/role 등 동작 유래 속성 | `button[aria-haspopup="true"]` | 높음 — 기능이 바뀌지 않으면 유지 |
| CSS-module의 *로컬 이름* 부분 매칭 | `[class*="_nickname_"]` | 중간 — hash만 빠지므로 롤링에 면역 |
| 태그 + 구조 | `p[class*="_text_"]` | 중간 |
| hash 전체 | `[class*="_container_1mc5x_"]` | **낮음 — 신규 사용 금지** |

### 콤마 selector list로 이중화

`querySelectorAll("A, B")`는 이미 OR이다. **성격이 다른 두 앵커**를 콤마로 이어붙이면
코드 변경 없이 이중화된다:

```json
"displayName": "button[aria-haspopup=\"true\"] [class*=\"_text_\"], [class*=\"_nickname_\"] [class*=\"_text_\"]"
```

주의사항:
- `extract`는 `querySelector`(첫 매치)를 쓴다. 두 branch가 **같은 노드**를 가리켜야 안전하다.
  다른 노드를 가리키면 문서 순서에 따라 결과가 달라진다.
- 같은 축의 변형을 나열하는 건 이중화가 아니다. 둘 다 같은 명명 규칙에 의존하면 함께 죽는다.
- 도네이션 채팅은 일반 채팅과 구조가 다르다 (버튼 class가 `_profile_button_`, 본문이 `<p>`,
  닉네임에 `_ellipsis_` 래퍼 없음). 두 케이스 모두 검증해야 한다.
- 배지 selector에는 `:has(> img)`를 붙인다. selector를 넓히면 `<img>` 없는 노드를 잡을
  수 있고, `extract`가 그 안의 img에 접근하기 때문이다.

### branch 사망은 조용하다: canary가 본다

이중화의 대가로 한쪽 branch가 죽어도 전체는 계속 매칭되어 아무 알림이 없다. canary는
`branchCounts`로 branch별 매칭을 따로 세고, 방문한 방송 전부에서 0개인 branch를 위험 사건으로
낸다(`scripts/canary/judge.ts`). 죽은 branch에도 hash 치환 후보를 찾아 알림에 싣는다. 이 알림을 받으면
**남은 branch까지 깨지기 전에** 죽은 branch를 교체한다. 2026-11-12에 배지 예비 branch가 죽었을 때는
이 알림이 ovm에서 로그로만 남아 놓쳤다.
사용자 진단 리포트에도 `branchCounts` / `health.degraded`로 같은 정보가 실린다.

## 사고 대응 자동화

| 계층 | 무엇 | 어디 |
|---|---|---|
| 감지 | 6시간마다(치지직 배포 감지 때는 바로) 라이브 채널과 다시보기 다수 방문, 방송 전체로 required selector, branch, 배지 놓침 판정 | ovm `canary`, `vod` 작업 ([docs/monitoring.md](monitoring.md)), `scripts/canary/chzzk.ts` |
| 후보 도출 | 깨진 selector와 죽은 branch의 hash 치환 후보를 **라이브 DOM에서 직접 검증** (cardinality 채점) | `scripts/canary/visit-channel.ts` |
| 알림 | ovm 상황실이 사건 단위로 Discord에 보낸다(깨짐은 6시간, 위험은 24시간마다 다시, 회복하면 한 번). 고칠 사건은 GitHub 이슈(`ops-alert`)로도 열고, 후보가 있으면 바꿀 JSON 줄을 본문에 싣는다. 처리는 로컬 스킬 `ops-alert`, OTA 푸시는 사람이 확인한 뒤 | `ops/watch/canary.ts`, `ops/watch/dispatch.ts` |
| 데이터 이중화 | 배지를 React props 유래 data 속성 + selector 두 출처에서 읽음 — selector가 깨져도 배지 필터 동작 | `src/platform/{chzzk,twitch}.ts` |
| 부분 수집 | 닉네임을 못 뽑아도 채팅을 버리지 않음. `exclude` atomic이 그 필드에 걸린 composite만 평가 제외 | `src/platform/chzzk.ts`, `src/filter/evaluate.ts` |
| 사용자측 자가복구 | 채팅창 앵커를 10초간 못 찾으면 세션당 1회 강제 OTA fetch. 그 외에는 평소 경로(SW wake + 1h TTL) | `src/utils/utils-common.ts` (`findElement`) |

**사용자 알림도, 런타임 판정도 하지 않는다.** 배너 + 즉시 OTA fetch + selector 판정으로 필터 끄기까지 만들어봤다가 전부 걷어냈다.

- 채팅 필터가 잠깐 안 되는 건 긴급 상황이 아니고, 확장이 알아서 띄우는 알림이 좁은 채팅창을 가리는 비용이 이득보다 크다.
- "required selector 0 = 깨짐" 판정에는 오탐이 있다. 채팅이 아직 없는 조용한 채널, **배지 단 사람이 아무도 없는 채널** 모두 성립한다. 그 오탐이 멀쩡한 사용자의 배지 필터를 확장이 스스로 꺼버리는 사고로 이어졌다.
- 무엇보다 **깨졌다고 필터를 끄는 건 대응이 아니다.** 사용자는 어차피 결과를 못 받는다. 감지해서 끄는 대신 **깨져도 동작하게** 만드는 쪽이 옳다 — 배지를 두 출처에서 읽으면 selector가 깨져도 필터가 산다.

`inspectSelectors`는 진단 리포트용으로만 남아 있다.

## 주의사항

### rev는 strictly monotonic
1, 2, 3... 순차 증가. 줄이거나 그대로면 갱신 안 됨. 충돌나면 더 올려.

### schemaVersion bump = OTA 깨짐
- 현재 `schemaVersion: 1`. JSON 구조 자체 바꿀 때만 bump.
- 옛 버전 extension은 schemaVersion mismatch → reject → bundled fallback 사용 → **그 사용자는 OTA 못 받음**. 결국 새 버전 release 동반해야 함.
- **최대한 피해**. 필드 추가는 optional로, 기존 필드 의미는 보존.

### 비활성 사용자는 갱신 늦음
- `alarms` permission 없음 → SW wake 이벤트(navigation, message 등)에 의존.
- 며칠~몇 주 stale 가능. 진짜 긴급한 selector 깨짐은 새 버전 release가 더 빠를 수도.

### selector 문법만 가능
JSON에 들어가는 건 CSS selector string / regex / react props path 등 **데이터**. 로직 변경(`if/else`, 새 분기)은 OTA로 못 함 — 코드 배포 필수.

### validation 한정적
현재 `host-selectors.ts:setManifest`가 `chatRoomLive` 존재 여부 정도만 체크. 잘못된 selector 푸시해도 stage에서 잡히지 않음. **로컬에서 동작 확인 후 푸시**.

## 디버깅

사용자측 콘솔 (`background.ts` / `host-selectors.ts` / `ota-fetch.ts`):

```
[OTA] ...
```

현재 적용된 manifest 확인:

```js
browser.storage.local.get('selectorsManifest').then(console.log)
```

bundled fallback 확인:

```js
fetch(browser.runtime.getURL('platform/bundled-selectors.json')).then(r => r.json()).then(console.log)
```

## 실전 시나리오

### A. 치지직 채팅창 class 바뀜
1. 새 class를 DevTools에서 확인.
2. `chzzk.selectors.chatRoomLive` 갱신 + `rev` +1.
3. 푸시 → 사용자 ~수 시간 내 자동 복구.

### B. 새 optional 필드 추가
- `schemaVersion` 그대로, `rev`만 bump.
- 옛 extension은 필드 무시 → 동작 그대로. 신규 코드는 새 필드 활용.

### C. 구조 변경 (예: selector path 자체 리네임)
- `schemaVersion` bump 강제 → OTA 흐름 단절.
- 새 버전 release 동반. 둘을 같은 PR로 묶고, 새 release publish 후 schemaVersion 푸시.

### D. 치지직 소켓 렌더 모드 — 비율 배포와 비상 끄기
치지직은 채팅 소켓을 탭해 채팅을 판정한다(`src/content-scripts/chzzk/socket-mode.ts`). 켜는 범위를 OTA로 조절한다.
- `platforms.chzzk.constants.socketRenderPercent` (0~100): 설치마다 무작위로 정해 저장해 둔 숫자(0~99)가 이 값보다 작은 사용자만 켠다. 값이 없으면 100(전원). 같은 사용자는 비율을 올려도 켜진 쪽에 남는다.
  개발 빌드(`npm run dev`)는 이 값을 무시하고 켠다 (`socketRender: 0`은 따른다).
- `constants.socketRender: 0`: 비율과 상관없이 **전원 끄기**(비상 스위치).
- 둘 다 ISOLATED가 읽으므로 사용자 쪽에선 manifest 갱신 후 **페이지 새로고침 시점부터** 적용된다.
- 꺼진 사용자에게는 설정 페이지 사이드바의 "채팅 스타일"도 숨겨진다(커스텀 템플릿이 소켓 모드에서만 동작하므로).

절차: 값을 바꾸고 `rev` +1 → 푸시 → (급하면) jsDelivr purge. 문제가 생기면 `socketRenderPercent: 0` 또는 `socketRender: 0`.

**현재 상태 (2026-10-24, rev 21): `socketRenderPercent: 100`** — v2.20.0은 꺼진 채(rev 16, 0%) 배포했고 rev 17에서 10%, rev 19에서 30%, rev 20에서 50%, rev 21에서 100%로 올렸다. 문제가 생기면 다시 낮출 수 있게 값은 남겨 둔다.

MAIN world의 소켓 탭 자체는 이 값과 관계없이 설치된다(listener만 붙는 수동 탭). 개별 디버그는 치지직 페이지 콘솔에서 `localStorage.setItem('tbc:socket-render', '0' | '1')` — OTA보다 우선한다(팝업 항목은 OTA·비율만 본다).

### E. 소켓, DOM 경로가 깨졌을 때
치지직 라이브는 소켓이 주 경로, DOM(HTML)이 대체 경로다. 어느 쪽이 깨졌는지 먼저 가린다.

| 깨진 곳 | 사용자에게 보이는 것 | 감지 | 대응 |
|---|---|---|---|
| 소켓: 신호가 전혀 없음 | DOM으로 자동 수집 | `main:socket-path` (위험) | 소켓 코드를 고쳐 릴리스 |
| 소켓: 신호는 오는데 채팅을 못 읽음 | **수집 창이 빔.** 자동 전환 없음 | `main:empty-pane`, `socket:<문구>` (깨짐) | 바로 OTA `socketRender: 0`, 그다음 소켓 코드를 고쳐 릴리스 |
| DOM: 내용 선택자(닉네임, 본문, 배지) | 라이브 수집은 계속됨. 1.2초 안에 원본이 없으면 직접 그림 | `selector:<이름>` (위험) | OTA로 선택자 수정. 대체 경로가 없는 상태이므로 미루지 않는다 |
| DOM: 채팅 컨테이너(`chatRoomLive`) | 소켓이 살아 있어도 수집 창이 안 생김 | `selector:chatRoomLive`, `main:no-pane` (깨짐) | 바로 OTA로 선택자 수정 |
| 둘 다 | 수집 안 됨 | 위 사건이 함께 열림 | 아래 순서 |

자동 전환이 없는 이유: `src/collect/collector.ts`의 `socketActive`는 연결 신호(`connected`)만 와도 켜지고 다시 꺼지지 않는다.
켜진 동안 DOM 채팅은 수집하지 않는다. 도중에 소켓 채팅만 끊긴 경우도 같다.

둘 다 깨졌을 때:
1. DOM부터 복구한다. 선택자는 OTA로 고칠 수 있지만 소켓 해석은 코드라 릴리스와 스토어 심사가 필요하다.
2. 고친 선택자와 `socketRender: 0`을 **같은 rev에** 넣는다. 선택자만 고치면 소켓 신호가 남아 있는 사용자는 DOM 채팅이 계속 버려진다.
3. 푸시 전에 치지직 페이지에서 `localStorage.setItem('tbc:socket-render', '0')` 후 새로고침해 DOM만으로 수집되는지 확인한다.
4. 푸시 후 jsDelivr에 새 rev가 닿았는지 확인한다. 이미 열린 탭은 새로고침해야 소켓이 꺼진다.
5. 소켓 코드를 고쳐 릴리스한 뒤 `socketRender`를 지우고 `socketRenderPercent`를 10부터 다시 올린다. 옛 버전은 소켓이 여전히 깨져 있으므로 새 버전이 충분히 퍼진 뒤에 올린다.

평소에 DOM 경로가 혼자 수집하는지는 ovm `live`의 "소켓 끔"(6시간, 치지직 배포 직후)이 본다([docs/monitoring.md](monitoring.md)).

선택자 교체로 안 되는 구조 변경이면 OTA로 복구할 수 없다. 긴급 릴리스뿐이다.

## 관련 파일

- `src/platform/bundled-selectors.json` — 진실 원천. 번들 + OTA fetch 대상.
- `src/platform/host-selectors.ts` — 스키마 + `getPlatformConfig` / `manifestReady` / `setManifest`.
- `src/platform/ota-fetch.ts` — jsDelivr fetch + stale 판정.
- `src/entrypoints/background.ts` — `onInstalled` / `onStartup` / SW wake 시 `fetchIfStale` 호출.
- `src/platform/host-selectors-realm.test.ts` — MAIN/ISOLATED manifest 전달 계약 회귀 테스트.
