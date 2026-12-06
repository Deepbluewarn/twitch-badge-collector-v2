import { describe, it, expect } from 'vitest';
import { buildAiPrompt, parseAiJson, type AiContext } from './ai-json';
import type { BadgeInterface } from '@/interfaces/chat';

const badge = (channel: string, badgeName: string, url: string): BadgeInterface => ({
    id: url, channel, badgeName, note: '', filterType: 'include', badgeSetId: '',
    badgeImage: { badge_img_url_1x: url, badge_img_url_2x: url, badge_img_url_4x: url },
});
const STREAMER = 'https://ssl.pstatic.net/static/nng/glive/icon/streamer.png';
const MANAGER = 'https://ssl.pstatic.net/static/nng/glive/icon/manager.png';
const ctx: AiContext = {
    platform: 'chzzk',
    badges: [badge('역할', '스트리머', STREAMER), badge('역할', '채널 관리자', MANAGER)],
    kinds: ['donation', 'subscription', 'emote_only'],
    tabs: [{ id: 'default', name: '' }, { id: 'don', name: '후원' }],
    defaultTabName: '기본',
};

describe('buildAiPrompt', () => {
    it('배지 번호, 채팅 종류, 탭을 적는다', () => {
        const p = buildAiPrompt(ctx);
        expect(p).toContain('- b1: 역할: 스트리머');
        expect(p).toContain('- b2: 역할: 채널 관리자');
        expect(p).toContain('- donation: 후원 채팅');
        expect(p).not.toContain('bits');
        expect(p).toContain('있는 탭: 기본, 후원');
        expect(p.endsWith('만들 필터: ')).toBe(true);
    });
    it('탭이 하나면 탭 규칙을 넣지 않는다', () => {
        const p = buildAiPrompt({ ...ctx, tabs: [ctx.tabs[0]] });
        expect(p).not.toContain('"tab"');
        expect(p).not.toContain('있는 탭');
    });
    it('배지 목록이 없으면(트위치) 배지 조건을 빼고 묻는다', () => {
        const p = buildAiPrompt({ ...ctx, platform: 'twitch', badges: [], kinds: ['bits'] });
        expect(p).toContain('type은 nickname, keyword, chat_kind 중 하나입니다.');
        expect(p).not.toContain('badge');
    });
    it('영어 프롬프트', () => {
        const p = buildAiPrompt({ ...ctx, platform: 'twitch', kinds: ['bits'] }, 'en');
        expect(p).toContain('Create Twitch chat filters.');
        expect(p).toContain('- bits: Bits cheers');
    });
});

describe('parseAiJson', () => {
    it('필터 여럿, 탭, 메모, 불일치 조건', () => {
        const r = parseAiJson(`네, 만들었습니다.
\`\`\`json
{ "filters": [
  { "action": "include", "tab": "후원", "note": "관리자 후원", "conditions": [
    { "type": "badge", "value": "b2" }, { "type": "chat_kind", "value": "donation" } ] },
  { "action": "exclude", "conditions": [
    { "type": "keyword", "value": "ㅋㅋ" }, { "type": "chat_kind", "value": "emote_only", "match": false } ] }
] }
\`\`\``, ctx);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.skipped).toBe(0);
        const [a, b] = r.drafts;
        expect(a.type).toBe('include');
        expect(a.tabId).toBe('don');
        expect(a.note).toBe('관리자 후원');
        expect(a.rows.map(x => [x.category, x.type, x.value])).toEqual([['badge', 'include', MANAGER], ['kind', 'include', 'donation']]);
        expect(a.rows[0].badgeName).toBe('역할: 채널 관리자');
        expect(b.type).toBe('exclude');
        expect(b.tabId).toBeUndefined();
        expect(b.rows.map(x => [x.category, x.type, x.value])).toEqual([['keyword', 'include', 'ㅋㅋ'], ['kind', 'exclude', 'emote_only']]);
    });
    it('배지를 이름으로 줘도 받는다', () => {
        const r = parseAiJson('{"filters":[{"action":"include","conditions":[{"type":"badge","value":"스트리머"},{"type":"badge","value":"역할: 채널 관리자"}]}]}', ctx);
        expect(r.ok && r.drafts[0].rows.map(x => x.value)).toEqual([STREAMER, MANAGER]);
    });
    it('모르는 조건은 버리고 센다. 다 버린 필터는 빠진다', () => {
        const r = parseAiJson(`{"filters":[
            {"action":"include","conditions":[{"type":"badge","value":"b9"},{"type":"chat_kind","value":"bits"}]},
            {"action":"include","conditions":[{"type":"nickname","value":"홍길동"},{"type":"color","value":"red"}]}]}`, ctx);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.skipped).toBe(3);
        expect(r.drafts).toHaveLength(1);
        expect(r.drafts[0].rows[0]).toMatchObject({ category: 'name', value: '홍길동' });
    });
    it('없는 탭 이름은 무시한다', () => {
        const r = parseAiJson('{"filters":[{"tab":"없는 탭","conditions":[{"type":"keyword","value":"a"}]}]}', ctx);
        expect(r.ok && r.drafts[0].tabId).toBeUndefined();
    });
    it('JSON이 아니거나 필터가 없으면 실패', () => {
        expect(parseAiJson('필터를 만들 수 없습니다.', ctx).ok).toBe(false);
        expect(parseAiJson('{"filters": [', ctx).ok).toBe(false);
        expect(parseAiJson('{"filters": []}', ctx).ok).toBe(false);
        expect(parseAiJson('{"rules": []}', ctx).ok).toBe(false);
    });
});
