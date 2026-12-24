/** 크롬 웹 스토어 상세 페이지(?hl=en) HTML에서 사용자 수와 평점을 읽는다. 입출력 없음 */
export interface CwsStats {
    /** 스토어가 주는 어림값. "10,000" */
    users: string | null;
    rating: number | null;
    ratingCount: number | null;
}

const UNIT: Record<string, number> = { '': 1, K: 1e3, M: 1e6 };

/** 화면 표기 "10,000 users", "1.5M+ users"를 수로. 2026-12부터 "<span>10K</span><span>users</span>"로 태그가 나뉜다 */
export function parseUsersText(html: string): number | null {
    const m = html.match(/(\d[\d,]*(?:\.\d+)?)([KM]?)\+?(?:\s|<[^>]*>)+users\b/);
    return m ? Math.round(Number(m[1].replace(/,/g, '')) * UNIT[m[2]]) : null;
}

export function parseCws(html: string, id: string): CwsStats {
    // 페이지 안 데이터: [id, 아이콘, 이름, 평점, 평점 수, ..., [분류, null, 번호], 1, null, 사용자 수, ...
    const head = html.match(new RegExp(`\\["${id}","[^"]*","[^"]*",([\\d.]+),(\\d+)`));
    const rest = head ? html.slice(head.index! + head[0].length, head.index! + head[0].length + 3000) : '';
    const count = rest.match(/,\["[a-z_/]+",null,\d+\],\d+,null,(\d+),/)?.[1];
    // 데이터 모양이 바뀌면 화면 표기로
    const users = count ? Number(count) : parseUsersText(html);
    return {
        users: users === null ? null : users.toLocaleString('en-US'),
        rating: head ? Number(head[1]) : null,
        ratingCount: head ? Number(head[2]) : null,
    };
}
