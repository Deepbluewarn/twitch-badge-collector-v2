# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Agent skills

### Issue tracker

Issues live in the private repo `Deepbluewarn/badge-collector-notes` (`gh -R Deepbluewarn/badge-collector-notes`), not in this public repo. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout — `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## 대원칙: 전제 검사와 전환 검사

코드를 새로 쓰거나 고칠 때, 리뷰할 때마다 두 검사를 한다. 2026-12-30 방송을 옮기면 앞 방송의 채팅이 새 방송의 수집 창에 섞이던 버그에서 정했다. "지금 도착한 채팅은 지금 보는 방송의 것"이라는 전제를 아무도 확인하지 않았다.

**전제 검사.** 값이 들어오고, 판정되고, 저장되는 지점마다 그 값의 속성(채널, 작성자, 시각, 상태, 개수, 저장 결과)에 네 가지를 묻는다.

1. 어디서 온 값인가? 출처는 받는 순간 값에 적고, 뒤에서는 적힌 값을 본다(현재 주소를 다시 읽으면 옮긴 뒤의 값이 된다).
2. 기다리는 사이에 바뀔 수 있는가? `await`, 타이머, 메시지를 거친 뒤에는 다시 확인한다.
3. 모를 때는 어떻게 하는가? "없음"과 "모름"을 나누고, 모를 때의 처리를 정해 주석에 적는다. 본보기: `ChatInfo.unavailable`.
4. 실패하면 누가 아는가? 다시 시도하거나, 사용자에게 보이거나, 기록에 남긴다.

**전환 검사.** 방송 이동, 옮겼다 돌아오기, 라이브와 다시보기 사이 이동, 새로고침, 설정과 표시 방식 변경, 탭 숨김과 얼림, 확장 업데이트. 고친 기능이 영향을 받는 전환마다 채팅이 섞이지 않고, 빠지지 않고, 두 번 들어가지 않는지 본다.

답하지 못한 질문은 시험으로 재현해 확인하고, 찾은 문제는 회귀 시험으로 남긴다. 작업을 보고할 때 두 검사에서 본 것과 못 본 것을 함께 적는다.

## 문구

화면 문구, 설정 설명, 안내 글은 구어체 대신 문어체로 쓴다. "썼습니다" 대신 "사용했습니다", "끄다" 대신 "비활성화하다". "~할 수 있습니다"는 이미 문어체라 "~이 가능합니다"로 바꾸지 않는다.

## 무거운 작업의 CPU 제한

이 컴퓨터에서 사용자가 게임을 하거나 다른 일을 한다. 브라우저 시험, 전체 단위 시험, 빌드처럼 무거운 명령은 물리 코어 하나(5, 11번 스레드)에 묶어 돌리고, 브라우저는 한 번에 1개만 띄운다. 시간이 걸리므로 백그라운드로 돌린다. 여러 개를 동시에 돌리지 않는다.

```sh
systemd-run --user --scope -q -p CPUQuota=200% nice -n 19 taskset -c 5,11 <명령>
```

- 브라우저 시험은 `E2E_WORKERS=1`, 단위 시험은 `npx vitest run --maxWorkers=2`.
- 느려진 만큼 시간 초과로 실패할 수 있다. 그때는 제한 때문인지 먼저 확인하고, 통과로 적지 않는다.

## Operations

### OTA — host selector hotfix

호스트 DOM이 바뀌어 selector가 깨졌을 때 코드 재배포 없이 JSON push로 hotfix. 절차/주의사항: `docs/ota-selectors.md`.

### 감시와 현황판 (ovm)

치지직 배포 감지(1분), 선택자/소켓 카나리, 확장 실제 시험, GA 통계는 집 서버 ovm에서 돈다. 현황판 http://192.168.1.162:3400. 코드는 `ops/`(ovm이 10분마다 pull), 작업 목록, 확인법, 남은 일, 변경 이력은 `docs/monitoring.md`. ops를 고치면 그 문서의 변경 이력에 한 줄 남긴다.

### 기능 전수 시험

기능마다 실제 브라우저에서 조작하는 시험이 있다(`npm run test:e2e`). 기능을 더하거나 바꾸면 `tests/e2e/features.ts`에 한 줄 적고 시험을 쓴다. 안 쓰면 `npm test`가 실패한다. 릴리스 전에 `npm run test:e2e`와 `npm run test:e2e:live`를 돌린다. 쓰는 법: `docs/e2e.md`.

### 릴리스 전 실제 업데이트 시험

릴리스(Publish)하기 전에 **지금 스토어에 나가 있는 버전에서 새 빌드로 실제 Chrome 업데이터를 거쳐 올라가는지** 확인한다. CDP `Extensions.loadUnpacked`로 다시 불러오는 시험만으로는 안 된다 — 옛 버전이 내려가고 새 버전이 뜨는 빈틈이 너무 짧아 그 사이에 터지는 문제가 숨는다(v2.24.0에서 빈틈에 채팅이 들어오면 모아보기 창이 비던 문제를 놓쳤다).

```sh
gh release download v<스토어 버전> -p '*-chrome.zip' -D /tmp/prev   # 이전 릴리스 zip
npm run build
node scripts/real-update-test.mjs /tmp/prev/*-chrome.zip .output/chrome-mv3 --socket off
node scripts/real-update-test.mjs /tmp/prev/*-chrome.zip .output/chrome-mv3 --socket on
node scripts/real-update-test.mjs /tmp/prev/*-chrome.zip .output/chrome-mv3 --socket off --persist off
node scripts/real-update-test.mjs /tmp/prev/*-chrome.zip .output/chrome-mv3 --socket on --persist off
```

`--persist off`는 채팅 유지 저장을 끈 사용자다. 새로고침하면 전에 수집한 채팅은 사라지고 호스트가 다시 보내는 최근 채팅만 남는 게 정상이고, 업데이트와 빈틈 결과는 위와 같아야 한다. 조용한 방송이면 `--url`로 채팅이 많은 방송을 고른다.

각각 채팅이 쌓인 뒤 `http://localhost:8765/update`(실제 업데이트), 새로고침 후 `/gap`(빈틈 10초)을 불러 확인한다.
- 업데이트: 모아보기 창이 하나이고, 업데이트 전 채팅이 그대로 있고, 안내 띠가 없고, 수집이 이어진다.
- 빈틈: 끊긴 뒤 6초 동안 창의 채팅 수가 줄지 않고, 그 뒤 안내 띠가 뜬다.

결과를 사용자에게 보고한 뒤에 릴리스한다. 콘텐츠 스크립트·백그라운드를 건드리지 않은 릴리스도 한다(업데이트는 확장 전체를 갈아 끼운다).

### 치지직 카드 장식 (수집 창)

수집 창은 치지직 카드 장식을 따라 그리고, 어긋나면 ovm이 notes에 `mirror:` 이슈를 연다. 장식을 더하거나 고칠 때, 이슈를 처리할 때: `docs/chzzk-mirror.md`. 관련 시험은 푸시 때 `.githooks/pre-push`가 저절로 돌린다.

### 치지직 배지 목록

배지 선택 화면의 치지직 배지는 `data/chzzk-badges.json`을 jsDelivr로 받는다. 새 배지 추가 절차: `docs/chzzk-badges.md`.
