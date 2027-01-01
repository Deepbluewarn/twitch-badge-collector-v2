<div align="center">

<img src="public/icon/icon.png" width="96" alt="Badge Collector" />

# Badge Collector

**치지직, 트위치 채팅에서 원하는 채팅만 따로 수집하는 브라우저 확장 프로그램**

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/gbcdobpipglclbhabpkacoecddmopojp?label=Chrome&logo=googlechrome&logoColor=white&color=FFD60A&labelColor=111111)](https://chromewebstore.google.com/detail/badge-collector/gbcdobpipglclbhabpkacoecddmopojp)
[![Chrome users](https://img.shields.io/chrome-web-store/users/gbcdobpipglclbhabpkacoecddmopojp?label=users&color=FFD60A&labelColor=111111)](https://chromewebstore.google.com/detail/badge-collector/gbcdobpipglclbhabpkacoecddmopojp)
[![Chrome rating](https://img.shields.io/chrome-web-store/rating/gbcdobpipglclbhabpkacoecddmopojp?label=rating&color=FFD60A&labelColor=111111)](https://chromewebstore.google.com/detail/badge-collector/gbcdobpipglclbhabpkacoecddmopojp)
[![Firefox Add-ons](https://img.shields.io/amo/v/twitch-badge-collector-v2?label=Firefox&logo=firefoxbrowser&logoColor=white&color=FFD60A&labelColor=111111)](https://addons.mozilla.org/ko/firefox/addon/twitch-badge-collector-v2/)
[![Release](https://img.shields.io/github/v/release/Deepbluewarn/twitch-badge-collector-v2?label=release&color=FFD60A&labelColor=111111)](https://github.com/Deepbluewarn/twitch-badge-collector-v2/releases)

![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![WXT](https://img.shields.io/badge/WXT-67D55E?logo=wxt&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-6E9F18?logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33)
![TanStack Query](https://img.shields.io/badge/TanStack_Query-FF4154?logo=reactquery&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?logo=googlechrome&logoColor=white)

[Chrome 웹 스토어](https://chromewebstore.google.com/detail/badge-collector/gbcdobpipglclbhabpkacoecddmopojp) &nbsp;|&nbsp; [Firefox 부가 기능](https://addons.mozilla.org/ko/firefox/addon/twitch-badge-collector-v2/) &nbsp;|&nbsp; [badgecollector.dev](https://badgecollector.dev) &nbsp;|&nbsp; [후원](https://fairy.hada.io/@badge-collector)

</div>

---

배지(구독, 매니저, 후원 등), 닉네임, 키워드로 필터를 추가하면 조건에 맞는 채팅이 수집 창에 따로 표시됩니다. 라이브 방송과 다시보기에서 모두 사용할 수 있습니다.

## 주요 기능

| 기능 | 설명 |
|---|---|
| **배지, 닉네임, 키워드 필터** | 여러 조건을 필터 하나로 조합. 수집, 제외, 비활성화 선택 |
| **채팅 종류 필터** | 후원, 비트, 구독 알림 수집. 금액, 개월, 비트 수의 "N 이상" 조건 지원 |
| **수집 창 탭** | 후원, 매니저처럼 탭을 나누어 수집. 탭마다 필터를 따로 적용 |
| **채널별 필터** | 지정한 채널에만 필터 적용 |
| **필터 시험** | 배지, 닉네임, 채팅을 입력해 수집 여부와 해당 필터 확인 |
| **필터 관리** | 검색, 채널별 보기, 중복 필터 표시, 삭제 되돌리기, 가져오기와 내보내기 |
| **팝오버 표시** | 채팅창을 나누는 대신 수집 창을 별도 창으로 표시 |
| **원본 채팅 연결** | 원본 채팅창에 수집 표시. 수집된 채팅을 누르면 원본 위치로 이동 |
| **채팅 유지** | 새로고침 후에도 수집된 채팅 유지 |
| **채팅 보관함** | 수집된 채팅을 브라우저에 보관. 검색, 내보내기 지원 |
| **채팅 캡처** | 수집된 채팅을 PNG로 저장 |
| **채팅창 간소화** | 입력창과 채팅 위 카드를 접어 표시 |
| **채팅 스타일 (치지직)** | 수집된 채팅의 모양 변경 |
| **채팅 스크램블 (치지직)** | 원본 채팅창의 닉네임을 가명으로 바꾸고 배지 숨김 |
| **채널별 사용 설정** | 선택한 채널에서 확장 비활성화 |

## 개발

요구사항: Node.js 20+, npm

```sh
npm install
npm run dev          # Chrome dev 빌드 (HMR)
npm run dev:firefox  # Firefox dev 빌드
npm run build        # 프로덕션 빌드
npm run zip          # 스토어 업로드용 패키지
npm run test         # 단위 테스트 (vitest)
```

빌드 결과물은 `.output/`에 생성됩니다. `chrome://extensions/`에서 **압축해제된 확장 프로그램 로드**를 선택해 설치합니다.

## 이슈, 문의

[GitHub Issues](https://github.com/Deepbluewarn/twitch-badge-collector-v2/issues)에 등록해 주세요.
