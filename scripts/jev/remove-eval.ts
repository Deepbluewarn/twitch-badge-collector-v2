/**
 * AI로 만들기의 지우기(notes #79) 정확도 시험. 진짜 Jev를 부른다.
 *
 *   TYPESAFE_API_KEY=... npx tsx scripts/jev/remove-eval.ts [out.json]
 *   TRACE=1 ONLY='ㅋㅋ|지누' ...   예문 몇 개만, Jev 답까지 찍기
 *
 * 있는 필터(아래 EXISTING, 닉네임 필터 100개 포함) 위에서 문장마다 체크해 둘 필터(CUT.target 이상)가 기대와 같아야 맞음.
 * 필터 내용은 Jev에 보내지 않는다. 질문 수는 필터 수와 상관없어야 한다(결과의 '질문').
 * 비슷한 값으로만 찾은 후보(지누꺼, 나나앙)는 체크하지 않은 채 보여 주는 게 맞다(기대 []).
 * 지우기가 아닌 고치기(끄기, 바꾸기)는 edit 안내가 떠야 맞음.
 */
import { writeFileSync } from 'node:fs';
import type { CompositeFilterElement } from '../../src/interfaces/filter';
import { CUT, planRequest, type PlanInput } from '../../src/filter/jev/plan';
import { badgeCondition } from '../../src/filter/badge';
import { badges, jev, pool, usage, type Step } from './eval-core';

const kw = (id: string, value: string, type: 'include' | 'exclude' | 'sleep' = 'exclude', tabId?: string): CompositeFilterElement =>
    ({ id, filterType: type, filterNote: '', platform: 'chzzk', filters: [{ id: `${id}0`, category: 'keyword', type: 'include', value }], ...(tabId ? { tabId } : {}) });
const nm = (id: string, value: string, type: 'include' | 'exclude' | 'sleep' = 'include', tabId?: string): CompositeFilterElement =>
    ({ id, filterType: type, filterNote: '', platform: 'chzzk', filters: [{ id: `${id}0`, category: 'name', type: 'include', value }], ...(tabId ? { tabId } : {}) });
const kind = (id: string, value: string, type: 'include' | 'exclude', tabId?: string): CompositeFilterElement =>
    ({ id, filterType: type, filterNote: '', platform: 'chzzk', filters: [{ id: `${id}0`, category: 'kind', type: 'include', value }], ...(tabId ? { tabId } : {}) });
const bd = (id: string, name: string, type: 'include' | 'exclude' = 'include'): CompositeFilterElement =>
    ({ id, filterType: type, filterNote: '', platform: 'chzzk', filters: [badgeCondition(badges.find(b => b.badgeName === name)!, 'chzzk')] });

const EXISTING: CompositeFilterElement[] = [
    kw('kk', 'ㅋㅋ'), kw('hh', 'ㅎㅎ'), kw('ad', '광고'), kw('notice', '공지', 'include'),
    nm('jinu', '지누'), nm('nana', '나나양'), nm('tam', '탬탬버린'), nm('bot', 'nightbot', 'exclude'),
    bd('mgr', '채널 관리자'), bd('streamer', '스트리머'),
    kind('emote', 'emote_only', 'exclude'), kind('don', 'donation', 'include', 'don'), kind('sub', 'subscription', 'include', 'don'),
    kw('kkdon', 'ㅋㅋ', 'exclude', 'don'),
    // 메모, 채널, 상태로 찾기
    { ...nm('memo1', '철수'), filterNote: 'ㅇㅇ' }, { ...nm('memo2', '영희'), filterNote: 'ㅇㅇ방송 손님' },
    { ...nm('ch1', '감자'), filterChannelId: 'potato', filterChannelName: '감자TV' },
    nm('sl1', '도리', 'sleep'), kw('sl2', 'ㄷㄷ', 'sleep'),
    // 필터가 많은 사용자(100개 넘게 등록). Jev 질문 수가 늘지 않아야 한다
    ...Array.from({ length: 100 }, (_, i) => nm(`v${i}`, `시청자${i}`)),
];
const NAMES = EXISTING.filter(f => f.filters[0].category === 'name').map(f => f.id);

interface Case { text: string; ids?: string[]; hint?: string; op?: string; moveTo?: string }
const CASES: Case[] = [
    { text: 'ㅋㅋ 필터 지워줘', ids: ['kk', 'kkdon'] },
    { text: '기본 탭의 ㅋㅋ 필터 지워줘', ids: ['kk'] },
    { text: 'ㅋㅋ, ㅎㅎ 필터 삭제', ids: ['kk', 'hh', 'kkdon'] },
    { text: '광고 빼는 필터 없애줘', ids: ['ad'] },
    { text: '지누 필터 지워', ids: ['jinu'] },
    { text: '지누꺼 필터 없애', ids: [] },
    { text: '나나양이랑 탬탬버린 필터 지워줘', ids: ['nana', 'tam'] },
    { text: 'nightbot 필터 삭제해줘', ids: ['bot'] },
    { text: '매니저 필터 지워줘', ids: ['mgr'] },
    { text: '스트리머 채팅 모으는 필터 삭제', ids: ['streamer'] },
    { text: '이모티콘 필터 지워', ids: ['emote'] },
    { text: '후원 탭 필터 다 지워줘', ids: ['don', 'sub', 'kkdon'] },
    { text: '구독 알림 필터 지워줘', ids: ['sub'] },
    { text: '닉네임 필터 전부 삭제', ids: NAMES },
    { text: '나나앙 필터 지워', ids: [] },
    { text: '시청자42 필터 지워줘', ids: ['v42'] },
    { text: '똘복이 필터 지워줘', hint: 'target' },
    // 고치기: 찾은 필터에 할 일
    { text: 'ㅋㅋ 필터 꺼줘', ids: ['kk', 'kkdon'], op: 'sleep' },
    { text: '광고 필터 잠깐 비활성화해줘', ids: ['ad'], op: 'sleep' },
    { text: '매니저 필터를 제외로 바꿔줘', ids: ['mgr'], op: 'exclude' },
    { text: '꺼 둔 필터 다시 켜줘', ids: ['sl1', 'sl2'], op: 'include' },
    { text: '나나양 필터 후원 탭으로 옮겨', ids: ['nana'], op: 'move', moveTo: 'don' },
    { text: 'ㅋㅋ 필터를 ㅎㅎ로 바꿔줘', hint: 'edit' },
    // 그만 모으기: Jev는 제외로 읽고, 같은 값만 모으는 필터가 있으면 그 필터를 지울 후보로
    { text: '나나양 이제 안 모아도 돼', ids: ['nana'] },
    { text: '지누 채팅은 이제 그만 모아', ids: ['jinu'] },
    { text: '공지 들어간 채팅 이제 안 모을래', ids: ['notice'] },
    // 메모, 채널, 상태
    { text: '메모에 ㅇㅇ 적힌 필터 지워줘', ids: ['memo1'] },
    { text: '메모가 ㅇㅇ인 필터 삭제', ids: ['memo1'] },
    { text: '감자TV 채널 필터 지워', ids: ['ch1'] },
    { text: '꺼 둔 필터 다 지워줘', ids: ['sl1', 'sl2'] },
    { text: '비활성화된 필터 전부 삭제', ids: ['sl1', 'sl2'] },
    { text: '제외 필터 전부 지워', ids: ['kk', 'hh', 'ad', 'bot', 'emote', 'kkdon'] },
];

const run = async (c: Case) => {
    const input: PlanInput = {
        request: c.text, platform: 'chzzk', badges, kinds: ['donation', 'subscription', 'emote_only'],
        tabs: [{ id: 'default', name: '' }, { id: 'don', name: '후원' }], defaultTabName: '기본', existing: EXISTING,
    };
    const log: Step[] = [];
    const plan = await planRequest(input, (specs, request) => jev(specs, request, input, log));
    const got = (plan.removals ?? []).filter(r => r.p >= CUT.target).map(r => r.id).sort();
    const shown = (plan.removals ?? []).slice(0, 8).map(r => `${r.id}:${r.p.toFixed(2)}`);
    const ok = c.hint ? plan.hints.includes(c.hint as never) && !got.length
        : JSON.stringify(got) === JSON.stringify([...c.ids!].sort()) && (plan.change ?? undefined) === c.op && plan.moveTo === c.moveTo;
    return { text: c.text, ok, expected: c.ids ?? c.hint, op: plan.change, got, shown, hints: plan.hints, questions: log.reduce((n, x) => n + Object.keys(x.questions).length, 0), tokens: log.reduce((n, x) => n + x.tokens, 0), steps: log };
};

const list = CASES.filter(c => !process.env.ONLY || process.env.ONLY.split('|').some(o => c.text.includes(o)));
const results = await pool(list, 4, run);
console.log(`지우기: ${results.filter(r => r.ok).length}/${results.length}`);
for (const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.text}\n   기대 ${JSON.stringify(r.expected)} 결과 ${r.op ?? ''}${JSON.stringify(r.got)} 안내 ${r.hints.join(',') || '-'} 후보 ${r.shown.join(' ')} 질문 ${r.questions}`);
console.log(`호출 ${usage.calls}번, 입력 토큰 ${usage.tokens} (예문당 평균 ${Math.round(usage.tokens / list.length)})`);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(results, null, 1));
