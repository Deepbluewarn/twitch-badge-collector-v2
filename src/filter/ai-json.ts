/**
 * AI에게 필터를 부탁하는 길(#53 영역 5). 사용자가 프롬프트를 복사해 GPT 같은 AI에 붙여 넣고,
 * 받은 JSON을 다시 붙여 넣으면 새 필터 추가 화면을 채운다. AI는 입력을 덜어 줄 뿐이라
 * 채운 내용은 사용자가 보고 고친 뒤 추가한다.
 *
 * 배지는 이름이 길고 겹쳐 번호(b1, b2 …)로 주고받는다. 번호 대신 배지 이름을 그대로 돌려줘도 받는다.
 */
import { nanoid } from 'nanoid';
import type { BadgeInterface } from '@/interfaces/chat';
import type { AtomicFilterElement, ChatKind, CompositeFilterElement, FilterType } from '@/interfaces/filter';
import { badgeCondition } from './badge';
import { isValidMin } from './kind-min';
import type { CollectTab } from './tabs';

type Platform = CompositeFilterElement['platform'];

/** 새 필터 추가 화면에 채울 필터 하나 */
export interface FilterDraft {
    type: FilterType;
    rows: AtomicFilterElement[];
    note?: string;
    /** 지금 있는 탭 중 AI가 고른 것. 없으면 화면에서 고른 탭 */
    tabId?: string;
}

export interface AiContext {
    platform: Platform;
    badges: BadgeInterface[];
    kinds: ChatKind[];
    tabs: CollectTab[];
    /** 이름 없는 첫 탭을 프롬프트에 적을 이름 */
    defaultTabName: string;
}

const badgeLabel = (b: BadgeInterface) => b.channel ? `${b.channel}: ${b.badgeName}` : b.badgeName;
const tabLabel = (tab: CollectTab, ctx: AiContext) => tab.name || ctx.defaultTabName;

type Lang = 'ko' | 'en';

const TEXT: Record<Lang, {
    ask: (platform: Platform) => string; tabName: string; note: string; rules: string; ruleLines: string[];
    types: (list: string) => string; tabRule: (names: string) => string; kinds: string; kind: Record<ChatKind, string>; min: (units: string) => string; minUnit: Partial<Record<ChatKind, string>>; badges: string; end: string;
}> = {
    ko: {
        ask: p => `${p === 'chzzk' ? '치지직' : '트위치'} 채팅 필터를 만들어 주세요. 설명 없이 아래 모양의 JSON으로만 답해 주세요.`,
        tabName: '탭 이름', note: '메모', rules: '규칙',
        ruleLines: [
            'action: include는 조건에 맞는 채팅을 수집하고, exclude는 조건에 맞는 채팅을 수집하지 않습니다.',
            '한 필터의 conditions는 모두 만족해야 합니다. "A 또는 B"는 필터를 두 개로 나눕니다.',
            'match가 false이면 그 조건에 맞지 않는 채팅입니다. 생략 시 true입니다.',
            'nickname은 닉네임 전체, keyword는 채팅 내용에 포함된 키워드입니다.',
            'note는 필터를 알아보기 위한 짧은 메모입니다. 없으면 생략합니다.',
        ],
        types: list => `type은 ${list} 중 하나입니다.`,
        tabRule: names => `tab은 필터를 넣을 수집 창 탭입니다. 생략 시 현재 선택한 탭에 추가합니다. 탭 목록: ${names}`,
        kinds: 'chat_kind의 value',
        kind: { donation: '후원 채팅', subscription: '구독 알림 채팅(구독, 구독 선물)', subscriber: '구독자가 쓴 채팅', bits: '비트 응원 채팅', emote_only: '이모티콘만 있는 채팅' },
        min: units => `chat_kind에는 min을 붙일 수 있습니다. 그 수 이상인 채팅입니다(${units}). 예: { "type": "chat_kind", "value": "subscriber", "min": 12 }`,
        minUnit: { donation: '금액(원)', subscriber: '누적 구독 개월 수', bits: '비트 수' },
        badges: 'badge의 value (번호를 사용합니다. 목록에 없는 배지는 사용하지 않습니다)',
        end: '만들 필터: ',
    },
    en: {
        ask: p => `Create ${p === 'chzzk' ? 'CHZZK' : 'Twitch'} chat filters. Reply only with JSON in the shape below, without explanation.`,
        tabName: 'tab name', note: 'note', rules: 'Rules',
        ruleLines: [
            'action: include collects chats that match the conditions, exclude keeps them out.',
            'All conditions of one filter must match. "A or B" becomes two filters.',
            'match: false means chats that do not match that condition. Omitted means true.',
            'nickname is the whole nickname, keyword is text contained in the chat message.',
            'note is a short memo to recognize the filter. Omit it if there is none.',
        ],
        types: list => `type is one of ${list}.`,
        tabRule: names => `tab is the collection window tab for the filter. Omitted means the currently selected tab. Tabs: ${names}`,
        kinds: 'Values of chat_kind',
        kind: { donation: 'donation chats', subscription: 'subscription alerts (subscriptions and gifts)', subscriber: 'chats written by subscribers', bits: 'Bits cheers', emote_only: 'chats with only emotes' },
        min: units => `chat_kind may have min, which matches that number or more (${units}). Example: { "type": "chat_kind", "value": "subscriber", "min": 12 }`,
        minUnit: { donation: 'amount in KRW', subscriber: 'total subscribed months', bits: 'number of Bits' },
        badges: 'Values of badge (use the number; do not use badges that are not listed)',
        end: 'Filters to create: ',
    },
};

/** AI에 붙여 넣을 프롬프트. 끝에 사용자가 만들 필터를 이어 쓴다 */
export function buildAiPrompt(ctx: AiContext, lang: Lang = 'ko'): string {
    const x = TEXT[lang];
    const tabs = ctx.tabs.length > 1;
    // 트위치는 배지 목록을 받을 곳이 없어 배지 조건을 빼고 묻는다
    const badges = ctx.badges.length > 0;
    const types = [...(badges ? ['badge'] : []), 'nickname', 'keyword', 'chat_kind'];
    const minUnits = ctx.kinds.flatMap(k => x.minUnit[k] ? [`${k}: ${x.minUnit[k]}`] : []).join(', ');
    return [
        x.ask(ctx.platform),
        '{',
        '  "filters": [',
        '    {',
        '      "action": "include",',
        ...(tabs ? [`      "tab": "${x.tabName}",`] : []),
        `      "note": "${x.note}",`,
        '      "conditions": [',
        badges ? '        { "type": "badge", "value": "b1", "match": true }' : '        { "type": "keyword", "value": "...", "match": true }',
        '      ]',
        '    }',
        '  ]',
        '}',
        '',
        x.rules,
        ...x.ruleLines.map(l => `- ${l}`),
        `- ${x.types(types.join(', '))}`,
        ...(minUnits ? [`- ${x.min(minUnits)}`] : []),
        ...(tabs ? [`- ${x.tabRule(ctx.tabs.map(t => tabLabel(t, ctx)).join(', '))}`] : []),
        '',
        x.kinds,
        ...ctx.kinds.map(k => `- ${k}: ${x.kind[k]}`),
        ...(badges ? ['', x.badges, ...ctx.badges.map((b, i) => `- b${i + 1}: ${badgeLabel(b)}`)] : []),
        '',
        x.end,
    ].join('\n');
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => typeof v === 'string' ? v.trim() : '';

function findBadge(value: string, ctx: AiContext): BadgeInterface | undefined {
    const m = /^b(\d+)$/i.exec(value);
    if (m) return ctx.badges[Number(m[1]) - 1];
    // 번호 대신 이름을 준 경우. "역할: 스트리머"와 "스트리머" 둘 다
    return ctx.badges.find(b => badgeLabel(b) === value) ?? ctx.badges.find(b => b.badgeName === value);
}

function toCondition(c: unknown, ctx: AiContext): AtomicFilterElement | null {
    if (!isObject(c)) return null;
    const type: FilterType = c.match === false ? 'exclude' : 'include';
    const value = str(c.value);
    if (!value) return null;
    switch (str(c.type)) {
        case 'badge': {
            const b = findBadge(value, ctx);
            return b ? { ...badgeCondition(b, ctx.platform), type } : null;
        }
        case 'chat_kind': {
            if (!ctx.kinds.includes(value as ChatKind)) return null;
            if (c.min === undefined || c.min === null) return { id: nanoid(), category: 'kind', type, value };
            // 틀린 수를 떼고 받으면 더 넓은 조건이 된다. 조건째 버린다
            const min = String(c.min);
            return isValidMin(value, min) ? { id: nanoid(), category: 'kind', type, value, min } : null;
        }
        case 'nickname':
            return { id: nanoid(), category: 'name', type, value };
        case 'keyword':
            return { id: nanoid(), category: 'keyword', type, value };
        default:
            return null;
    }
}

export type AiParseResult =
    | { ok: true; drafts: FilterDraft[]; skipped: number }
    | { ok: false };

/**
 * AI가 준 답에서 필터를 읽는다. 앞뒤 설명이나 코드 블록이 붙어도 가장 바깥 { }만 본다.
 * 모르는 조건은 버리고 센다. 조건이 하나도 남지 않은 필터도 버린다.
 */
export function parseAiJson(text: string, ctx: AiContext): AiParseResult {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end < start) return { ok: false };
    let raw: unknown;
    try { raw = JSON.parse(text.slice(start, end + 1)); } catch { return { ok: false }; }
    if (!isObject(raw) || !Array.isArray(raw.filters)) return { ok: false };
    let skipped = 0;
    const drafts: FilterDraft[] = [];
    for (const f of raw.filters) {
        if (!isObject(f) || !Array.isArray(f.conditions)) { skipped++; continue; }
        const rows: AtomicFilterElement[] = [];
        for (const c of f.conditions) {
            const row = toCondition(c, ctx);
            if (row) rows.push(row); else skipped++;
        }
        if (!rows.length) continue;
        const tabName = str(f.tab);
        const tab = tabName ? ctx.tabs.find(t => tabLabel(t, ctx) === tabName) : undefined;
        const note = str(f.note);
        drafts.push({
            type: str(f.action) === 'exclude' ? 'exclude' : 'include',
            rows,
            ...(note ? { note } : {}),
            ...(tab ? { tabId: tab.id } : {}),
        });
    }
    return drafts.length ? { ok: true, drafts, skipped } : { ok: false };
}
