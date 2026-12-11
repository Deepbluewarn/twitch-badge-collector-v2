/**
 * 'AI로 만들기' Jev 질문 현황 페이지. 질문 문장은 questions.ts로 만들고, 고치기 전 문장은 git 판(기본 HEAD)에서 만든다.
 *
 *   npx tsx scripts/jev/question-page.ts [비교할 git 판] [out.html]
 *   TYPESAFE_API_KEY=... 를 주면 예문 두 개를 실제 Jev에 보내 '문장 하나 따라가기'를 채운다
 *
 * 질문마다 붙인 메모(역할, 답 쓰는 법, 시험 결과)는 아래 CARDS에 손으로 적는다. 질문 문장 자체는 손으로 옮기지 않는다.
 */
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildQuestion, buildQuestions, type JevContext, type JevQuestion, type JevText, type QuestionSpec } from '../../src/filter/jev/questions';
import { contextOf, planRequest, type PlanInput } from '../../src/filter/jev/plan';
import type { BadgeInterface } from '../../src/interfaces/chat';

const REV = process.argv[2] ?? 'HEAD';
const OUT = process.argv[3] ?? 'docs/reports/2026-12-09-jev-prompts/index.html';
const KEY = process.env.TYPESAFE_API_KEY;

const oldFile = join(mkdtempSync(join(tmpdir(), 'jevq-')), 'questions.ts');
writeFileSync(oldFile, execSync(`git show ${REV}:src/filter/jev/questions.ts`, { encoding: 'utf8' }));
const old = await import(oldFile) as { buildQuestion: typeof buildQuestion };

const data = JSON.parse(readFileSync('data/chzzk-badges.json', 'utf8')) as { groups: { title: string; badges: { name: string; imageUrl: string; condition?: string }[] }[] };
const jevBadges = data.groups.flatMap(g => g.badges.map(b => ({ name: b.name, group: g.title, condition: b.condition })));
const ctx = (request: string): JevContext => ({ request, badges: jevBadges, kinds: ['donation', 'subscription', 'emote_only'], tabs: [] });
const INTRO = '사용자가 채팅 수집 필터를 말로 설명했다(`request`).';
const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const NAMES: Record<string, string> = {
    split: '자를 자리', action: '모으기, 빼기', hasBadge: '배지 조건이 있나', twoBadges: '배지가 둘 이상인가', hasKeyword: '글자 조건이 있나',
    hasName: '닉네임 조건이 있나', hasChannel: '특정 채널에서만인가', quote: '따옴표 값의 종류', term: '따옴표 없는 값의 종류',
    keyword: '글자 값 고르기', name: '닉네임 값 고르기', channelName: '채널 이름 고르기', kind: '채팅 종류', kindAlso: '배지와 별개로 종류도인가',
    badge: '배지 고르기', badgeExcept: '둘째 배지 고르기', badgeJoin: '하나라도, 모두', pol: '가진 쪽, 없는 쪽', tab: '탭',
};
const CHOICE_KO: Record<string, string> = { collect: '모으기', exclude: '빼기', edit: '기존 필터 수정', none: '필터 요청 아님', __none: '없음', has: '가진 쪽', lacks: '없는 쪽', any: '하나라도', all: '모두', keyword: '글자', name: '닉네임', channel: '채널', donation: '후원 채팅', subscription: '구독 알림', emote_only: '이모티콘만' };

interface Card { id: string; spec: QuestionSpec; req: string; role: string; use: string; result?: string[]; weak?: string[] }
const CARDS: { title: string; desc: string; cards: Card[] }[] = [
    { title: '문장 나누기', desc: '필터 여러 개를 한 문장에 말했는지 본다. 쉼표, "그리고", "~고" 같은 자리가 있을 때만 묻는다.', cards: [
        { id: 'split', spec: { t: 'split', at: 11 }, req: '매니저 채팅 모으고, ㅋㅋ 들어간 채팅은 빼', role: '⟦|⟧로 표시한 자리 앞뒤가 다른 필터인지', use: '0.5 이상이면 그 자리에서 자른다. 조각이 4개를 넘으면 만들지 않는다.',
            result: ['그대로 둠. 시험 10자리 중 9자리가 0.5 기준으로 맞음. "근데" 예시를 넣은 안은 다른 자리 점수를 떨어뜨렸다', '⟦|⟧가 무엇인지 설명을 넣어도 답이 달라지지 않았다(12자리 모두 0.07 이내)'] },
    ] },
    { title: '무엇을 할지', desc: '조각마다 1차에서 묻는다.', cards: [
        { id: 'action', spec: { t: 'action' }, req: '스트리머 채팅 말고 다 보여줘', role: '채팅을 모으려는지 빼려는지', use: '가장 높은 보기를 따른다. 모으기와 빼기 차이가 0.2보다 작으면 만들지 않는다.',
            result: ['시험 20문장 16개에서 19개. "말고 다", "빼고 나머지"를 빼기로 읽던 것을 모으기 보기에 적었다', '틀린 1개("후원 3위 배지" 필터 요청 아님)는 배지 조건이 뚜렷하면 코드가 모으기로 바로잡는다'] },
    ] },
    { title: '조건이 있나', desc: '1차에서 한 번에 묻는다. 0에서 1 사이 확률. 여기서 "있다"(0.7 이상)고 해야 아래 "값 고르기" 답을 쓴다.', cards: [
        { id: 'hasBadge', spec: { t: 'hasBadge' }, req: '스트리머 채팅', role: '작성자 배지 조건이 있는지', use: '0.5 이상이면 2차에서 배지 목록(85개)을 보내 고르게 한다. 0.7 이상인데 목록에서 못 찾으면 만들지 않는다.',
            result: ['시험 13문장 9개에서 13개. "스트리머 채팅"이 0.05에서 0.94, "1등 채팅" 0.41에서 0.73, "스트리머라는 닉네임"이 0.84에서 0.31'] },
        { id: 'twoBadges', spec: { t: 'twoBadges' }, req: '스트리머와 매니저 채팅 모아줘', role: '배지를 둘 이상 말했는지', use: '0.5 이상이면 3차에서 둘째 배지를 묻는다.' },
        { id: 'hasKeyword', spec: { t: 'hasKeyword' }, req: 'ㅋㅋ 채팅 없애줘', role: '채팅 본문 글자 조건이 있는지', use: '0.7 이상이면 따옴표 없는 문장에서 글자 값을 고른다.',
            result: ['시험 22문장 16개에서 21개. 경계 사례를 예, 아니오 칸에 예시로 나눠 적었다. 「OO 채팅」에서 OO가 이름이 아닌 말이면 글자'],
            weak: ['"안녕 채팅 빼" 0.5에서 0.78 사이로 흔들린다', '"매니저 아닌데 ㅋㅋ 쓴 사람" 0.5. 「ㅋㅋ 쓴 사람」 예시를 넣으면 이 문장은 맞지만 "ㄹㅇ 채팅 빼"가 틀려 넣지 않았다'] },
        { id: 'hasName', spec: { t: 'hasName' }, req: '우왁굳 채팅만 보고 싶어', role: '특정 닉네임 작성자 조건이 있는지', use: '0.7 이상이면 따옴표 없는 문장에서 닉네임 값을 고른다.',
            result: ['시험 22문장 20개에서 21개. 글자 조건과 같은 꼴로 예, 아니오 칸에 예시를 적었다'],
            weak: ['Streamlabs, StreamElements 같은 봇 이름은 예시를 넣어도 못 잡고, GG, LUL 같은 트위치 채팅 말을 닉네임으로 본다. Jev가 트위치 문화를 모르는 한계'] },
        { id: 'hasChannel', spec: { t: 'hasChannel' }, req: '풍월량 방송에서는 매니저 채팅만 모아줘', role: '필터를 특정 방송 채널에서만 쓰라는지', use: '0.7 이상이면 채널 이름을 고른다. 못 고르면 만들지 않는다. 문장 전체로 한 번만 묻는다.',
            result: ['12-09 고침. "우왁굳 채팅만" 0.67에서 0.38, "리제 채팅만" 0.75에서 0.29'] },
    ] },
    { title: '값 고르기', desc: 'Jev는 값을 쓰지 않는다. 문장을 1에서 3 낱말씩 자른 묶음을 보기로 주고 고르게 한다. 따옴표가 있으면 따옴표 안 값만 쓴다.', cards: [
        { id: 'keyword', spec: { t: 'keyword' }, req: '매니저가 쓴 공지 라는 글자 있는 채팅 모아', role: '글자 조건의 값', use: '"글자 조건이 있나"가 0.7 이상일 때만 쓴다.',
            result: ['시험 9문장 5개에서 8개. "ㅋㅋ 채팅 없애줘"에서 문장 통째 대신 "ㅋㅋ", "매니저가 쓴 공지" 대신 "공지"', '보기 순서를 짧은 것부터로 바꾸는 안도 시험했지만 나아지지 않아 그대로 둠'],
            weak: ['"매니저 아닌데 ㅋㅋ 쓴 사람"에서 "매니저"를 고른다'] },
        { id: 'name', spec: { t: 'name' }, req: '우왁굳 채팅만 보고 싶어', role: '닉네임 조건의 값', use: '"닉네임 조건이 있나"가 0.7 이상일 때만 쓴다.' },
        { id: 'channelName', spec: { t: 'channelName' }, req: '나나양 채널의 후원 채팅만 모아줘.', role: '적용 채널 이름', use: '"특정 채널에서만인가"가 0.7 이상이고 따옴표 채널이 없을 때 쓴다.' },
        { id: 'quote', spec: { t: 'quote', value: '리제' }, req: '"리제" 채팅만 모아줘', role: '따옴표 안 값이 글자, 닉네임, 채널 중 무엇인지', use: '가장 높은 보기. "어느 것도 아니다"가 더 높으면 버린다. 따옴표 값마다(4개까지) 묻는다.' },
        { id: 'term', spec: { t: 'term', value: '리제' }, req: '리제 채팅만 모아보고 싶어', role: '따옴표 없는 값을 닉네임과 채널 둘 다로 골랐을 때 무엇인지', use: '닉네임(또는 글자)과 채널 중 0.2 넘게 앞선 쪽. 비슷하면 만들지 않고 값을 넣어 안내한다. 문장에 그 값이 두 번 나오면 묻지 않고 둘 다로 본다.',
            result: ['12-09 새로 넣음. 위 질문들을 다듬은 뒤로는 시험에서 불리지 않았다. 안전장치'] },
        { id: 'kind', spec: { t: 'kind' }, req: '후원 채팅만 모아줘', role: '채팅 종류 조건', use: '고른 종류를 조건으로 넣는다. 배지와 함께 고르면 3차에서 "배지와 별개로 종류도인가"를 다시 묻는다.',
            weak: ['"이모티콘만 있는 채팅 말고 다"에서 종류를 못 잡는다. 「말고 다」 설명을 넣으면 이 문장은 맞지만 "ㅋㅋ 없는 채팅만"에 엉뚱한 종류 조건이 붙어 되돌렸다'] },
        { id: 'badge', spec: { t: 'badge' }, req: '1등 채팅 모아', role: '말한 배지가 목록의 어느 것인지', use: '2차에서 묻는다. "없음"이 이겨도 버금 배지가 0.25 이상이면 그것.',
            result: ['시험 12에서 15문장, 지금 문장보다 1, 2개 더 맞음. 「1등 채팅」, 「2등」처럼 짧게 불러도 고른다. 1등, 2등, 3등을 흔히 부르는 말을 배지 설명에 넣었다', '예시에 「스트리머 채팅」을 넣었더니 "파트너 스트리머"도 스트리머로 골라 「방장」으로 바꿨다'],
            weak: ['"구독 12개월 배지"(목록에 없는 채널 구독 배지)에 "치트키 보유자 12개월"을 고른다. 치트키도 구독이라 Jev 답이 틀렸다고 보기 어렵다'] },
    ] },
    { title: '세부 판단', desc: '조건을 고른 뒤 2차에서 4차에 묻는다.', cards: [
        { id: 'badgeExcept', spec: { t: 'badge', except: '스트리머' }, req: '스트리머 채팅이랑 1등 채팅 모아', role: '첫 배지 말고 다른 배지도 말했는지', use: '고른 배지를 둘째 배지로 넣는다.',
            result: ['"「X」 배지 말고"를 "「X」 배지와 함께"로. "말고"가 부정으로 읽힐 수 있다'] },
        { id: 'pol', spec: { t: 'pol', cat: 'badge', value: '스트리머' }, req: '스트리머 채팅 말고 다 보여줘', role: '조건이 그것을 가진 쪽인지 없는 쪽인지', use: '없는 쪽 확률이 0.65 미만이면 가진 쪽으로 본다. 빼기 필터는 0.85 미만.',
            result: ['"스트리머 채팅 말고 다 보여줘" 없는 쪽 0.52에서 0.75. 모으기, 빼기를 고쳐도 여기서 가진 쪽으로 다시 뒤집히던 것', '「매니저 말고 다 모아」 예시를 빼면 "매니저 빼고 나머지 다"가 0.63으로 기준 아래로 떨어져 남겼다',
                '채팅 종류 예시를 양쪽에 넣었다("이모티콘만 있는 채팅은 제외"는 가진 쪽, "이모티콘만 있는 채팅 빼고 나머지 다"는 없는 쪽). "이모티콘만"의 "만"을 부정으로 읽어 정반대 필터(이모티콘만 있는 채팅 모으기)를 만들던 것'],
            weak: ['"리제 채팅 말고 전부 보여줘" 0.50', '빼기 문장에서 없는 쪽을 0.5 넘게 답하곤 한다("\'nightbot\' 빼" 0.67). 빼기 필터는 기준이 0.85라 결과는 맞다', '애매한 구간(0.3에서 0.7)이면 만들지 않는 장치는 "방장 채팅 모아 보기"(0.40)까지 막아 넣지 않았다'] },
        { id: 'badgeJoin', spec: { t: 'badgeJoin' }, req: '스트리머와 매니저 채팅 모아줘', role: '배지 둘을 하나라도인지 모두인지', use: '"하나라도"면 필터를 둘로 나눈다.', result: ['그대로 둠. 시험 5문장 모두 맞음'] },
        { id: 'kindAlso', spec: { t: 'kindAlso', kind: 'donation', badge: '영광의 1등' }, req: '후원 1등 채팅 모아줘', role: '"후원 1등"의 후원이 배지 설명인지 종류 조건인지', use: '0.75 미만이면 종류 조건을 뺀다.', result: ['그대로 둠. 코드 기준으로 시험 4문장 모두 맞음'] },
    ] },
];

const TIPS: [string, string][] = [
    ['글자 그대로 읽는다', '틀린 답을 보고 "내 뜻은 이거였는데"라고 설명하게 되면, 그 설명이 질문에서 빠진 문장이다. "OO 채팅은 OO가 쓴 채팅"을 넣자 닉네임 0.57이 0.94가 됐다.'],
    ['부정과 돌려 말하기에 약하다', '"A 말고 다", "A 아닌데"를 반대로 읽는다. 해석 규칙을 문장으로 적거나 두 질문으로 나눠 코드에서 합친다.'],
    ['한 질문에 한 판단', '"닉네임 조건이 있나"와 "닉네임 값"을 따로 묻는다. 값을 잘못 골라도 "있나"가 낮으면 버려진다.'],
    ['경계는 예, 아니오 칸에', '예, 아니오 질문에는 예에 해당하는 것과 아니오에 해당하는 것을 따로 적는 칸이 있다. 질문은 짧게 두고 경계 사례를 양쪽에 예시로 나눠 적었더니 글자 조건이 16개에서 21개가 됐다.'],
    ['예시는 양날이다', '「스트리머 채팅」 예시 하나가 "파트너 스트리머"를 스트리머로 끌었다. 예시를 넣으면 그 예시와 비슷한 다른 문장까지 끌려간다. 늘 전체 시험으로 확인한다.'],
    ['길이는 거의 상관없다', '63글자를 늘리면 입력 토큰이 49개 는다. 만들기 한 번(평균 약 5,900토큰)의 1% 안팎. 정확도가 오르면 넣는 쪽이 이득이다.'],
];

const ENDS: [string, string, string[]][] = [
    ['필터를 만듦', '아래 입력 칸에 채워진다. 바로 추가되지 않는다.', []],
    ['만들지 않고 이유를 띄움', 'Jev는 답했지만 그대로 만들면 틀릴 위험이 있을 때. 일부만 만들 수 있어도 만들지 않는다.', [
        '모으기인지 제외인지 알 수 없습니다. "모아줘"나 "제외" 같은 말이 필요합니다.', '배지 목록에 없는 배지입니다. 목록에 있는 배지 이름이 필요합니다.',
        '글자나 닉네임 값을 알 수 없습니다. 따옴표로 감싼 값이 필요합니다.', '적용 채널 이름을 알 수 없습니다. 따옴표로 감싼 채널 이름이 필요합니다.',
        '\'리제\' 값이 닉네임인지 채널 이름인지 알 수 없습니다.', '한 번에 만들 수 있는 필터는 4개까지입니다.', '필터 수정과 삭제는 지원하지 않습니다.',
        '필터 조건을 찾지 못했습니다. (이유를 특정하지 못했을 때)']],
    ['오류', 'Jev 호출 자체가 실패. 질문 문장과 관계없다.', ['요청에 실패했습니다.', 'API 키가 올바르지 않습니다.', '오늘 사용 횟수를 모두 사용했습니다.']],
];

const FAILS: [string, string, string, string][] = [
    ['이모티콘만 있는 채팅 말고 다', 'kind', '만들지 않음. 끝에 "보여줘"를 붙이면 매번 맞음', '이모티콘만이 아닌 채팅 모으기'],
    ['안녕 채팅 빼', 'hasKeyword', '조건을 찾지 못함(가끔 맞음). "안녕이 들어간 채팅 빼줘", "안녕이라는 채팅은 빼줘"로 다시 말하면 매번 맞음', '안녕 빼기'],
    ['매니저 아닌데 ㅋㅋ 쓴 사람', 'keyword', '매니저 아님만', '매니저 아님 + ㅋㅋ 모으기'],
    ['ㄹㅇ 채팅 빼', 'hasKeyword', '조건을 찾지 못함(가끔 맞음)', 'ㄹㅇ 빼기'],
    ['Streamlabs 채팅 빼', 'hasName', '조건을 찾지 못함', '닉네임 Streamlabs 빼기'],
    ['구독 12개월 배지 단 사람', 'badge', '치트키 보유자 12개월', '만들지 않음(목록에 없는 배지)'],
    ['ㅁㄴㅈ 채팅만, 스트리머라는 닉네임 쓰는 사람 빼', 'hasName', '실행마다 맞고 틀림. 답이 기준선(0.7, 0.5)에 걸린다', '만들지 않음, 닉네임 스트리머만'],
];

const ko = (c: string) => CHOICE_KO[c] ?? c;
/** 이름 붙은 묶음(JSON)은 "이름: 값" 줄로 펼친다. Jev에는 JSON 그대로 간다 */
const plain = (v: JevText, depth = 0): string => typeof v === 'string' ? v.replace(INTRO, '(첫 문장)')
    : Array.isArray(v) ? (v.every(x => typeof x === 'string') && depth > 0 ? v.join(', ') : v.map(x => `\n${'  '.repeat(depth)}- ${plain(x, depth + 1)}`).join(''))
    : Object.entries(v).map(([k, x]) => `${depth ? `\n${'  '.repeat(depth)}` : '\n'}${k}: ${plain(x, depth + 1)}`).join('').replace(/^\n/, '');
const textOf = (q: JevQuestion) => typeof q.instructions === 'string' ? q.instructions.replace(`${INTRO} `, '') : plain(q.instructions);
const critOf = (q: JevQuestion) => {
    const e = Object.entries(q.criteria ?? {});
    const shown = e.length > 12 ? [...e.slice(0, 6), ['', `… 외 ${e.length - 7}개`] as const, e[e.length - 1]] : e;
    return shown.map(([k, v]) => `<li>${k === 'true' ? '<b>예</b> ' : k === 'false' ? '<b>아니오</b> ' : ''}${esc(plain(v as JevText)).replace(/\n/g, '<br>')}</li>`).join('');
};
const same = (a: JevQuestion, b: JevQuestion) => JSON.stringify(a) === JSON.stringify(b);

function cardHtml(c: Card) {
    const q = buildQuestion(c.spec, ctx(c.req));
    let before: JevQuestion | undefined;
    try { before = old.buildQuestion(c.spec, ctx(c.req)); } catch { before = undefined; }
    const changed = before && !same(before, q);
    const status = changed ? 'changed' : c.weak?.length ? 'weak' : '';
    const crit = critOf(q);
    const beforeCrit = changed && before && JSON.stringify(before.criteria) !== JSON.stringify(q.criteria) ? critOf(before) : '';
    return `<section class="card ${status}" id="${c.id}">
<header><h3>${esc(NAMES[c.id])}</h3><span class="tag">${q.type === 'noul' ? '0에서 1 확률' : '보기 중 하나'}</span>${changed ? '<span class="tag green">이번에 고침</span>' : ''}${c.weak?.length ? '<span class="tag red">남은 약점</span>' : ''}</header>
<p class="role">${esc(c.role)}</p>
${changed ? `<div class="label">고치기 전</div><div class="prompt old">${esc(textOf(before!))}</div>${beforeCrit ? `<ul class="crit old">${beforeCrit}</ul>` : ''}<div class="label">지금</div>` : '<div class="label">질문 문장</div>'}
<div class="prompt">${esc(textOf(q))}</div>
${crit ? `<div class="label">${q.type === 'noul' ? '예, 아니오 칸' : '보기'}</div><ul class="crit">${crit}</ul>` : ''}
<div class="label">답을 쓰는 법</div><p class="use">${esc(c.use)}</p>
<p class="ex">예문: ${esc(c.req)}</p>
${c.result?.length ? `<div class="label">시험 결과</div><ul class="notes good">${c.result.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
${c.weak?.length ? `<div class="label">남은 약점</div><ul class="notes bad">${c.weak.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
</section>`;
}

async function walkthrough(): Promise<string> {
    if (!KEY) return '<p class="desc">TYPESAFE_API_KEY 없이 만든 판이라 비어 있다.</p>';
    const badges: BadgeInterface[] = data.groups.flatMap(g => g.badges.map(b => ({ id: b.imageUrl, channel: g.title, badgeName: b.name, note: b.condition ?? '', filterType: 'include', badgeSetId: '', badgeImage: { badge_img_url_1x: b.imageUrl, badge_img_url_2x: b.imageUrl, badge_img_url_4x: b.imageUrl } })));
    const out: string[] = [];
    for (const text of ['매니저 채팅만 모아줘', '스트리머 채팅 말고 다 보여줘']) {
        const input: PlanInput = { request: text, platform: 'chzzk', badges, kinds: ['donation', 'subscription', 'emote_only'], tabs: [{ id: 'default', name: '' }], defaultTabName: '기본' };
        const steps: { specs: Record<string, QuestionSpec>; answers: Record<string, { noul?: number; choice?: string; probabilities?: Record<string, number> }> }[] = [];
        const plan = await planRequest(input, async (specs, request) => {
            const r = await fetch('https://api.typesafe.ai/v1/systemone', { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'jev-latest', state: { request }, questions: buildQuestions(specs, { ...contextOf(input), request }) }) });
            const j = await r.json();
            steps.push({ specs, answers: j.answers });
            return j.answers;
        });
        const fmt = (a: (typeof steps)[number]['answers'][string]) => {
            if (a.noul !== undefined) return `<span class="p ${a.noul >= 0.7 ? 'hi' : a.noul >= 0.5 ? 'mid' : 'lo'}">${a.noul.toFixed(2)}</span>`;
            const top = Object.entries(a.probabilities ?? {}).sort((x, y) => y[1] - x[1]).slice(0, 3);
            return top.map(([k, v], i) => `<span class="${i ? 'alt' : 'pick'}">${esc(ko(k))} ${v.toFixed(2)}</span>`).join(' ');
        };
        const result = plan.drafts.map(d => `${d.type === 'exclude' ? '빼기' : '모으기'}: ${d.rows.map(r => `${r.category === 'badge' ? r.badgeName : r.value}${r.type === 'exclude' ? ' 아님' : ''}`).join(' + ')}`).join(', ') || `만들지 않음 (${plan.hints.join(', ') || '조건 없음'})`;
        out.push(`<div class="walk"><div class="walk-q">"${esc(text)}"</div>${steps.map((s, i) => `<div class="step"><div class="step-h">${i + 1}번째 호출 <span>질문 ${Object.keys(s.specs).length}개를 한 번에</span></div><table class="ans">${Object.entries(s.specs).map(([k, sp]) => `<tr><th>${esc(sp.t === 'badge' && sp.except ? NAMES.badgeExcept : NAMES[sp.t] ?? sp.t)}${sp.t === 'pol' ? ` (${esc(ko(sp.value))})` : ''}</th><td>${fmt(s.answers[k])}</td></tr>`).join('')}</table></div>`).join('')}<div class="decide">결과: ${esc(result)}</div></div>`);
    }
    return out.join('');
}

const evalScore = [['tuned', '다듬은 예문', 31, 31, 28], ['holdout', '다듬을 때 안 본 예문', 12, 12, 12], ['more', '여러 필터, 종류', 11, 11, 10], ['odd', '엉뚱한 입력', 53, 58, 53], ['fresh', '새 예문', 54, 57, 47]] as const;

const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jev 질문 다듬기</title>
<style>
:root { --bg:#fafaf7; --card:#fff; --ink:#1d1d1b; --mute:#6b6b66; --line:#e4e3dc; --soft:#f3f2ec; --yellow:#fff6c7; --red:#b4410f; --red-soft:#fdeee6; --green:#15803d; --green-soft:#e7f6ec; }
@media (prefers-color-scheme: dark) { :root { --bg:#161615; --card:#1f1f1d; --ink:#ececea; --mute:#a3a39d; --line:#34342f; --soft:#2a2a27; --yellow:#3a3315; --red:#fb923c; --red-soft:#3a2417; --green:#4ade80; --green-soft:#16301f; } }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.7 "Pretendard","Noto Sans KR",system-ui,sans-serif; }
main { max-width:900px; margin:0 auto; padding:32px 16px 80px; }
h1 { font-size:26px; margin:0 0 6px; } h2 { font-size:20px; margin:52px 0 6px; } h3 { font-size:17px; margin:0; }
.desc { color:var(--mute); margin:4px 0 14px; } .sub { color:var(--mute); margin:0; }
.box { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px 16px; }
.common { background:var(--soft); border-radius:8px; padding:8px 12px; margin-top:10px; font-size:14px; }
.tips { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:8px; } .tips .box b { display:block; margin-bottom:2px; } .tips .box p { margin:0; font-size:14px; color:var(--mute); }
.walk { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px 16px; margin:10px 0; }
.walk-q { font-size:17px; font-weight:600; margin-bottom:8px; }
.step { border-top:1px solid var(--line); padding:10px 0 4px; } .step-h { font-weight:600; font-size:14px; } .step-h span { font-weight:normal; color:var(--mute); margin-left:6px; }
table.ans { border-collapse:collapse; margin:6px 0; font-size:14px; width:100%; }
.ans th { text-align:left; font-weight:normal; color:var(--mute); padding:2px 14px 2px 0; width:200px; vertical-align:top; } .ans td { padding:2px 0; }
.p { font-variant-numeric:tabular-nums; padding:0 6px; border-radius:4px; } .p.hi { background:var(--green-soft); color:var(--green); } .p.mid { background:var(--yellow); } .p.lo { color:var(--mute); }
.pick { font-weight:600; } .alt { color:var(--mute); font-size:13px; margin-left:6px; }
.decide { font-size:14px; background:var(--soft); border-radius:6px; padding:6px 10px; margin:8px 0 2px; font-weight:600; }
.card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px 18px; margin:12px 0; scroll-margin-top:16px; }
.card.changed { border-left:2px solid var(--green); } .card.weak { border-left:2px solid var(--red); }
.card header { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.tag { font-size:12px; color:var(--mute); border:1px solid var(--line); border-radius:999px; padding:0 8px; }
.tag.green { color:var(--green); background:var(--green-soft); border-color:transparent; } .tag.red { color:var(--red); background:var(--red-soft); border-color:transparent; }
.role { margin:4px 0 10px; color:var(--mute); } .label { font-size:12px; color:var(--mute); margin:12px 0 4px; }
.prompt { background:var(--yellow); border-radius:8px; padding:12px 14px; font-size:16px; line-height:1.75; word-break:keep-all; overflow-wrap:anywhere; white-space:pre-wrap; }
.prompt.old { background:var(--soft); color:var(--mute); font-size:14.5px; }
ul.crit { margin:0; padding-left:20px; font-size:14px; } ul.crit li { margin:1px 0; } ul.crit.old { color:var(--mute); margin-top:6px; }
.use { margin:0; font-size:14.5px; } .ex { margin:8px 0 0; font-size:13.5px; color:var(--mute); }
ul.notes { margin:0; padding-left:20px; font-size:14px; } ul.notes.bad li::marker { color:var(--red); } ul.notes.good li::marker { color:var(--green); }
.ends { display:grid; gap:8px; } .ends .box b { display:block; margin-bottom:2px; } .ends ul { margin:6px 0 0; padding-left:20px; font-size:14px; } .ends p { margin:0; font-size:14px; color:var(--mute); }
table.t { width:100%; border-collapse:collapse; background:var(--card); border:1px solid var(--line); font-size:14px; }
.t th, .t td { padding:7px 10px; border-bottom:1px solid var(--line); text-align:left; vertical-align:top; } .t th { font-weight:600; background:var(--soft); } .t td.n { font-variant-numeric:tabular-nums; white-space:nowrap; }
a { color:inherit; } @media (max-width:600px) { .ans th { width:auto; } }
</style></head><body><main>
<h1>Jev 질문 다듬기</h1>
<p class="sub">AI로 만들기가 Jev에 보내는 질문 문장 전체. 질문 문장은 코드(questions.ts)로 만들고, 고치기 전 문장은 git ${esc(REV)} 판으로 만든다. scripts/jev/question-page.ts로 다시 만든다.</p>

<h2>읽는 법</h2>
<div class="box">Jev는 글을 쓰지 않는다. 질문 하나에 <b>0에서 1 사이 확률</b>이나 <b>보기 중 하나</b>로만 답한다. 필터는 확장 코드가 이 답들을 조합해 만든다. 다듬을 수 있는 것은 <b>질문 문장, 보기 설명, 예, 아니오 칸</b>이고, 답을 어떻게 쓸지(기준값)는 코드가 정한다. 같은 차수의 질문은 한 호출에 묶어 보내고, 앞 답을 봐야 다음 질문을 만들 수 있을 때만 호출을 더 한다(문장 하나에 평균 2.7번).
<div class="common">모든 질문 앞에 붙는 첫 문장(아래에서는 생략): <i>${esc(INTRO)}</i> Jev는 이 문장과 함께 사용자 문장을 받는다.</div></div>

<h2>질문 쓰는 요령</h2>
<p class="desc">TypeSafe 문서(질문 유형, 모델의 약점)와 이번 시험에서 확인한 것.</p>
<div class="tips">${TIPS.map(([t, d]) => `<div class="box"><b>${esc(t)}</b><p>${esc(d)}</p></div>`).join('')}</div>

<h2>정확도 시험(eval)</h2>
<table class="t"><tr><th>묶음</th><th>설명</th><th>지금</th><th>12-09 다듬기 전</th></tr>
${evalScore.map(([k, d, a, n, b]) => `<tr><td>${k}</td><td>${d}</td><td class="n">${a} / ${n}</td><td class="n">${b} / ${n - (k === 'fresh' ? 5 : 0)}</td></tr>`).join('')}
<tr><td></td><td><b>합계</b></td><td class="n"><b>161 / 169 (95%)</b></td><td class="n">150 / 164 (91%)</td></tr></table>
<p class="desc" style="margin-top:8px">같은 예문도 실행마다 답이 조금씩 달라 1, 2개는 오르내린다. 지금 점수는 두 번 연속 같았다. 만들기 한 번의 입력 토큰은 평균 5,300에서 5,900으로 늘었다(약 11%, 하루 공용 한도로 만들 수 있는 횟수가 그만큼 준다).</p>

<h2>문장 하나를 따라가기</h2>
<p class="desc">실제 Jev에 보낸 기록. 초록은 0.7 이상.</p>
${await walkthrough()}

${CARDS.map(g => `<h2>${esc(g.title)}</h2><p class="desc">${esc(g.desc)}</p>${g.cards.map(cardHtml).join('')}`).join('')}

<h2>남은 실패</h2>
<table class="t"><tr><th>문장</th><th>원인 질문</th><th>지금 결과</th><th>기대</th></tr>
${FAILS.map(([t, q, g, e]) => `<tr><td>${esc(t)}</td><td><a href="#${q}">${esc(NAMES[q])}</a></td><td>${esc(g)}</td><td>${esc(e)}</td></tr>`).join('')}</table>

<p class="desc" style="margin-top:8px">"매", "ㅋ"처럼 값만 입력하면 글자 조건 질문을 넓힌 뒤로 그 글자 필터를 만들었다. 질문이 아니라 코드에서 막는다: 글자나 닉네임 값이 입력 전체와 같으면 모으거나 빼라는 말이 없으니 만들지 않는다.</p>

<h2>끝나는 방식</h2>
<div class="ends">${ENDS.map(([t, d, list]) => `<div class="box"><b>${t}</b><p>${esc(d)}</p>${list.length ? `<ul>${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>
</main></body></html>`;
writeFileSync(OUT, html);
console.log(OUT);
