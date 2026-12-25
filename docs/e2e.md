# 기능 전수 시험

확장의 기능을 하나씩 실제 브라우저에서 조작해 확인한다. 채팅이 수집되는지만 보지 않고 설정, 버튼, 화면을 모두 본다. 코드는 `tests/e2e/`.

## 새 기능을 더할 때

1. `tests/e2e/features.ts`의 기능 목록에 한 줄을 적는다.
   ```ts
   'jumpBottom': { name: '맨 아래로 버튼', settings: ['jumpToBottomButton'], flags: ['jumpBottom', 'jumpBottomOff'],
       toggle: { key: 'jumpToBottomButton', label: '맨 아래로 버튼 표시', def: true }, live: true },
   ```
   - `toggle`(켜고 끄기), `choice`(고르기)를 적으면 설정 화면 시험은 저절로 생긴다.
   - 방송 페이지의 화면에 기대는 기능은 `live: true`. 아니면 실제 방송에서 시험하지 않는 까닭을 글로 적는다.
2. 그 기능이 하는 일을 시험으로 쓴다. 준비, 조작, 결과 순서는 모두 같다.
   ```ts
   test('켜면 원본 채팅에 시각이 붙는다 @live', covers('chatTime'), async ({ ext, open }) => {
       await ext.set({ chatTime: 'on' });      // 설정 (ext.settings()로 설정 화면, ext.popup()으로 팝업을 연다)
       const host = await open('chzzk');       // 방송 페이지. 수집 창이 생길 때까지 기다린다
       await host.feed(4);                     // 채팅 4개. 실제 방송에서는 올라올 때까지 기다린다
       await expect(host.pane.locator('…')).toBeVisible();
   });
   ```
   - `@live`를 붙인 시험은 실제 방송에서도 돈다. 채팅 내용과 정확한 개수에 기대지 않는다. 글자를 정해야 하면 `host.say('사과')`를 쓰고 `@live`는 붙이지 않는다.
3. `npx vitest run tests/e2e`로 확인한다. 목록에 없는 설정, 설정 줄, 이용 기록 항목, 간소화 카드와 시험이 없는 기능을 알려 준다. `npm test`에 들어 있어 릴리스 작업도 막는다.

고치지 않은 결함은 `test.fail`로 남기고 까닭과 날짜를 적는다. 고치면 "실패해야 하는데 통과했다"로 알려 주므로 그때 `fail`을 뗀다.

## 도는 때

| 언제 | 어디서 | 무엇을 |
|---|---|---|
| 푸시할 때 (확장이나 시험이 바뀌었으면) | `.githooks/pre-push` | 기능 목록과 시험이 맞는지만 |
| 릴리스 전 | 손으로 `npm run test:e2e`, `npm run test:e2e:live` | 둘 다. 이 컴퓨터에서는 `CLAUDE.md`의 CPU 제한을 지킨다 |
| 치지직이 새로 배포했을 때 | ovm `deploy` 작업이 `features`를 띄움 | 실제 방송 |
| 6시간마다 | ovm `features` | 실제 방송. 하루 한 번과 커밋이 바뀐 뒤에는 가짜 페이지도 |

ovm에서 실패하면 상황실이 기능별로 알린다(`docs/monitoring.md`).

## 구조

- 확장은 스토어와 같은 production 빌드를 `.output/e2e`에 따로 만든다. `.env`를 읽지 않고, `wxt dev`의 결과물을 건드리지 않는다. 이미 있는 확장을 시험하려면 `E2E_EXT=<폴더>`.
- 시험마다 빈 프로필의 headless Chromium을 쓴다.
- 가짜 페이지(`hosts/`)는 실제 치지직, 트위치의 class와 구조를 옮긴 것이다. 실제 화면이 바뀌면 여기도 맞춘다. 선택자에 맞춰 지어내지 않는다. 고장 난 기능이 통과해 버린다.
- 브라우저의 모든 요청은 시험이 띄운 프록시(`server.ts`)를 거친다. 가짜 페이지 시험은 바깥으로 나가지 않는다. 실제 방송 시험도 우리 서버와 Jev로 가는 요청은 막는다. `isolation.spec.ts`가 확인한다.
- 실제 방송은 인기 목록 5위부터 고르고, 실패하면 다음 방송에서 한 번 더 한다. 방송을 정하려면 `E2E_LIVE_CHZZK=<주소>`, `E2E_LIVE_TWITCH=<주소>`.
- 실패한 시험의 화면은 `.output/e2e-results/`에 남는다.
