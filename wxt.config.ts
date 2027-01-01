import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  // dev 서버가 미리 묶을 라이브러리를 찾는 곳. 정하지 않으면 리포의 모든 HTML(docs/reports의 리포트까지)을 읽다가 오류를 낸다
  vite: () => ({ optimizeDeps: { entries: ['src/entrypoints/**/*.html'] } }),
  manifest: {
    // 스토어 제목. 언어마다 검색되는 말을 붙여 길다. 좁은 자리에는 short_name이 나온다
    name: '__MSG_ExtensionName__',
    short_name: 'Badge Collector',
    description: '__MSG_ExtensionDesc__',
    default_locale: 'en',
    // CI 배포 시 release tag(v2.18.3 → 2.18.3)에서 주입.
    // 로컬 dev/zip은 fallback 사용 (스토어 정책상 패치 0이면 충돌하므로 미존재 시 dev 표기).
    version: process.env.RELEASE_VERSION || '1.2.3',

    // Firefox AMO에 등록된 extension ID. Chrome은 unknown key 무시.
    browser_specific_settings: {
      gecko: {
        id: 'tbcextension@gmail.com',
        strict_min_version: '109.0',
      },
    },

    // Action (팝업)
    action: {
      default_icon: {
        "128": "icon/icon.png", // public/ 폴더 기준
      },
      default_popup: "popup.html" // WXT가 자동 생성
    },

    // 아이콘
    icons: {
      "128": "icon/icon.png",
    },

    // 권한
    permissions: [
      "storage",
      "webNavigation",
      "downloads",
      // 치지직 채널 검색: 이 확장의 api.chzzk.naver.com 요청에서 Origin을 지운다(src/api/chzzk-channel.ts).
      // WithHostAccess는 설치·업데이트 때 경고가 없다 — 실제 동작은 아래 optional 호스트 권한을 받은 뒤부터.
      "declarativeNetRequestWithHostAccess",
      // 업데이트 직후 열린 탭에 새 콘텐츠 스크립트를 다시 넣는다(background reinjectContentScripts). 경고 없음.
      "scripting",
      // 채팅 보관함(IndexedDB, src/archive) — 디스크가 부족해져도 브라우저가 통째로 지우지 않게.
      // Chrome은 경고 없음. Firefox는 설치·업데이트 때 묻는 권한이라 아래 훅에서 뺀다.
      "unlimitedStorage"
    ],

    // 처음 채널을 검색할 때 요청한다 (업데이트만으로 확장이 꺼지지 않게 optional).
    optional_host_permissions: [
      "https://api.chzzk.naver.com/*",
      // '문장으로 만들기'에 Jev API 키를 넣을 때 요청한다(src/filter/jev/client.ts). Jev API가 확장 출처의 CORS를 막는다.
      "https://api.typesafe.ai/*"
    ],

    // 호스트 권한
    // 채팅 이미지 캡쳐용 CDN: Twitch 배지/이모트, Chzzk 배지/아이콘.
    // 서버가 ACAO를 안 줘도 host_permissions에 포함된 origin은 확장이 fetch 가능 → blob → data URL.
    host_permissions: [
      "*://*.twitch.tv/*",
      "*://chzzk.naver.com/*",
      "*://static-cdn.jtvnw.net/*",
      "*://*.pstatic.net/*",
      "*://nng-phinf.pstatic.net/*",
      "*://ssl.pstatic.net/*"
    ],

    // 웹 접근 가능한 리소스
    web_accessible_resources: [
      {
        resources: [
          "assets/icon.png",
          "assets/bmc-button.svg",
          // 모아보기 스타일의 Pretendard 글꼴 — 고른 사용자만 치지직 페이지에서 불러온다
          "fonts/pretendard/PretendardVariable.woff2"
        ],
        matches: [
          "*://*.twitch.tv/*",
          "*://chzzk.naver.com/*"
        ]
      }
    ]
  },
  hooks: {
    // MV2(Firefox)엔 optional_host_permissions가 없어 WXT가 버린다 — optional_permissions로 옮긴다.
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.manifestVersion !== 2) return;
      const hosts = (manifest as { optional_host_permissions?: string[] }).optional_host_permissions ?? ["https://api.chzzk.naver.com/*", "https://api.typesafe.ai/*"];
      manifest.optional_permissions = [...(manifest.optional_permissions ?? []), ...hosts];
      // Firefox는 unlimitedStorage를 "클라이언트 쪽 데이터를 무제한 저장"으로 묻는다 — 업데이트가 사용자 승인을 기다리게 된다.
      // 확장 IndexedDB는 Firefox에서 원래 지속 저장소라 빼도 보관함은 그대로 쌓인다.
      manifest.permissions = manifest.permissions?.filter(p => p !== 'unlimitedStorage');
    },
  },
});
