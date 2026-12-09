// badgecollector.dev 링크. 확장 페이지에서 열면 리퍼러가 없어 GA에 Direct로 잡히므로 UTM으로 출처를 남긴다.
// spot은 확장 안 어느 링크인지(utm_content).
export function siteUrl(path: string, spot: string) {
    const url = new URL(path, 'https://badgecollector.dev');
    url.searchParams.set('utm_source', 'extension');
    url.searchParams.set('utm_medium', 'referral');
    url.searchParams.set('utm_content', spot);
    return url.href;
}

// 사용 설명서 페이지(badgecollector.dev/extension/guide/). 한국어로만 있어서 한국어 브라우저에만 링크를 둔다.
export const hasFeatureGuide = () => browser.i18n.getUILanguage().toLowerCase().startsWith('ko');
export const featureGuideUrl = (spot: string) => siteUrl('/extension/guide/', spot);

// 후원 페이지(Fairy). 한국어로만 있어 팝업에서도 한국어 브라우저에만 링크를 둔다.
export const DONATE_URL = 'https://fairy.hada.io/@badge-collector';

// 한국어가 아닌 브라우저의 문의 경로(문의 페이지가 한국어뿐). 한국어는 문의 페이지가 이 둘과 메일을 같이 안내한다.
export const DISCORD_URL = 'https://discord.gg/ZM6Eazpz5V';
export const GITHUB_URL = 'https://github.com/Deepbluewarn/twitch-badge-collector-v2';

/** 같은 개발자의 탭 소리 확장 몽글. 스토어에 올리면 스토어 주소로 바꾼다 */
export const MONGLE_URL = 'https://github.com/Deepbluewarn/mongle';

// 익명 문의 페이지(badgecollector.dev/contact/). 사용 설명서처럼 한국어로만 있다.
// 버전과 브라우저를 붙여 버그 문의에 따로 묻지 않게 한다(사이트 functions/api/contact.ts가 받는다).
export function contactUrl(spot = 'popup_contact') {
    const url = new URL(siteUrl('/contact/', spot));
    url.searchParams.set('v', browser.runtime.getManifest().version);
    url.searchParams.set('b', import.meta.env.BROWSER === 'firefox' ? 'firefox' : /\bEdg\//.test(navigator.userAgent) ? 'edge' : 'chrome');
    return url.href;
}
