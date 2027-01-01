# 감시와 현황판 (ovm)

확장이 깨졌는지, 깨질 것 같은지, 치지직이 뭘 바꿨는지를 집 서버 ovm에서 지켜본다.

- **현황판: http://192.168.1.162:3400** (LAN 전용). 판정(정상/위험/깨짐), 치지직 배포, 카나리, 감시 작업 상태, 확장 실제 시험, 번들 변화, 배지, 스토어, GA가 한 화면에 있다.
- **알림: Discord.** 확인 작업은 보고서만 남기고, 상황실(`ops/watch/dispatch.ts`) 하나가 모아서 보낸다. 깨짐, 위험은 긴급 웹훅(없으면 community-watch 웹훅), 나머지는 community-watch 웹훅. 아래 "알림 규칙".
- **코드: 이 리포 `ops/`**. ovm은 `~/tbc` 클론을 10분마다 pull해서 돌린다. ovm에서 파일을 직접 고치지 않는다.
- 터미널에서 빠르게 숫자만 보려면 로컬 셸의 `tbc` (오늘 방문, 설치, 실시간).

## 구성

```
ovm (odroid, 192.168.1.162, ssh ovm)
├─ ~/tbc                       이 리포 클론 (master)
├─ ~/badgecollector-site       사이트 리포 클론. channels 작업이 커밋하고 푸시한다 (deploy key ~/.ssh/badgecollector-site-deploy, ~/.ssh/config의 Host github-site)
│   └─ ops/run.sh <작업>        cron 진입점. 작업을 돌리고 기록을 남긴다
├─ crontab                     ops/crontab 그대로
├─ ~/development/twitch-badge-collector-v2   원격 Claude 작업용 클론 (아래 "원격 Claude"). ~/tbc와 따로 둔다
├─ systemd --user
│   ├─ claude-remote            claude remote-control, 위 작업용 클론에서
│   ├─ badge-dashboard          ops/watch/serve.ts, :3400
│   ├─ badge-harvester          배지 수집 서버, :8787 (아래 "harvester")
│   └─ badge-mentions           방송 언급 감시 (ops/watch/mentions.ts)
├─ ~/.config/badge-collector/  비밀 값 (리포에 없음)
│   ├─ community-watch.env      DISCORD_COMMUNITY_WEBHOOK (참고 알림, 하루 리포트), DISCORD_URGENT_WEBHOOK (긴급, 선택), DISCORD_MENTION_USER_ID (깨짐 때 멘션, 선택)
│   ├─ cloudflare.env           CF_ACCOUNT_ID, CF_ANALYTICS_TOKEN (Account Analytics 읽기, 확장 익명 통계 조회)
│   └─ ops.env                  OPS_HEALTHCHECK_URL (healthchecks.io, 11-14부터), GITHUB_ISSUES_TOKEN (이슈, notes 리포 Issues 읽기와 쓰기), GITHUB_ACTIONS_TOKEN (`publish`, 이 리포 Actions 읽기와 쓰기)
├─ ~/.config/analytics-mcp/adc.json   GA 인증 (사용자 refresh token)
└─ ~/.local/state/badge-collector/    결과
    ├─ ops.log                  실행마다 한 줄
    ├─ logs/<작업>.log           그 작업의 마지막 실행 출력
    ├─ runs/<작업>.json          마지막 성공 시각 (heartbeat가 본다). 상황실은 runs/dispatch.json
    ├─ alerts.jsonl             보낸 알림 (한 줄에 하나, 추가만)
    ├─ watch/checks/*.json      확인 작업의 보고서 (상황실이 읽는다)
    ├─ watch/incidents.json     상황실 장부 (지금 열린 사건, 확인 못 함 횟수)
    ├─ watch/*.json             현황판 데이터 (deploy, canary-selector, canary-socket, heartbeat, new-badges, live, main, bundle, info, ota)
    ├─ mention-clips/           언급 앞뒤 채팅 (7일)
    ├─ screens/                 방송 화면 그림, frames.json(목록), labels.json(표시한 답)
    └─ canary/                  카나리 스크립트의 스냅샷과 알림 파일
```

## 작업

| 작업 | 주기 | 하는 일 | 보고서 (사건 key) |
|---|---|---|---|
| `deploy` | 1분 | 치지직 첫 페이지 HTML이 불러오는 JS, CSS 파일 목록(해시 포함)을 본다. 처음 보는 목록이면 배포로 보고 `canary`, `socket`, `live`, `main`, `vod`, `features`, `store-features`, `look`을 바로 띄운다 | `deploy`: 가장 최근 배포 (참고, `deploy:<시각>`) |
| `ota` | 10분 (1분부터, `pull` 1분 뒤) | 리포의 선택자 파일 두 개(`bundled-selectors.prod.json` rev, 옛 빌드용 `bundled-selectors.json` rev)와 배지 목록(`data/chzzk-badges.json` 내용)을 jsDelivr가 사용자에게 주는 같은 주소와 비교한다 (`ops/watch/ota.ts`, 판정 `ota-reach.ts`). 다르면 purge하고 30초 뒤 다시 본다(같은 리포 버전에 한 번만). 새 빌드용 선택자가 새 rev로 닿으면 `canary`, `main`, `vod`를 바로 띄운다 | `ota`: 처음 다르다고 본 뒤 30분 지나도 안 닿음 (새 빌드용 선택자는 위험, 나머지는 참고, `ota:stale:<파일>`). jsDelivr를 못 읽으면 그 파일은 확인 못 함 |
| `badges` | 10분 (5분부터) | harvester 데이터와 업적 배지 API를 `data/chzzk-badges.json`과 비교해 목록에 없는 배지를 찾는다. 배지를 단 사람의 프로필 카드에서 공식 이름을 찾아(`ops/watch/badge-name.ts`, `watch/badge-names.json`) 넣을 그룹과 JSON 한 줄을 같이 남긴다. harvester의 마지막 채팅이 한 시간 넘게 지났으면 정상이 아니라 실패로 끝난다. 흐름은 `docs/chzzk-badges.md` | `badges`: 배지마다 (참고, `badge:<이미지>`) |
| `socket` | 매시 30분 | 인기 라이브 8개 채팅 소켓에 2분 붙어 패킷이 `src/platform/chzzk-socket.ts`의 가정과 맞는지 본다 (`scripts/canary/socket.ts`). 템플릿이 없거나 실제로 본 적 없는 메시지(상점 구매, 파티, 미션 참여와 영상 후원, 보낸 사람이 실린 선물 알림)는 값 없이 모양만 `canary/socket-rare.json`에 모은다. 그 가운데 렌더러가 모르는 종류는 사람을 가리키는 값을 지운 데이터를 `canary/rare-packets.json`에 하나 남기고 `card`를 띄운다. 수집 창 장식이 실린 패킷은 우리가 치지직과 같게 그리는지 판정한다(`docs/chzzk-mirror.md`). 배지 출처 네 곳(`profile.badge`, 후원 순위, 구독, 시청자 배지)이 실린 횟수를 센다 | `socket`: 장식 어긋남 (위험, `mirror:contract:<id>`). 오류마다 (깨짐, `socket:<문구>`. 채팅 200건 이상에서 구독이나 시청자 배지 출처가 한 번도 안 나오면 오류), 처음 보는 값 (참고), 드문 메시지 종류마다 (참고, `socket-rare:<종류>`) |
| `canary` | 6시간 (0, 6, 12, 18시) | 라이브 채널 여러 개를 Playwright로 열어 선택자 매칭을 확인한다 (`scripts/canary/chzzk.ts`). 깨지면 자동 수정 후보를 현황판에 띄운다 | `selector`: 방문한 방송 전체로 판정한다 (`scripts/canary/judge.ts`). 모든 방송에서 0개 (`selector:<이름>`. 채팅 컨테이너는 깨짐, 내용 선택자는 OTA로 소켓 경로가 100% 켜져 있는 동안 위험. 페이지는 열리는데 컨테이너가 어디에도 없으면 확인 못 함이 아니라 깨짐), 맞은 방송 70% 미만 (위험, `selector:<이름>:channels`), 갈래가 모든 방송에서 0개 (위험, `selector:<이름>:branch:<갈래>`), 닉네임 옆 배지 그림을 배지 선택자가 못 잡음 (위험, `selector:badge:missed`), anchor 하락 같은 스냅샷 변화 (참고). 채팅이 뜬 방송이 3곳 미만이면 확인 못 함 |
| `vod` | 6시간 (1, 7, 13, 19시 40분) | 다시보기 선택자 카나리. 인기 라이브 채널마다 가장 최근 다시보기(30분 이상)를 12개 열어 영상이 재생되고 채팅이 뜰 때까지(최대 60초) 기다린 뒤 `canary`와 같은 판정을 한다 (`CANARY_MODE=vod`, 결과 `canary/canary-alert-vod.json`) | `vod`: `canary`와 같고 key만 `vod:<이름>` (다시보기 채팅 컨테이너 `chatRoomVod`는 깨짐). 2번 연달아 확인 못 하면 위험 |
| `main` | 1시간 (매시 50분) | 주 경로 시험. 최신 릴리스 zip을 Chromium에 올려 치지직 인기 라이브 하나를 소켓 모드로 90초 본다. 방송 채팅이 10줄 미만이면 인기 목록 5위, 6위, 7위 순으로 다음 방송. Chrome 웹 스토어 버전(`watch/info.json`)이 최신 릴리스와 다르면 같은 방송에서 스토어 버전도 본다(`ops/watch/live-check.ts --main`, 판정 `main-path.ts`). 방송 채팅은 페이지 웹소켓 메시지를 확장 파서로 읽어 센다(화면 구조에 기대지 않는다). 확장의 소켓 탭이 확장에 채팅을 넘겼는지는 window 메시지로 센다. 창이 차 있으면 내용도 본다: 확장의 비교 도구(`socket-shadow.ts`)를 켜서 소켓 데이터와 원래 채팅 화면을 비교하고, 수집 창 채팅을 소켓 채팅과 키로 짝지어 닉네임, 본문, 배지 그림을 본다. 비교 재료는 `watch/main-content.json`, 스토어 버전은 `main-content-store.json`(덮어쓴다) | `main`: 스토어 버전 쪽 사건은 `main:store:*`로 따로. 수집 창이 안 생김 (깨짐, `main:no-pane`, 채팅 컨테이너 선택자가 맞는지 같이), 창이 비었음 (깨짐, `main:empty-pane`), 탭이 채팅을 하나도 안 넘김 (위험, `main:socket-path`, HTML 대체로 동작 중). 소켓이 배지를 빠뜨림 (위험, `main:compare:missing:<묶음>`), 대체 경로가 배지를 못 읽음 (참고, `main:compare:extra:<묶음>`), 닉네임, 본문, 필터 판정이 다름 (위험, `main:compare:<항목>`), 소켓이 놓친 채팅 (위험, `main:compare:html-only`), 수집 창 렌더 (위험, `main:render:<항목>`), 확장이 jsDelivr의 선택자 rev를 적용하지 않음 (위험, `main:ota-rev`. 확장 저장소의 적용 rev, 릴리스 태그의 내장 rev, jsDelivr rev를 비교. 형식 번호가 안 맞아 버려지는 경우). 내용은 비교한 채팅의 10% 이상이고 3건 이상일 때만. 2번 연달아 확인 못 하면 위험 |
| `live` | 6시간 (3, 9, 15, 21시 15분) | 최신 릴리스 zip을 Chromium에 올려 치지직(소켓 끔), 트위치, 치지직 다시보기(소켓 켬, 90초)에서 수집 창에 채팅이 들어오는지 본다(라이브 소켓 켬은 `main`이 본다). "소켓 끔"은 페이지 스위치(`tbc:socket-render`)로 끄고, 수집 창 채팅의 키로 정말 DOM 경로였는지 확인한다(판정 `live-path.ts`). 소켓이 안 꺼졌으면 확인 못 함이다. 채팅이 적으면 다음 방송으로 가는 규칙은 `main`과 같다. 확장 zip은 `~/.cache/badge-collector/ext/<버전>`에 최근 5개를 두고, 받기는 두 번 더 해 본다. 릴리스 정보를 못 받으면 캐시의 가장 높은 버전. 치지직 번들을 받아 확장이 기대는 이름이 사라졌는지, 새 신호(메시지 타입, 소켓 cmd, API 경로, CSS 이름, 후원 카드 갈래, 채팅 번역 키)가 생겼는지 비교한다. 수집 창 장식이 기대는 것도 본다(`docs/chzzk-mirror.md`) | `live`: 경로마다 수집 창이 안 생김, 비었음 (깨짐, `live:<경로>:no-pane`, `live:<경로>:empty-pane`), 소켓 끔에서 화면 채팅의 절반도 수집 못 함 (위험, `live:<경로>:low`). `bundle`: 사라진 이름마다 (위험), 장식 어긋남 (위험, `mirror:gone:<이름>`, `mirror:host-rules`), 가장 최근 변화 (참고) |
| `features` | 6시간 (4, 10, 16, 22시 10분), 치지직 배포 직후 | 기능 전수 시험(`docs/e2e.md`). master를 빌드해 기능 목록(`tests/e2e/features.ts`)의 `live: true`인 기능을 실제 치지직, 트위치 방송에서 하나씩 조작한다. 하루 한 번, 또는 커밋이 바뀐 뒤에는 가짜 페이지에서 모든 기능도 본다(`ops/watch/features.ts`, 판정 `features-judge.ts`) | `features`: 두 번 다 실패한 기능마다 위험(`features:live:<기능>`, `features:full:<기능>`). 방송을 못 찾은 기능은 확인 못 함 |
| `store-features` | 6시간 (5, 11, 17, 23시 10분), 치지직 배포 직후 | 스토어에 나가 있는 버전의 기능 시험. 그 버전의 릴리스 zip을 그 버전의 시험 코드(태그에서 꺼냄, `~/.cache/badge-collector/src/<버전>`)로 실제 방송에서 조작한다(`ops/watch/store-features.ts`). 확장 코드가 master와 같으면 `features`가 본 것이라 건너뛴다. 스토어 버전은 `info`가 모은 Chrome 값 | `store-features`: 실패한 기능마다 (위험, `features:store:<기능>`) |
| `update` | 매일 2시 10분 | 스토어 버전에서 지금 master로 실제 Chrome 업데이터를 거쳐 올라가는지 본다(`ops/watch/update-check.ts`, 시험은 `scripts/real-update-test.mjs`, 판정 `update-judge.ts`). 소켓 켬과 끔, 채팅 유지 켬과 끔 네 가지. 채팅이 남는지, 창이 하나인지, 수집이 이어지는지, 확장이 멈춘 동안 채팅이 남고 안내가 뜨는지. 이상하면 다른 방송에서 한 번 더 | `update`: 문제와 조건마다 (위험, `update:<문제>:<조건>`) |
| `background` | 하루 세 번 (8, 14, 20시 10분) | 방송 탭 둘(소켓 경로, 화면 경로)을 뒤로 숨겨 30분 두고, 10분, 20분, 30분째에 치지직 소켓이 보낸 채팅이 수집 창과 보관함에 모두 있는지 센다. 보관함에 없는 채팅은 5분까지 더 기다려, 늦게 저장된 것과 사라진 것을 가른다. 확장이 일부러 빼는 운영 알림(종류 30)은 세지 않는다. 지금 master로 본다(`ops/watch/background-check.ts`, 시험은 `scripts/background-collect-test.mjs`, 판정 `background-judge.ts`). 35분쯤 걸리고 그동안 다른 브라우저 작업은 기다린다. 최근 90번의 결과는 `watch/background.json`. 메모리 절약으로 탭이 내려가는 경우, 절전, 트위치는 보지 못한다 | `background`: 0.1% 넘게 빠지거나 돌아온 뒤 수집이 멈춤 (소켓 경로는 위험, 화면 경로는 참고로 현황판에만, `background:<문제>:<경로>`) |
| `look` | 매일 21시 20분, 치지직 배포 직후 | 같은 채팅을 치지직이 그린 것과 우리가 소켓 데이터로 그린 것을 나란히 견준다(`docs/chzzk-mirror.md`의 "원본과 나란히 비교"). `ops/watch/look-check.ts`, 판정 `look-judge.ts`. 종류마다 마지막 결과와 그림은 현황판 `/looks` | `look`: 모양이 다른 종류마다 (위험, `look:<종류>`), 치지직이 그리지 않은 예시 (위험, `look:missing`). 2027-01-04 전에는 참고라 현황판에만 |
| `card` | `socket`이 렌더러가 모르는 채팅을 찾았을 때 | 그 데이터를 시험 브라우저의 치지직 화면에 넣어, 치지직이 그린 카드의 그림(`looks/card-*.png`), HTML, CSS를 `watch/cards.json`에 남긴다. `ops/watch/card-check.ts`, 값 지우기 `scripts/canary/rare.ts`. 처리: `docs/chzzk-mirror.md`의 "새 채팅 카드" | `card`: 그리는 종류마다 (참고, `card:<종류>`, notes 이슈로 열림), 채팅 목록에 그리지 않는 종류 (참고, `card-hidden:<종류>`, 일주일마다 다시 확인) |
| `info` | 3시간 | 스토어(크롬 공개 페이지, AMO), GitHub 이슈, 배지 목록 비교, GA 14일 | `info`: 읽지 못한 부분이 두 번 연달아면 위험 (`blind:info:<부분>`) |
| `usage` | 5분 | 확장 익명 사용 통계(Analytics Engine `tbc_usage`): 28일 사용자, 기능별 비율, 지난주 설정과 언어. 4주 평균 5% 미만은 램프 (`ops/usage-report.ts`). 같이 실제 사용자 수집 비율을 판정한다(`ops/watch/collect.ts`): 치지직만 쓴 사용자 중 수집된 비율을 브라우저마다 지난 7일 중앙값과 견준다. 한국 시각 정오부터 어제, 그 전엔 그저께를 본다(기록이 늦게 온다). 사용자 500명 이상인 칸만, 지난 기록이 5일 이상일 때만. AI로 만들기 중계(`tbc_filter_jev`)의 최근 1시간 Jev 실패와 오늘(UTC) 한도 거절도 본다(`ops/watch/jev.ts`). AI로 만들기 이용 분석(결과, 결정, 하루 사용량 분포, 8일치)을 현황판 확장 사용 탭에 넘긴다(`ops/jev-usage.ts`, ADR 0003) | `collect`: 중앙값보다 8%p 이상 낮음 (위험), 20%p 이상 (깨짐), `collect:<브라우저>`. 그날 주로 쓰인 버전을 같이 적는다. 6번 연달아 확인 못 하면 위험. `jev`: 실패 3건 이상이고 30% 이상 (위험, 성공 없으면 깨짐, `jev:error`), 전체 한도 거절 (위험, `jev:global`), IP 한도 거절 (참고, `jev:ip`) |
| `channels` | 매일 5시 20분 | harvester 데이터로 사이트의 스트리머별 구독 배지 페이지 데이터(`badgecollector-site`의 `src/data/channels.json`)를 다시 만들고, 바뀐 채널이 있으면 사이트 리포에 푸시한다(`ops/watch/site-channels.sh`). 2분쯤 | 없음 (heartbeat가 멈춤을 잡는다) |
| `publish` | 매일 4시 | GitHub의 배포 작업(`scheduled-publish.yml`)을 실행한다(`ops/watch/publish.ts`). 승인된 Chrome 버전 게시(바로 전체 사용자), Firefox 제출은 배포 작업이 한다. GitHub 예약은 몇 시간씩 늦어 예비로만 두고, ovm이 실행한 날에는 Chrome을 건드리지 않는다 | `publish`(결과는 `heartbeat`가 본다): 실행하지 못함 (위험, `publish:dispatch`), 토큰 만료 7일 전 (위험, `publish:token-expiring`) |
| `heartbeat` | 10분 | `runs/*.json`을 보고 정해진 시간보다 오래 성공 못 한 작업, 멈췄거나 등록이 지워진 서비스를 찾는다. GitHub 배포 작업(`scheduled-publish.yml`, `publish.yml`)이 끝까지 성공했는지도 본다(`publish-result.ts`, 판정 `health-judge.ts`). healthchecks.io에 신호(문제가 있으면 /fail) | `heartbeat`: 작업, 서비스마다 (위험). `publish-result`: 실패한 배포 작업 (위험) |
| `pull` | 10분 | `git pull --ff-only`, `package-lock.json`이 바뀌었으면 `npm ci` | 없음 (heartbeat) |
| `traffic` | 30분 (7분, 37분) | 스토어 GA 지난 9일을 한국 시각 시간 칸으로 묶어 오늘, 어제 같은 시각, 지난 7일 평균을 견주고 경로별로 나눈다. 최근 48시간에서 몰린 시간(6세션 이상이고 같은 시각 7일 평균과 시간 평균 중 큰 값의 3배 이상)을 고르고, 그 앞 1시간 방송 언급, 그 시각 치지직 인기 라이브를 원인 후보로 붙인다. 사이트는 경로, 페이지, 검색어, 나가는 링크. 현황판 "스토어와 유입", "badgecollector.dev" 탭 (`ops/watch/traffic.ts`, 판정 `traffic-judge.ts`). 인기 라이브는 72시간 `traffic-history.json`에 쌓는다 | `traffic`: 12시간 안의 몰림 (참고, `traffic:surge:<시각>`) |
| `spike` | 30분 | GA 실시간 30분 방문 20명 이상 (6시간 동안 같은 사건) | `spike` (참고) |
| `mentions` (상주 서비스) | 20분마다 방송 다시 고름 | 시청자 100명 이상 치지직 라이브 전부(많아야 500개, 채팅 채널 있는 것만) 채팅을 계속 듣는다. 확장 이름(뱃지 콜렉터, badgecollector, 스토어 ID)이 나오면 강한 언급, 배지와 확장, 모아보기가 같이 나오면 약한 언급으로 `mentions.jsonl`에 남긴다. 약한 언급은 1분 기다렸다가 앞 2분, 뒤 1분 채팅(역할과 본문만)을 Jev에 넣어 채팅 수집 확장 얘기일 확률(`jev`)을 같이 남긴다(`mention-context.ts`, 기준 0.7). 관련 있는 언급(강한 언급, `jev` 0.7 이상, 판정 못 한 것)은 앞뒤 5분 채팅도 `mention-clips/`에 7일 동안 남기고 현황판 `/mentions`에서 본다(`mention-clips.ts`). 닉네임, 사용자 ID는 남기지 않는다 (`ops/watch/mentions.ts`, 판정 `mention-match.ts`). 새벽 스토어 방문 몰림이 어느 방송 소개인지 그 시각에 잡으려고 둔다. 코드가 바뀌면 `pull`이 서비스를 다시 띄운다 | `mention`: 방송, 한국 시각 한 시간마다 (참고, `mention:<채널>:<YYYYMMDDHH>`). 강한 언급 1건 이상이거나 약한 언급 3건 이상(Jev가 0.7 미만으로 본 약한 언급은 세지 않는다). 6시간 지나면 보고서에서 빠진다 |
| `stats` | 매일 10시 | 어제 스토어 페이지 방문, 유입 경로, 사이트 방문, 확장 사용자 수 한 줄 | 보고서 없이 Discord로 바로 (보고) |
| `screens` | 1시간 (매시 20분) | 스트리머가 확장을 쓰는지 보려고 치지직 인기 라이브의 화면을 받는다. 시청자 많은 순으로 14개씩, 채널마다 하루 한 장(`ops/watch/screens.ts`, 규칙 `screens-judge.ts`). 사람이 현황판 [/screens](http://192.168.1.162:3400/screens)에서 보고 표시한다(`screens-page.ts`). 치지직이나 트위치의 채팅창이 있는지 Jev에 물어(`screens-jev.ts`, 기준 0.2) 확률이 높은 화면부터 보여 주고, 나머지는 따로 둔다. 못 물은 화면은 배경색 규칙을 따르고 다음 시각에 다시 묻는다. 쓰는 것으로 표시한 채널은 다시 찍지 않고, 채팅창이 보였는데 쓰지 않던 채널은 7일 뒤에 찍는다. 1600px WebP(장당 90KB쯤, 한 달 1GB 안쪽)로 30일 두고, 확장을 쓰는 화면은 지우지 않는다. 공개 방송 화면 그림만 TypeSafe(Jev)로 보내고 채널 이름과 제목은 보내지 않는다 | 없음 (heartbeat가 멈춤을 잡는다) |
| `contact` | 매주 월요일 10시 5분 | badgecollector.dev/contact/ 익명 문의(Analytics Engine `tbc_contact`) 지난 7일치. Jev로 욕설, 스팸을 빼고 건수만 적는다 (`ops/contact-digest.ts`) | 보고서 없이 Discord로 바로 (보고). 문의가 없으면 보내지 않음 |

같은 작업은 겹쳐 돌지 않는다. 브라우저를 쓰는 `canary`, `vod`, `live`, `main`, `features`, `store-features`, `update`, `background`, `look`, `card`는 서로 끝나기를 기다린다(메모리 7GB).

### 알림 규칙 (상황실)

`run.sh`가 작업을 마치면(pull, channels, stats, info, usage, screens 빼고. deploy는 배포를 감지했을 때만) 상황실을 부른다. 상황실은 `watch/checks/`의 보고서를 전부 읽어 장부(`watch/incidents.json`)와 맞춘다. 규칙과 시험은 `ops/watch/incidents.ts`, `incidents.test.ts`.

- 사건은 key 하나다. key는 "어느 확인이, 무엇에서, 어떤 문제"이고 바뀌는 숫자는 넣지 않는다. 같은 key가 다시 오면 장부만 고친다.
- 문구: 모두 `ops/watch/notice.ts`에 있다. 색(🔴 지금 고쳐야 함, 🟡 지켜볼 문제, 🟢 해결, 🔵 소식)과 "어디: 무슨 일", 숫자 한 줄, `→` 할 일이나 링크 한 줄. 없는 줄은 뺀다. 사건의 `title`, `lines`는 현황판과 이슈용 기술 설명이다.
- 알리는 때: 새 사건, 등급이 오르거나 내려감, 사라짐(회복, 참고는 조용히), 안 고친 채 이어짐(깨짐 6시간마다, 위험 24시간마다).
- 확인을 못 한 보고(방송에 채팅 없음, 채널 못 찾음, zip 못 받음 등)는 사건을 닫지 않는다. 같은 확인이 연달아 못 하면(선택자 2번, 그 밖 3번) 위험 사건 `blind:<확인>`을 연다.
- 깜빡이는 참고(드문 메시지, 처음 보는 값)는 닫힌 뒤 7일 안에 다시 보여도 알리지 않는다.
- 장부가 없을 때(처음 켤 때, 지웠을 때)는 지금 보이는 것을 알리지 않고 장부에만 적는다.
- 상황실이 실패하면 `run.sh`가 웹훅으로 "상황실 실패" 한 줄을 보낸다(1시간에 한 번까지).
- 고칠 사건(깨짐 전부, 선택자 카나리의 위험)은 비공개 notes 리포(`Deepbluewarn/badge-collector-notes`)에 GitHub 이슈로도 연다(`ops/watch/issues.ts`, 라벨 `ops-alert`, `ops:<확인>`). 사건이 장부에서 사라지면 댓글을 달고 닫는다. 본문 끝 `<!-- ops-alert key: ... -->`로 이슈를 찾으므로 `watch/issues.json`이 사라져도 다시 잇는다. 선택자 사건에 검증된 후보가 있으면 바꿀 JSON 줄(rev+1)을 본문에 넣는다. Discord 알림에는 이슈 링크가 붙는다. 토큰이 없으면 이 단계만 건너뛴다. 토큰 상태는 보고서 `issues`로 남겨 다음 실행이 알린다: 만료 7일 전(`issues:token-expiring`), 거절 401(`issues:token`), 권한 모자람(`issues:permission`)은 위험. 처리는 로컬 스킬 `.claude/skills/ops-alert`.

손으로 볼 때: `npx tsx ops/watch/dispatch.ts --dry-run` (보낼 알림만 출력, 장부와 기록은 그대로).

### 판정 (현황판 맨 위)

장부의 열린 사건으로 정한다. 깨짐 사건이 있으면 **깨짐**, 위험 사건이 있으면 **위험**, 아니면 정상.

- **깨짐**: 확장 실제 시험에서 방송엔 채팅이 있는데 수집 창이 비었다, 카나리가 필수 선택자 깨짐이나 소켓 형식 변화를 찾았다
- **위험**: 번들에서 확장이 기대던 이름이 사라졌다, 감시 작업이 멈췄다, 확인을 연달아 못 했다

## 확인하는 법

```sh
ssh ovm
tail -30 ~/.local/state/badge-collector/ops.log          # 최근 실행
cat ~/.local/state/badge-collector/logs/canary.log        # 작업 하나의 마지막 출력
cd ~/tbc && sh ops/run.sh socket                         # 작업 하나를 손으로
systemctl --user status badge-dashboard
crontab -l
```

치지직이 배포했는데 뭐가 바뀌었는지 보고 싶으면 현황판 "번들 변화" 칸의 "프롬프트 복사"를 눌러 Claude에 붙여 넣는다.

## 고치는 법

1. 이 리포 `ops/`를 고쳐 master에 푸시한다. ovm은 10분 안에 pull한다.
2. `ops/crontab`이나 `ops/systemd/`를 고쳤으면 ovm에서 직접 설치한다 (pull만으로는 안 바뀐다).
   ```sh
   crontab ~/tbc/ops/crontab
   cp ~/tbc/ops/systemd/badge-dashboard.service ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user restart badge-dashboard
   ```
3. 타입 검사: `npx tsc -p ops` (루트 `npm run compile`은 `ops/`를 뺀다).
4. 작업을 더하면 `ops/run.sh`의 case, `ops/crontab`, `ops/watch/heartbeat.ts`의 `JOBS`, 이 문서의 표를 같이 고친다. 알릴 것이 있는 작업은 Discord로 보내지 말고 `writeCheck`로 보고서를 남긴다(`ops/watch/state.ts`).

## 처음부터 설치

```sh
git clone https://github.com/Deepbluewarn/twitch-badge-collector-v2.git ~/tbc
cd ~/tbc && npm ci
npx playwright install chromium
sudo apt install ffmpeg               # screens 작업
crontab ~/tbc/ops/crontab
cp ~/tbc/ops/systemd/badge-dashboard.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now badge-dashboard
loginctl enable-linger $USER          # 로그아웃해도 사용자 서비스가 돈다
```

비밀 값(`~/.config/badge-collector/*.env`, `~/.config/analytics-mcp/adc.json`)은 따로 옮긴다. node는 nvm `v24.22.0` 경로를 `run.sh`가 직접 쓴다.

## 남은 일

- [ ] 개선 계획(`docs/reports/2026-11-13-ops-alert-plan.html`)의 2단계 이후: 실제 시험 비교 판정, OTA 반영 확인, 사용자 수집 비율 판정.

## 원격 Claude

밖에서 폰(Claude 앱 Code 탭)이나 claude.ai/code로 ovm의 Claude Code 세션을 열어 이 리포를 바로 고친다. 감시 알림을 받고 집 PC 없이 대응하려고 둔다.

- 서비스 `claude-remote`가 `~/development/twitch-badge-collector-v2`에서 `claude remote-control --name ovm --permission-mode auto --spawn same-dir`를 띄워 둔다. 앱의 환경 목록에 "ovm"으로 보인다. 세션은 같은 폴더를 함께 쓰므로 스테이징은 파일을 지정해서 한다.
- 작업용 클론은 로컬과 같은 경로다. `~/tbc`는 ops가 `pull --ff-only`하는 클론이라 거기서 작업하면 pull이 깨진다.
- GitHub은 `gh auth login`(Deepbluewarn, https, workflow 범위 포함)과 `gh auth setup-git`. 푸시, notes 이슈가 로컬과 같이 된다.
- Claude 메모리는 비공개 리포 `Deepbluewarn/tbc-claude-memory`로 로컬과 맞춘다. 두 기기의 `~/.claude/settings.json` hook이 `~/.claude/memory-sync.sh`를 부른다(세션 시작에 pull, 응답 끝에 커밋과 push). `MEMORY.md`는 union 병합이다. 동기화 기록은 메모리 폴더의 `.git/sync.log`.
- 사용자 스킬 plain-writing은 `~/development/claude-skills` 클론의 링크다.

```sh
systemctl --user status claude-remote
journalctl --user -u claude-remote -f       # 연결, 세션 생성
```

처음 설치: claude(`curl -fsSL https://claude.ai/install.sh | bash`, `~/.local/bin`)와 gh 바이너리를 `~/.local/bin`에 두고, 작업용 클론에서 `claude`를 한 번 띄워 폴더 신뢰와 `/login`을 한다. `claude remote-control`도 터미널에서 한 번 띄워 켜기 질문에 y로 답해야 서비스가 뜬다. 서비스 파일은 `~/.config/systemd/user/claude-remote.service`(리포 밖), node는 nvm `v24.22.0` 경로를 직접 쓴다.

## harvester

치지직 채팅 소켓에 상시 붙어 배지를 모으는 Rust 서버(`~/development/chzzk-badge-harvester`, ovm `~/harvester`). 2026-10-25 00:57에 정상 종료되고 서비스 등록이 지워진 채로 8일 동안 아무도 몰랐다(이유 기록 없음). 2026-11-02에 다시 켰다. 이제 heartbeat가 서비스 상태를 보고 멈추면 알린다. 서비스 파일 원본은 `ops/systemd/badge-harvester.service`, 설정은 ovm `~/harvester/harvester.env`(토큰이 있어 권한 600), 데이터는 `~/harvester/data/badges.json`. 마지막 기록이 메모리 432MB, 스왑 246MB라 ovm 메모리를 가끔 본다.

```sh
systemctl --user status badge-harvester
journalctl --user -u badge-harvester -f     # 연결 수, 분당 채팅, 배지 종류 수
```

배지 목록 API는 업적 배지(`/service/v1/badges/assets?badgeType=CHANNEL_ACHIEVEMENT`)와 채널별 구독 배지뿐이다. 후원, 구독 선물, 치트키, 팝업스토어 같은 배지는 그 배지를 단 사람이 채팅해야 보이므로 새 배지를 자동으로 찾으려면 harvester가 필요하다. 치지직 JS 번들에는 배지 목록이 없다(인증 마크 3개뿐, 2026-11-02 확인).

## 왜 GitHub Actions가 아니라 ovm인가

- GitHub 예약 실행은 붐비면 늦거나 건너뛴다. 6시간 설정이 실제로는 4~9시간 간격, 저녁 6번 설정이 하루 1번이었다.
- ovm은 한국 가정집 IP라 사용자와 같은 조건으로 치지직을 본다. GitHub 러너는 미국 데이터센터다.
- 카나리 스냅샷을 master에 커밋하지 않아도 된다(전엔 하루 몇 번 봇 커밋이 생겼다).
- 대신 ovm이 멈추면 조용해진다. 그래서 heartbeat와 외부 신호(healthchecks.io)를 둔다.

## 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-10-25 | ovm `~/badge-collector-stats`에 일일 통계, 급증 알림 (리포 밖) |
| 2026-11-01 | 현황판(:3400), 확장 실제 시험, 번들 의존과 신호 비교 (리포 밖) |
| 2026-11-02 | 현황판 다시 디자인 (unslop 스킬로 점검). 판정 띠, 핵심 숫자 4개, 설치 차트 하나를 크게, 상태는 탈리 램프(정상은 꺼진 불)로 통일, 시각은 MM-DD HH:mm 하나로 |
| 2026-11-02 | 새 배지 알림(`badges`, 10분). 배지 목록 커밋 시 jsDelivr purge(`site-rebuild.yml`), 확장의 치지직 배지 캐시 7일에서 1시간으로 |
| 2026-11-02 | harvester 다시 켬 (10-25부터 꺼져 있었음) |
| 2026-11-02 | 코드를 리포 `ops/`로 옮김(커밋 fdcff86). 배포 감지(1분), ovm 카나리(선택자 6시간, 소켓 1시간), heartbeat 추가. 옛 폴더는 ovm `~/badge-collector-stats.old-2026-11-02`, 옛 crontab과 서비스 파일은 `~/.local/state/badge-collector/backup/` |
| 2026-11-04 | `channels` 작업(매일 5시 20분): 사이트 스트리머별 구독 배지 페이지 데이터 갱신, 사이트 리포 deploy key로 푸시. GitHub가 잠깐 거부할 때를 대비해 pull, push는 1분 간격 5번까지 |
| 2026-11-05 | `stats`에 확장 익명 사용 통계(`ops/usage-report.ts`). Cloudflare Analytics Engine `tbc_usage`를 SQL API로 읽고 GitHub 릴리스 버전 기록만 센다. 4주 평균 5% 미만 기능, 설정을 따로 적는다 (ADR 0001) |
| 2026-11-05 | 확장 사용 통계를 현황판으로(`usage` 작업, 3시간). Discord 하루 리포트엔 사용자 수 한 줄만 남김. 사용자가 Discord에서 이력 보기가 불편하다고 함 |
| 2026-11-06 | 현황판을 탭으로 다시 짬: 위 고정 띠(판정, Chrome 스토어 사용자, 오늘, 어제, 7일 평균 설치), 탭 확장 상태 / 확장 사용 / 스토어와 유입 / badgecollector.dev / 운영. 칸마다 무엇을 보는지 한 줄, 익명 통계 기능과 설정은 줄마다 설명. 이번 주, 이번 달 사용자는 바로 오는 주간 기록으로도 센다 |
| 2026-11-06 | `usage` 작업 3시간에서 5분으로(배포 직후 퍼지는 걸 보려고). Cloudflare 조회 하루 약 600번(한도 1만), 사이트 API 한도와는 무관. GitHub 릴리스 목록은 1시간 캐시 |
| 2026-11-07 | 소켓 카나리가 드문 메시지 모양을 `canary/socket-rare.json`에 모음(종류마다 건수, 모양 10개까지, 글자 값은 길이만). 처음 잡힌 종류는 Discord로 |
| 2026-11-08 | 익명 통계 하루 항목에 `guideOpen`(기능 안내 링크) 추가. 20칸을 넘어 `day2` 행에 들어가므로 `usage` 집계가 `day2` 행도 읽고, 이 항목의 비율은 `day2` 행 수로 나눈다 |
| 2026-11-09 | `usage` 집계의 `guideOpen` 비율에서 v2.28.0보다 옛 버전 기록을 뺌. 그 버전에서 만든 하루 기록은 링크를 누른 사람만 `day2` 행이 생겨 비율이 부풀었다 |
| 2026-11-12 | 익명 통계 주간 항목에 `copyIdOff`(치지직 ID 복사 버튼 끔) 추가. 나중에 덧붙인 주간 항목은 `SETTING_SINCE`에 적은 버전 이후 기록만 분모로 센다(옛 기록은 그 칸이 0으로 읽혀 비율이 눌린다) |
| 2026-11-13 | GitHub 카나리 정리. `canary.yml`, `canary-socket.yml`, `canary-badges.yml`, `build.yml`과 `snapshots/`, `scripts/canary/open-*.mjs`, `badges.ts`(배지 인벤토리, ovm `badges` 작업이 대신함)를 지움. 현황판 GitHub 칸은 열린 이슈만 |
| 2026-11-14 | 상황실(`ops/watch/dispatch.ts`, `incidents.ts`). 확인 작업은 `watch/checks/`에 보고서만 남기고 Discord는 상황실만 보낸다. 사건 key 단위 장부(`watch/incidents.json`), 보낸 알림 기록(`alerts.jsonl`), 긴급 웹훅과 깨짐 멘션, 위험 24시간 재알림, 확인 못 함은 연달아 못 할 때만 위험. 현황판 판정도 장부로. 카나리 스크립트의 직접 알림 끔. healthchecks.io 연결 |
| 2026-11-14 | 선택자 카나리 판정을 방송 전체로(`scripts/canary/judge.ts`). 지난 스냅샷과의 비교 대신 지금 상태를 매번 보고한다. 죽은 갈래는 위험과 hash 치환 후보, 맞은 방송 비율, 배지 놓침(묶음별) 추가. 소켓 경로가 주 경로인 동안 내용 선택자 깨짐은 위험, 채팅 컨테이너는 깨짐. 11-12에 갈래 사망 알림이 로그로만 남아 놓친 일 |
| 2026-11-14 | 주 경로 시험 `main`(1시간). 수집 창이 생기는지, 소켓 탭이 채팅을 넘기는지 본다. 방송 채팅은 웹소켓으로 센다. `live`에서 소켓 켬을 빼고 창 없음과 빔을 나눈다. 탭 주소 규칙을 `src/platform/chzzk-socket-url.ts`로 옮겨 감시와 확장이 같이 쓴다. crontab 다시 설치 |
| 2026-11-14 | 주 경로 시험에 내용 비교(소켓 데이터와 원래 채팅 화면, 수집 창 렌더). 시험 필터를 "닉네임이 `\u0000`이 아님"으로. 소켓 카나리가 배지 출처 네 곳을 세고 구독, 시청자 배지가 사라지면 깨짐 |
| 2026-11-14 | 확장 실제 시험의 확인 못 함 줄이기: 릴리스, zip 다시 받기와 캐시 대체, 채팅이 적으면 다음 순위 방송. `main`은 스토어 버전이 다르면 스토어 버전도 시험(`main:store:*`). 수집 창 배지 그림 세기에 직접 그린 채팅(`img.tbc-chat-badge`) 추가 |
| 2026-11-14 | OTA 전달 확인 `ota`(10분): 리포와 jsDelivr가 다르면 purge, 30분 넘게 안 닿으면 알림, 새 선택자가 닿으면 `canary`, `main`을 바로. `main`이 확장에 적용된 선택자 rev를 본다(`main:ota-rev`). crontab 다시 설치 |
| 2026-11-14 | 실제 사용자 수집 비율 `collect`(`usage` 작업 안). 단계 배포 멈추기(S3)는 뺌: 최근 게시가 모두 바로 100%였고 다음 날 사용자 대부분이 새 버전이라 전체 비율로 잡힌다 |
| 2026-11-14 | 다시보기 선택자 카나리 `vod`(6시간). 인기 채널의 최근 다시보기 번호를 API로 찾는다(예전 스크립트는 다시보기 주소에 채널 ID를 넣어 동작하지 않았다). 6시간 실제 시험에 치지직 다시보기 경로. crontab 다시 설치 |
| 2026-11-14 | 상황실이 고칠 사건을 GitHub 이슈로 열고 회복하면 닫는다(`issues.ts`, `GITHUB_ISSUES_TOKEN`). 선택자 후보가 있으면 바꿀 JSON 줄을 본문에. 처리 스킬 `.claude/skills/ops-alert`(로컬). 시험 이슈 #29를 열고 닫음 |
| 2026-11-14 | 이슈 토큰 감시: 응답 헤더의 만료 시각으로 7일 전 위험, 401 거절과 권한 모자람도 위험. 토큰 90일(2027-02-12 만료) |
| 2026-11-15 | 확장 사용 탭 설정 표에 진행 중인 이번 주 칸. 끝난 지난주 칸과 4주 판정은 그대로, 이번 주 칸은 지금까지 온 주간 기록 |
| 2026-11-17 | 소켓 카나리가 처음 보는 msgTypeCode도 드문 메시지 `type:<코드>`로 모양을 모은다. 121이 한 번 잡혔는데 원본이 안 남아 무슨 메시지인지 알 수 없었다 |
| 2026-11-21 | 방송 언급 감시 `badge-mentions` 상주 서비스. 스토어 방문이 새벽에 몰린 날(11-15, 11-18, 11-21)이 어느 방송 소개인지 몰라서. heartbeat에 작업 `mentions`와 서비스 등록, `pull`이 코드 변경 때 다시 띄움. 서비스 설치 |
| 2026-11-25 | 익명 문의 주간 묶음 `contact`(매주 월요일). 사이트 /contact/ 폼이 Analytics Engine에 쓴 것을 읽어 Jev로 욕설, 스팸을 거른다. 거르지 않은 원문은 현황판 `/contact`에서 바로 본다(열 때마다 읽음). 커뮤니티 언급 감시는 이틀에 한 번으로(검색어 14개, SerpAPI 월 250회 안) |
| 2026-11-25 | 문의 폼에 답장 받을 메일(선택) 칸. `contact`는 Discord에 "메일 있음"만 적고, 주소는 현황판 `/contact`에서만 본다 |
| 2026-11-26 | 익명 문의 조회가 늘 빈 목록이던 것 고침(`ORDER BY timestamp`를 별칭 `at`으로). 현황판 `/contact`와 `contact` 작업 |
| 2026-11-26 | 방송 언급 감시를 인기 상위 40개에서 시청자 100명 이상 전부(많아야 500개)로 넓힘. 11-25 15시 몰림을 못 잡아서 |
| 2026-11-26 | 언급 판정에 "확프", "확장 프로그램", "콜렉터 쓰네"를 약한 언급으로 추가. 11-25 15시 몰림은 시즈키 토아 방송(15:15)이었고 채팅이 이름 대신 이렇게 썼다 |
| 2026-11-28 | 익명 통계에 소리 항목 추가(v2.32.0부터): 하루 `audioJevReapply`(히스토리에서 다시 적용), 주간 `audioCompressor`, `audioJevOwnKey`. 하루 항목도 `USAGE_SINCE`의 버전 이후 기록만 분모로 센다. 현황판 "켜서 쓰는 기능"에 둘 |
| 2026-11-28 | 위 소리 항목을 되돌림. 소리 기능을 별도 확장 몽글로 옮겨 Badge Collector에서 뺐다(출시 전이라 보낸 기록 없음). `USAGE_SINCE`도 함께 빠짐 |
| 2026-11-29 | 커뮤니티 언급 감시 보관(`~/badge-collector-community-watch/community-archive.ts`, 리포 밖): 한 페이지 때문에 브라우저가 죽으면 남은 글이 전부 실패하고 빈 폴더가 남던 문제. 닫힌 브라우저를 다시 띄워 그 글을 한 번 더 시도하고, 폴더는 탭을 연 뒤에 만든다. 11-29 실패 18건 중 16건 다시 보관 |
| 2026-11-29 | `traffic` 작업 추가: /ga 스킬로 하던 오늘 스토어, 사이트 유입 보고와 몰림 원인 후보 찾기를 30분마다 돌려 현황판에 둔다 |
| 2026-11-29 | `traffic`: 사이트 나가는 링크에 페이지 제목, 치지직 채널로 넘어간 클릭을 오기 전 페이지별로(최근 바뀐 구독 배지, 홈 등) 7일치 |
| 2026-11-29 | 방송 언급: 약한 언급을 앞뒤 채팅과 함께 Jev로 판정. 지난 약한 언급 47건 중 다시보기가 있는 35건과 11-25 토아 방송 26건으로 시험(`scripts/vod/mention-jev-eval.ts`): 토아 0.83-0.91, 무관한 것 대부분 0.35 아래. 0.7 미만은 사건과 유입 보고서 원인 후보에서 뺀다. 서비스에 `EnvironmentFile`(community-watch.env) 추가 |
| 2026-12-08 | 방송 언급: 이름 오타("뱃지 컬랙터", "꼴렉타", "badge colector" 등)도 강한 언급으로. 지유 LYMSLT 방송 "뱃지 컬랙터 확프를 까십쇼"가 약한 언급(Jev 0.44)으로 빠져 알림이 안 갔다 |
| 2026-12-08 | 사용 통계 집계(`ops/usage-report.ts`): v2.33.0 항목 8개(하루 tabSwitch, jevMake, aiPromptCopy, jsonPaste / 주간 filterKind, tabsAdded, tabPicker, jevOwnKey) 이름과 설명. day2 행도 주간처럼 항목마다 처음 보낸 버전(USAGE_SINCE)부터 분모에 넣는다 |
| 2026-12-08 | AI로 만들기 감시 `jev`(`usage` 작업 안, `ops/watch/jev.ts`): Jev 호출 실패율, 전체 한도와 IP 한도 거절. IP 한도는 통신사 공유 IP(LTE) 사용자가 막히는지 보려는 참고 |
| 2026-12-08 | `run.sh`: cron 환경에 `XDG_RUNTIME_DIR`를 넣음. 없어서 pull 뒤 상주 서비스(badge-mentions, badge-dashboard) 다시 띄우기가 11-29 뒤 한 번도 되지 않았다. 위 오타 수정도 그래서 반영되지 않았다 |
| 2026-12-10 | 상황실 이슈를 비공개 notes 리포(`Deepbluewarn/badge-collector-notes`)에 연다(`ISSUES_REPO`). 공개 리포의 옛 상황실 이슈 #29-#32는 notes #63-#66으로 옮기고 지움. 이슈 장부에 다른 리포 이슈가 남아 있으면 잊는다(번호로 엉뚱한 이슈를 닫지 않게). `GITHUB_ISSUES_TOKEN`에 notes 리포 권한이 있어야 한다 |
| 2026-12-10 | bundle 작업: 수집 창 CSS(`src/render/chzzk-chat.css`)가 쓰는 host 그림 주소와 CSS 변수를 의존으로 본다(사라지면 위험). 수집 창이 따라 그리는 host 카드 장식 규칙(연속 후원, 이벤트 후원, 응원 배경, 메달, 구독권)의 본문을 신호로 모은다 |
| 2026-12-10 | 수집 창 장식 감시 체계(`docs/chzzk-mirror.md`, ADR 0002): 장식 목록 `src/render/chzzk-mirror.ts` 하나에서 감시 대상을 뽑는다. bundle 작업은 장식 패킷 필드 의존, 베낀 규칙을 기준 파일과 비교(`mirror:host-rules`), 후원 카드 갈래와 채팅 번역 키 신호. 소켓 카나리는 장식이 실린 실제 패킷을 우리 뷰 모델로 판정(`mirror:contract:<id>`, `socket-mirror.json`). `mirror:` 위험은 notes 이슈로 연다 |
| 2026-12-16 | AI로 만들기 이용 분석(`ops/jev-usage.ts`, ADR 0003): 확장이 보낸 만들기 결과(make)와 결정(decision), 1차 요청의 오늘 몇 번째(double5)를 날짜별로. 하루 리포트에 한 줄, 현황판 확장 사용 탭 맨 위에 8일 표 |
| 2026-12-22 | 원격 Claude: ovm에 Claude Code와 gh를 설치하고 `claude-remote` 서비스로 remote-control을 상주시킴. 작업용 클론 `~/development/twitch-badge-collector-v2`, 메모리는 비공개 리포로 동기화 |
| 2026-12-22 | `badges`: 새 배지의 공식 이름과 설명을 프로필 카드에서 찾아 알림과 현황판에 넣는다. 채팅 패킷에는 이름이 없어 그동안 비워 두고 사람이 찾았다(명예의전당 배지) |
| 2026-12-23 | 커뮤니티 언급 감시(`~/badge-collector-community-watch`, 보관본 포함)와 `traffic`의 디시 검색, 디시 글 알림을 제거. 두 달 동안 보관한 997건 중 확장 얘기는 20건 안팎이고 고칠 단서가 되는 글이 없었다. 방송 채팅 언급은 유지. `community-watch.env`는 다른 알림이 쓰므로 이름 그대로 둔다 |
| 2026-12-25 | `info`: Chrome 스토어 사용자 수가 비던 문제. 스토어 표기가 "10,000 users"에서 "10K"와 "users"가 태그로 나뉜 모양으로 바뀌어 못 읽었다. 페이지 안 데이터의 정수를 먼저 읽고, 없으면 화면 표기를 읽는다(`ops/watch/cws.ts`) |
| 2026-12-25 | `usage`: 주간 설정 통계에 "원본 채팅으로 이동"(`jumpToOriginal`) 추가. 확장 v2.36.0부터 보낸다. 사이트 `ping.ts`도 같은 순서로 덧붙임 |
| 2026-12-25 | 기능 전수 시험 `features`(6시간, 치지직 배포 직후): 확장의 기능을 하나씩 실제 방송과 가짜 페이지에서 조작한다(`docs/e2e.md`). crontab 다시 설치 필요 |
| 2026-12-26 | `usage`: 하루 항목에 "AI로 스타일 변경"(`styleAsk`) 추가, 확장 v2.37.0부터. `jev` 감시는 스타일 요청의 성공(`style_ok`)도 성공으로 센다. 사이트 `ping.ts`, `filter-jev.ts`와 함께 바뀐다 |
| 2026-12-27 | `socket`: 후원 금액 깨짐은 비율에 더해 3건 이상일 때만 알린다. 내용과 extras가 모두 빈 익명 후원 1건(15건 중)에 깨짐 이슈(notes #99)가 열렸다. 배지 출처 집계에 피버타임 1위 배지(`streamingProperty.fevertimeLeaderBadges`) 추가 |
| 2026-12-27 | harvester: 피버타임 후원 1위, 구독 1위 배지(`streamingProperty.fevertimeLeaderBadges`)를 `FEVERTIME`으로 모은다. `badges`는 이 배지를 `fevertime` 그룹으로 안내한다. 두 배지는 목록에 넣음 |
| 2026-12-27 | 방송 화면 모으기 `screens`(1시간)와 현황판 `/screens`. 괴물컵 중계를 보던 방송 두 곳(고수달, 빅헤드)의 화면에 수집 창 구분선이 보여서. ovm에 ffmpeg 설치, crontab 다시 설치 |
| 2026-12-27 | `usage`: "AI로 스타일 변경" 설명을 설정 화면만으로 수정. 확장 v2.37.0은 수집 창과 팝업에 이 입력을 두지 않는다 |
| 2026-12-27 | 스토어 배포 실행 `publish`(매일 4시). GitHub 예약이 6시 47분에서 10시 7분 사이에 돌아 ovm이 정각에 실행한다. 토큰 `GITHUB_ACTIONS_TOKEN`(2027-03-27 만료), crontab 다시 설치 |
| 2026-12-28 | `live`의 "소켓 끔"이 실제로 소켓을 끄게 고침. 설치별 숫자 99로 끄려 했는데 OTA `socketRenderPercent`가 100이면 99도 켜져서, 그동안 소켓을 켠 채 통과했다. 수집 창의 키로 경로를 확인하고, 수집 비율이 낮으면 위험. 시험 브라우저는 소리를 끈다. 대응 순서는 `docs/ota-selectors.md` 시나리오 E |
| 2026-12-28 | 겉으로 성공하면서 확인하지 못하던 작업 수정. `heartbeat`: 등록이 지워진 서비스(10-25 harvester 사고와 같은 경우)와 실패한 배포 작업. `badges`: harvester 데이터가 한 시간 넘게 멈춤. `info`: 스토어, GA 읽기 실패. `main`: 화면(DOM) 경로가 통째로 멈춤(`main:dom-silent`), 비교 요약이나 스토어 버전이 없으면 확인 못 함. `live`: 트위치, 다시보기도 4분의 1 미만이면 위험, 닉네임이나 배지가 통째로 빠지면 위험 |
| 2026-12-28 | 스토어 버전 기능 시험 `store-features`(6시간, 치지직 배포 직후)와 실제 업데이트 시험 `update`(매일 2시 10분). 브라우저 작업이 늘어 서로 기다리는 시간을 30분에서 1시간으로. crontab 다시 설치 |
| 2026-12-28 | Discord 알림을 한 가지 모양으로(`ops/watch/notice.ts`): 색과 "어디: 무슨 일", 숫자 한 줄, 할 일이나 링크 한 줄. 치지직 배포, 채팅과 무관한 번들 변화, 드문 메시지처럼 할 일이 없는 참고는 현황판에만. 번들 변화는 채팅 종류, SOCKET 신호, 이벤트, 후원 종류, 채팅 문구가 바뀐 것만 보낸다. 새 사건에 문구를 안 쓰면 `notice.test.ts`가 실패한다 |
| 2026-12-28 | `features`에 설정 조합과 사용 시나리오(`tests/e2e/combos.spec.ts`). 실제 방송에서는 조합을 두 가지씩 돌아가며 보고, 실패하면 통과할 때까지 같은 조합을 다시 본다. `update`가 ovm에서 확인 못 함으로 끝나던 것 수정: Ubuntu가 Chrome 샌드박스를 막아 `--no-sandbox`로 띄운다 |
| 2026-12-28 | 원본과 모양 비교 `look`(매일 21시 20분, 치지직 배포 직후)과 현황판 `/looks`. 채팅 예시를 시험 브라우저의 치지직 화면에 넣어 치지직 코드가 그린 것을 정답으로 쓴다. 처음 보는 종류의 채팅은 다시 Discord로 알린다. crontab 다시 설치 |
| 2026-12-28 | 못 보던 채팅이 나오면 `card`가 치지직이 그린 정답(그림, HTML, CSS)을 뽑아 notes 이슈로 연다. 사람을 가리키는 값은 저장하기 전에 지운다 |
| 2026-12-28 | `features`가 도는 중에 푸시가 들어오면 옛 빌드를 새 시험으로 보고 실패로 알리던 오탐 수정. 확장이나 시험이 바뀌었으면 새로 빌드해 다시 본다 |
| 2026-12-28 | 설정 조합 시험(`features`, 실제 방송)이 표시 방식을 바꾸자마자 되돌리면 수집 창의 채팅이 모두 사라지는 버그를 찾음. 수정하고 가짜 페이지 시험을 추가. 조합 시험의 실패 문구에 채팅 수를 적음 |
| 2026-12-29 | `features`의 "팝오버 표시" 실패는 실제 버그였음. 막 그려진 창을 바로 걷으면 걷히는 창이 넘길 채팅을 가져가 새 창이 비었다. 확장 수정(`salvageWhile`) |
| 2026-12-29 | 숨긴 탭 수집 시험 `background`(8, 14, 20시 10분). 60초 넘게 숨긴 탭은 본 적이 없었다. crontab 다시 설치 |
| 2026-12-29 | harvester: 배지 데이터(52MB) 저장을 10초마다에서 10분마다로. 하루 420GB씩 써서 ovm SSD가 닳고 있었다. 갑자기 꺼지면 최대 10분치를 잃는다 |
| 2026-12-30 | `background`가 정상인데 실패로 적던 것 수정. 운영 알림을 세지 않고, 보관함은 5분까지 더 기다려 다시 센다. 큰 방송이 적은 이른 아침에는 상위 방송도 사용. 타이머가 늦어진 시각과 간격을 함께 기록 |
| 2026-12-30 | 사이트 방문을 방문자 수 대신 머문 방문과 전체 방문으로 표시(`info`, `traffic`, `stats`). 12-25부터 구독 배지 페이지를 훑는 봇이 방문자 수를 부풀렸다. 확인된 봇(화면 1600x1600)은 `ops/common.ts`의 `SITE.botScreens`에 적으면 모든 사이트 조회에서 빠진다. 나라로는 빼지 않는다 |
| 2026-12-30 | 새벽 배포에서 Chrome 단계적 배포(10, 50, 100%) 코드 제거. 실제로는 적용되지 않고 바로 전체에 게시됐다. 승인된 버전을 바로 전체에 게시하고, 디스코드 공지는 게시본이 최신 릴리스이면 한 번 보낸다 |
| 2026-12-30 | `mentions`: 관련 있는 언급의 앞뒤 5분 채팅을 닉네임 없이 7일 보관하고 현황판 `/mentions`에 표시. 언급 한 줄만으로는 어느 확장 얘기인지 알 수 없었고, 치지직 최근 채팅 조회는 3분 남짓만 돌려준다 |
| 2026-12-30 | `screens`: 채팅창이 있는 화면을 Jev로 고른다. 1,000장 넘게 사람이 다 봐야 했다. 팝오버도 찾도록 구분선 대신 채팅창으로 묻는다 |
| 2027-01-01 | `background`: 숨긴 탭의 화면 경로 누락은 당연한 한계라는 주석으로 정정(소켓이 주 경로인 까닭). 시험의 수집 창 최대 개수를 10,000으로 올림. 1,000이라 잘린 것이 누락으로 세어졌을 수 있다 |
| 2027-01-01 | `background`: 탭을 앞으로 가져온 뒤 채팅이 오지 않았으면(방송 종료 등) 수집 멈춤이 아니라 확인 못 함으로 적음. 방송이 도중에 끝나 실패로 적혔다 |
