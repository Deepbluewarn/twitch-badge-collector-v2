# 치지직 카드 장식 따라 그리기

수집 창이 치지직 채팅 카드의 장식을 따라 그리는 구조와, 감시가 어긋남을 알렸을 때 고치는 법. 결정과 이유는 `docs/adr/0002-chzzk-mirror-host-decor.md`.

## 구조

| 파일 | 하는 일 |
|---|---|
| `src/render/chzzk-mirror.ts` | 따라 그리는 장식 목록. 장식마다 패킷 필드, 베낀 치지직 규칙, 그림, 실데이터 판정, 샘플 |
| `src/render/chzzk-mirror-host.json` | 기준: 우리가 마지막으로 맞춘 치지직 CSS 규칙 (해시를 뗀 원문) |
| `src/render/chzzk-chat-view.ts` | 패킷 필드를 뷰 모델로 (`donation.streakDays`, `cheering` 등) |
| `src/render/chzzk-render.ts` | 장식 표시를 카드 바깥 요소의 클래스로 (`tbc-chat--streak` 등). 사용자 템플릿에도 붙는다 |
| `src/render/chzzk-chat.css` | "host 카드 장식" 부분. 색은 치지직 변수, 크기와 여백은 치지직 규칙을 베낀 값 |
| `scripts/mirror-host.ts` | 지금 치지직 번들의 규칙을 기준과 비교, `--write`로 기준 갱신 |
| `tests/visual/` | 시각 회귀 시험. 샘플 전부를 두 테마로 찍어 기준 그림과 비교 |

## 장식을 더할 때

1. 치지직 번들에서 카드 컴포넌트가 읽는 필드와 CSS 규칙을 찾는다.
2. 뷰 모델(`chzzk-chat-view.ts`), 렌더러 클래스(`chzzk-render.ts`), CSS를 고친다. 색은 치지직 변수를 `var(--이름, 기본값)`으로 쓴다.
3. `template-samples.ts`에 샘플을 넣고 `chzzk-mirror.ts`에 한 줄을 넣는다.
4. `npx tsx scripts/mirror-host.ts --write`로 기준을 갱신한다.
5. `npm test`, `npm run test:visual -- --update-snapshots`. 새 기준 그림을 눈으로 확인한 뒤 같이 커밋한다.

## 알림이 오면

모두 위험 사건이고 notes 리포에 `ops-alert` 이슈로 열린다. 고친 것이 master에 들어가 ovm이 pull하면 다음 확인에서 닫힌다.

### `mirror:host-rules`: 베낀 규칙이 바뀜

이슈 본문의 `-`가 기준에 있던 규칙, `+`가 지금 치지직 규칙이다.

1. `npx tsx scripts/mirror-host.ts`로 같은 차이가 보이는지 확인한다.
2. 바뀐 값을 `chzzk-chat.css`의 해당 장식에 옮긴다. 장식과 상관없는 변화(호버 색 등)면 CSS는 그대로 둔다.
3. `npx tsx scripts/mirror-host.ts --write`로 기준을 갱신하고, 시각 회귀 시험을 돌려 같이 커밋한다.

### `mirror:gone:<이름>`: 그림, 변수, 패킷 필드가 번들에서 사라짐

- 그림: 치지직 화면에서 새 그림 주소를 찾아 `chzzk-chat.css`와 목록의 `images`를 바꾼다.
- CSS 변수: 새 이름을 찾아 바꾼다. 그 사이에는 기본값으로 그려진다.
- 패킷 필드: 소켓 카나리의 `socket-rare.json`(ovm `~/.local/state/badge-collector/canary/`)에서 그 장식(`mirror:<id>`)의 최근 모양을 보고 새 이름을 찾는다. 뷰 모델과 목록의 `fields`, `present`, `expect`를 바꾼다.

### `mirror:contract:<id>`: 실제 패킷에서 우리가 다르게 그림

이슈 제목에 이유가 있다(예: `chatBg.until을 시각으로 읽지 못함 (string "2026-...")`). 처음 보는 장식이면 추측한 형식이 틀린 것이다.

1. ovm `socket-rare.json`의 `mirror:<id>` 모양으로 실제 형식을 확인한다.
2. `chzzk-chat-view.ts`(또는 `chzzk-socket.ts`)의 읽는 법을 고치고 단위 시험에 그 모양을 넣는다.
3. 판정이 틀렸으면 `chzzk-mirror.ts`의 `expect`를 고친다.

판정은 그 장식이 실린 패킷을 다시 볼 때만 바뀐다(`socket-mirror.json`). 드문 장식은 고친 뒤에도 닫히기까지 며칠 걸릴 수 있다.

### 참고 알림: 후원 카드 갈래, 채팅 번역 키

"치지직 번들 변화"에 `+ 후원 카드 갈래: ...`나 새 `live_chatting_*` 키가 보이면 새 카드나 문구가 생긴 것이다. 수집 창에 필요한지 보고, 따라 그리기로 하면 위 "장식을 더할 때"를 따른다.
