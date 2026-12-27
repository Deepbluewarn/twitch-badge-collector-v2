/** "1만원 이상 후원" 문장 시험(notes #73). TYPESAFE_API_KEY=... 또는 RELAY=<중계 주소> npx tsx scripts/jev/amount-eval.ts */
import { jev, badges, type Step } from './eval-core';
import { planRequest, type PlanInput } from '../../src/filter/jev/plan';
const T: [string, string, string?][] = [
 ['1만원 이상 후원만 모아줘', 'include|+donation>=10000'],
 ['10,000원 이상 후원 채팅만 보고 싶어', 'include|+donation>=10000'],
 ['만원 이상 후원한 채팅 모아', 'include|+donation>=10000'],
 ['5천원 이상만 모아줘', 'include|+donation>=5000'],
 ['1000원 이하 후원은 빼줘', 'exclude|+donation,-donation>=1001'],
 ['천원 미만 후원 안 보이게', 'exclude|+donation,-donation>=1000'],
 ['1만 치즈 넘는 후원 모아줘', 'include|+donation>=10001'],
 ['매니저 채팅 모으고 1만원 이상 후원도 모아줘', 'include|+채널 관리자;include|+donation>=10000'],
 ["1만원 이상 후원 중에 '노래' 들어간 채팅만", 'include|+노래,+donation>=10000'],
 ['후원 채팅만 모아줘', 'include|+donation'],
 ['100비트 이상만 모아줘', 'include|+bits>=100', 'twitch'],
 ["'1만원 이상' 들어간 채팅 빼", 'exclude|+1만원 이상'],
];
const one = async ([text, want, p]: [string, string, string?]) => {
  const tw = p === 'twitch', log: Step[] = [];
  const input: PlanInput = { request: text, platform: tw ? 'twitch' : 'chzzk', badges: tw ? [] : badges, kinds: tw ? ['bits', 'subscription', 'emote_only'] : ['donation', 'subscription', 'emote_only'], tabs: [{ id: 'default', name: '' }], defaultTabName: '기본' };
  try { const r = await planRequest(input, (s, q) => jev(s, q, input, log));
    const got = r.drafts.map(d => `${d.type}|${d.rows.map(x => `${x.type === 'exclude' ? '-' : '+'}${x.category === 'badge' ? (x.badgeName ?? '').split(': ').pop() : x.value}${x.min ? `>=${x.min}` : ''}`).join()}`).join(';');
    return `${got === want ? 'OK ' : 'NG '} ${text} → ${got || '(없음)'} ${r.hints.join()}${got === want ? '' : `  기대 ${want}  ${JSON.stringify(log[0]?.answers.action)} kw ${log[0]?.answers.hasKeyword?.noul}`}`;
  } catch (e) { return `ERR ${text} ${String(e).slice(0, 150)}`; }
};
(async () => { for (let i = 0; i < T.length; i += 4) (await Promise.all(T.slice(i, i + 4).map(one))).forEach(x => console.log(x)); })();
