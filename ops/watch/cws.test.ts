import { describe, expect, it } from 'vitest';
import { parseCws, parseUsersText } from './cws.ts';

const ID = 'gbcdobpipglclbhabpkacoecddmopojp';
const DATA = `["${ID}","https://x/icon","Badge Collector",4.81,186,"https://x/img","Collect only chat, fast.","badgecollector.dev",1,null,null,["make_chrome_yours/functionality",null,21],1,null,10000,1,"https://x"`;

describe('parseUsersText', () => {
    it.each([['10,000 users', 10000], ['10K users', 10000], ['1.5M+ users', 1500000], ['900 users', 900], ['<span class="MH16jb">10K</span><span class="OPaHCf">users</span>', 10000]])('%s', (text, n) => {
        expect(parseUsersText(`<div>186 ratings</div><div>${text}</div>`)).toBe(n);
    });
    it('CSS의 badge-users는 사용자 수가 아니다', () => {
        expect(parseUsersText('grid:"badge-users badge-users" min-content/60px')).toBeNull();
    });
});

describe('parseCws', () => {
    it('페이지 안 데이터의 정수를 화면 표기보다 먼저 쓴다', () => {
        expect(parseCws(`${DATA}<div>9K users</div>`, ID)).toEqual({ users: '10,000', rating: 4.81, ratingCount: 186 });
    });
    it('데이터 모양이 바뀌면 화면 표기로 읽는다', () => {
        expect(parseCws('<div>10K users</div>', ID)).toEqual({ users: '10,000', rating: null, ratingCount: null });
    });
    it('둘 다 없으면 null', () => {
        expect(parseCws('<html></html>', ID).users).toBeNull();
    });
});
