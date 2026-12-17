/**
 * 옛 주소(setting.html?initialPath=archive)를 해시 주소(setting.html#/archive)로.
 * 팝업이 예전에 연 탭, 책갈피, 문서 캡처 스크립트가 아직 옛 주소를 쓴다. 바꿀 게 없으면 null
 */
export function hashFromLegacy(href: string): string | null {
    const u = new URL(href);
    const path = u.searchParams.get('initialPath');
    if (path === null) return null;
    u.searchParams.delete('initialPath');
    // 해시가 이미 있으면 그쪽이 새 주소라 그대로 둔다
    if (!u.hash || u.hash === '#' || u.hash === '#/') u.hash = `/${path}`;
    return u.toString();
}
