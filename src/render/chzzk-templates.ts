import type { ChzzkChatKind } from "./chzzk-chat-view";

/**
 * 치지직 채팅 템플릿 본문 — 기본 템플릿과, 설정 페이지의 "모양" 선택지가 만드는 템플릿.
 *
 * 모양(TemplateLook)을 고르면 네 종류 템플릿을 한 번에 만든다. 저장소엔 결과 문자열만
 * 들어간다 — 모양은 저장하지 않고 detectLook으로 문자열에서 거꾸로 알아낸다. 그래서 사용자가
 * 직접 고친 템플릿과 모양 선택이 서로 다른 값을 갖는 일이 없다.
 */

export type ChzzkTemplates = Record<ChzzkChatKind, string>;

export interface TemplateLook {
    /** 일반 채팅 배치. 후원·구독·선물 카드는 배치와 상관없이 같다. */
    layout: 'inline' | 'stacked' | 'bubble';
    badges: boolean;
    size: 'normal' | 'large';
    /** 일반 채팅의 조각 순서. 없으면 기본 순서(시각, 배지, 닉네임, 본문)다 */
    arrange?: Arrange;
}

/** 일반 채팅을 이루는 조각. 인증 마크는 닉네임에 붙어 다닌다 */
export const PIECES = ['time', 'badge', 'nick', 'text'] as const;
export type Piece = typeof PIECES[number];
/**
 * seq에서 본문 앞의 조각은 본문 앞(두 줄, 말풍선 배치면 윗줄), 뒤의 조각은 본문 뒤(아랫줄)에 온다.
 * 정해진 조각만 늘어놓으므로 어떤 순서든 올바른 HTML이 나온다.
 */
export interface Arrange { seq: readonly Piece[]; colon: boolean }
export const DEFAULT_ARRANGE: Arrange = { seq: PIECES, colon: false };

/** 24가지 순서. 공유 코드가 번호로 담으므로 차례를 바꾸지 않는다 */
export const SEQS: readonly (readonly Piece[])[] = PIECES.flatMap(a => PIECES.filter(b => b !== a).flatMap(b =>
    PIECES.filter(c => c !== a && c !== b).map(c => [a, b, c, PIECES.find(d => d !== a && d !== b && d !== c)!])));

export const arrangeOf = (look: Pick<TemplateLook, 'arrange'>) => look.arrange ?? DEFAULT_ARRANGE;

/** 기본 순서면 arrange를 비운다. 같은 모양이 두 가지로 적히지 않게 */
export function withArrange<T extends Pick<TemplateLook, 'arrange'>>(look: T, arrange: Arrange): T {
    const { arrange: _, ...rest } = look;
    return (arrange.colon || arrange.seq.join() !== PIECES.join() ? { ...rest, arrange } : rest) as T;
}

/** 조각을 다른 조각의 앞이나 뒤로 옮긴다. to가 없으면 맨 앞이나 맨 뒤 */
export function movePiece(a: Arrange, piece: Piece, side: 'before' | 'after', to?: Piece): Arrange {
    if (piece === to) return a;
    const seq = a.seq.filter(p => p !== piece);
    const at = to ? seq.indexOf(to) + (side === 'after' ? 1 : 0) : side === 'before' ? 0 : seq.length;
    return { ...a, seq: [...seq.slice(0, at), piece, ...seq.slice(at)] };
}

export const LOOK_LAYOUTS = ['inline', 'stacked', 'bubble'] as const;
export const LOOK_SIZES = ['normal', 'large'] as const;
export const DEFAULT_LOOK: TemplateLook = { layout: 'inline', badges: true, size: 'normal' };

const indent = (s: string) => s.split('\n').map(l => `    ${l}`).join('\n');

/** 본문이 아닌 조각들의 HTML */
/** moved: 순서를 바꾼 모양의 조각에 붙인다. 간격 CSS가 사용자가 직접 고친 HTML에는 걸리지 않게 */
function pieces(seq: readonly Piece[], badges: boolean, colon = false, moved = false) {
    const m = moved ? ' tbc-chat-moved' : '';
    const html: Record<Piece, string> = {
        time: `<span class="tbcv2-chat-time${m}">{{time}}</span>`,
        badge: badges ? `{{#badges}}
    <img class="tbc-chat-badge${m}" src="{{url}}" alt="">
{{/badges}}` : '',
        nick: `<span class="tbc-chat-nick tbc-chat-nick--{{nickEffect}}${m}" style="{{nickStyle}}">{{nickname}}</span>
{{#verifiedIconUrl}}
    <img class="tbc-chat-verified" src="{{verifiedIconUrl}}" alt="">
{{/verifiedIconUrl}}${colon ? '\n<span class="tbc-chat-colon">:</span>' : ''}`,
        text: '',
    };
    return seq.map(p => html[p]).filter(Boolean).join('\n');
}

/** 이름 앞 공통 부분: 시각, 배지, 닉네임, 인증 마크. 카드는 늘 이 순서다 */
const head = (badges: boolean) => pieces(PIECES, badges);

function chat(badges: boolean, layout: TemplateLook['layout'], { seq, colon }: Arrange) {
    const at = seq.indexOf('text');
    const moved = seq.join() !== PIECES.join();
    const row = (part: readonly Piece[]) => {
        const h = pieces(part, badges, colon, moved);
        return !h ? '' : layout === 'inline' ? h : `<div class="tbc-chat-line">\n${indent(h)}\n</div>`;
    };
    const text = layout === 'inline' ? '<span class="tbc-chat-text">{{{messageHtml}}}</span>'
        : `<div class="${layout === 'bubble' ? 'tbc-chat-bubble' : 'tbc-chat-text'}">{{{messageHtml}}}</div>`;
    return [row(seq.slice(0, at)), text, row(seq.slice(at + 1))].filter(Boolean).join('\n') + '\n';
}

/**
 * 후원 카드. 미션 참여(진행 중인 미션에 치즈를 보탬)는 host처럼 "○○님이 / 미션 이름 미션에 / 금액 추가했습니다."
 * 미션 이름은 본문으로 온다. 파티 후원은 같은 모양으로 "○○님이 / 파티 이름 파티에 / 금액 후원했습니다."에
 * 메시지가 있으면 따옴표로 한 줄 더. 나머지 후원은 plainDonation.
 */
function donation(h: string, plain = plainDonation) {
    return `{{#donation.participation}}
${indent(participationRows(h))}
{{/donation.participation}}
{{#donation.party}}
    <div class="tbc-chat-event-head">
${indent(indent(h))}
        <span class="tbc-chat-particle">님이</span>
    </div>
    <div class="tbc-chat-text tbc-chat-row">
        <em class="tbc-chat-mission-name">{{donation.partyName}}</em>
        <span class="tbc-chat-particle">파티에</span>
    </div>
    <div class="tbc-chat-text tbc-chat-row">
        {{#donation.amount}}
            <strong class="tbc-chat-money">{{donation.amountNumber}}</strong>
        {{/donation.amount}}
        후원했습니다.
    </div>
    {{#hasMessage}}
        <div class="tbc-chat-text tbc-chat-row">"{{{messageHtml}}}"</div>
    {{/hasMessage}}
{{/donation.party}}
{{^donation.participation}}
    {{^donation.party}}
${indent(indent(plain(h).trimEnd()))}
    {{/donation.party}}
{{/donation.participation}}
`;
}

/** 미션 참여 카드의 세 줄. */
function participationRows(h: string) {
    return `<div class="tbc-chat-event-head">
${indent(h)}
    <span class="tbc-chat-particle">님이</span>
</div>
<div class="tbc-chat-text tbc-chat-row">
    <em class="tbc-chat-mission-name">{{{messageHtml}}}</em>
    <span class="tbc-chat-particle">미션에</span>
</div>
<div class="tbc-chat-text tbc-chat-row">
    {{#donation.amount}}
        <strong class="tbc-chat-money">{{donation.amountNumber}}</strong>추가했습니다.
    {{/donation.amount}}
    {{^donation.amount}}
        상금을 추가했습니다.
    {{/donation.amount}}
</div>`;
}

/**
 * 후원 카드 — host처럼 이름 줄, 본문, 맨 아래 금액 순서. 연속 후원이면 맨 아래 줄 오른쪽에 "연속후원 N일".
 * 영상 후원은 host가 채팅창에 그리지 않아, 원본에 없는 까닭을 알 수 있게 금액 옆에 적는다(본문은 영상 제목, 주소는 오지 않는다).
 * 금액도 연속 후원도 영상 표시도 없으면 맨 아래 줄을 뺀다.
 */
function plainDonation(h: string) {
    return `<div class="tbc-chat-event-head">
${indent(h)}
</div>
{{#donation.missionText}}
    <div class="tbc-chat-mission">{{donation.missionText}}</div>
{{/donation.missionText}}
{{#hasMessage}}
    <div class="tbc-chat-text">{{{messageHtml}}}</div>
{{/hasMessage}}
{{#donation.amount}}
    <div class="tbc-chat-event-foot">
        <strong class="tbc-chat-amount tbc-chat-cheese">{{donation.amountNumber}}</strong>
        {{#donation.video}}
            <span class="tbc-chat-video">영상 후원</span>
        {{/donation.video}}
        {{#donation.streakDays}}
            <span class="tbc-chat-streak">연속후원 {{donation.streakDays}}일</span>
        {{/donation.streakDays}}
    </div>
{{/donation.amount}}
{{^donation.amount}}
    {{#donation.video}}
        <div class="tbc-chat-event-foot">
            <span class="tbc-chat-video">영상 후원</span>
            {{#donation.streakDays}}
                <span class="tbc-chat-streak">연속후원 {{donation.streakDays}}일</span>
            {{/donation.streakDays}}
        </div>
    {{/donation.video}}
    {{^donation.video}}
        {{#donation.streakDays}}
            <div class="tbc-chat-event-foot">
                <span class="tbc-chat-streak">연속후원 {{donation.streakDays}}일</span>
            </div>
        {{/donation.streakDays}}
    {{/donation.video}}
{{/donation.amount}}
`;
}

/** v2.33.0 ~ v2.36.0의 후원 카드 (영상 후원 표시가 없다). 저장된 모양을 알아보고 옮기는 데만 쓴다. */
function plainDonationV236(h: string) {
    return `<div class="tbc-chat-event-head">
${indent(h)}
</div>
{{#donation.missionText}}
    <div class="tbc-chat-mission">{{donation.missionText}}</div>
{{/donation.missionText}}
{{#hasMessage}}
    <div class="tbc-chat-text">{{{messageHtml}}}</div>
{{/hasMessage}}
{{#donation.amount}}
    <div class="tbc-chat-event-foot">
        <strong class="tbc-chat-amount tbc-chat-cheese">{{donation.amountNumber}}</strong>
        {{#donation.streakDays}}
            <span class="tbc-chat-streak">연속후원 {{donation.streakDays}}일</span>
        {{/donation.streakDays}}
    </div>
{{/donation.amount}}
{{^donation.amount}}
    {{#donation.streakDays}}
        <div class="tbc-chat-event-foot">
            <span class="tbc-chat-streak">연속후원 {{donation.streakDays}}일</span>
        </div>
    {{/donation.streakDays}}
{{/donation.amount}}
`;
}

/** v2.28.0 ~ v2.32.0의 후원 템플릿 (파티 후원 갈래와 연속 후원이 없다). 저장된 모양을 알아보고 옮기는 데만 쓴다. */
function donationV232(h: string) {
    return `{{#donation.participation}}
    <div class="tbc-chat-event-head">
${indent(indent(h))}
        <span class="tbc-chat-particle">님이</span>
    </div>
    <div class="tbc-chat-text tbc-chat-row">
        <em class="tbc-chat-mission-name">{{{messageHtml}}}</em>
        <span class="tbc-chat-particle">미션에</span>
    </div>
    <div class="tbc-chat-text tbc-chat-row">
        {{#donation.amount}}
            <strong class="tbc-chat-money">{{donation.amountNumber}}</strong>추가했습니다.
        {{/donation.amount}}
        {{^donation.amount}}
            상금을 추가했습니다.
        {{/donation.amount}}
    </div>
{{/donation.participation}}
{{^donation.participation}}
${indent(plainDonationV232(h).trimEnd())}
{{/donation.participation}}
`;
}

/** v2.32.0까지의 후원 카드 (연속 후원이 없다). 2026-11-07 전엔 이것만 썼다. 저장된 모양을 알아보고 옮기는 데만 쓴다. */
function plainDonationV232(h: string) {
    return `<div class="tbc-chat-event-head">
${indent(h)}
</div>
{{#donation.missionText}}
    <div class="tbc-chat-mission">{{donation.missionText}}</div>
{{/donation.missionText}}
{{#hasMessage}}
    <div class="tbc-chat-text">{{{messageHtml}}}</div>
{{/hasMessage}}
{{#donation.amount}}
    <div class="tbc-chat-event-foot">
        <strong class="tbc-chat-amount tbc-chat-cheese">{{donation.amountNumber}}</strong>
    </div>
{{/donation.amount}}
`;
}

/** 2026-10-28 전의 후원 템플릿 (금액이 이름 줄 끝). 저장된 모양을 알아보고 옮기는 데만 쓴다. */
function legacyDonation(h: string) {
    return `<div class="tbc-chat-event-head">
${indent(h)}
    <strong class="tbc-chat-amount">{{donation.amountText}}</strong>
</div>
{{#donation.missionText}}
    <div class="tbc-chat-mission">{{donation.missionText}}</div>
{{/donation.missionText}}
{{#hasMessage}}
    <div class="tbc-chat-text">{{{messageHtml}}}</div>
{{/hasMessage}}
`;
}

/**
 * 구독, 선물 카드의 공통 틀. host처럼 첫 줄은 "○○님이", 둘째 줄은 강조어가 든 문장.
 * 익명 선물도 보낸 사람 자리에 "익명의 후원자"가 온다 (nickname에 이미 들어 있다).
 */
function eventCard(h: string, sentence: string) {
    return `<div class="tbc-chat-event-head">
${indent(h)}
    <span class="tbc-chat-particle">님이</span>
</div>
${sentence}`;
}

function subscription(h: string) {
    return `${eventCard(h, `<div class="tbc-chat-sentence"><em class="tbc-chat-amount">{{subscription.month}}개월</em> 동안 구독 중이에요 🎉</div>`)}
{{#hasMessage}}
    <div class="tbc-chat-text">{{{messageHtml}}}</div>
{{/hasMessage}}
`;
}

function gift(h: string) {
    return `${eventCard(h, `{{#gift.toChannel}}
    <div class="tbc-chat-sentence"><em class="tbc-chat-amount">{{gift.tierName}} 구독권 {{gift.quantity}}개</em>를 채널에 선물하였습니다.</div>
{{/gift.toChannel}}
{{^gift.toChannel}}
    <div class="tbc-chat-sentence"><em class="tbc-chat-gift-receiver">{{gift.receiverNickname}}</em>님에게 <em class="tbc-chat-amount">{{gift.tierName}} 구독권</em>을 선물하였습니다.</div>
{{/gift.toChannel}}`)}
`;
}

/** v2.35.0까지의 구독 템플릿 (개월 수가 이름 줄 끝). 저장된 모양을 알아보고 옮기는 데만 쓴다. */
function subscriptionV235(h: string) {
    return `<div class="tbc-chat-event-head">
${indent(h)}
    <strong class="tbc-chat-amount">{{subscription.month}}개월 구독</strong>
    {{#subscription.tierName}}
        <span class="tbc-chat-tier">{{subscription.tierName}}</span>
    {{/subscription.tierName}}
</div>
{{#hasMessage}}
    <div class="tbc-chat-text">{{{messageHtml}}}</div>
{{/hasMessage}}
`;
}

/** v2.28.0 ~ v2.35.0의 선물 템플릿 (익명 선물에 보낸 사람 줄이 없다). 저장된 모양을 알아보고 옮기는 데만 쓴다. */
function giftV235(h: string) {
    return `{{#gift.toChannel}}
    <div class="tbc-chat-event-head">
${indent(indent(h))}
        <strong class="tbc-chat-amount">{{gift.tierName}} 구독권 {{gift.quantity}}개 선물</strong>
    </div>
{{/gift.toChannel}}
{{^gift.toChannel}}
    {{^anonymous}}
        <div class="tbc-chat-event-head">
${indent(indent(indent(h)))}
            <span class="tbc-chat-particle">님이</span>
        </div>
        <div class="tbc-chat-text">
            <strong class="tbc-chat-gift-receiver">{{gift.receiverNickname}}</strong>님에게 {{gift.tierName}} 구독권 선물
        </div>
    {{/anonymous}}
    {{#anonymous}}
        <div class="tbc-chat-event-head">
            <span class="tbcv2-chat-time">{{time}}</span>
            <strong class="tbc-chat-gift-receiver">{{gift.receiverNickname}}</strong>님에게 {{gift.tierName}} 구독권 선물
        </div>
    {{/anonymous}}
{{/gift.toChannel}}
`;
}

/** 2026-11-07 전의 선물 템플릿 (받은 사람 알림에 보낸 사람이 없다). 저장된 모양을 알아보고 옮기는 데만 쓴다. */
function legacyGift(h: string) {
    return `{{#gift.toChannel}}
    <div class="tbc-chat-event-head">
${indent(indent(h))}
        <strong class="tbc-chat-amount">{{gift.tierName}} 구독권 {{gift.quantity}}개 선물</strong>
    </div>
{{/gift.toChannel}}
{{^gift.toChannel}}
    <div class="tbc-chat-event-head">
        <span class="tbcv2-chat-time">{{time}}</span>
        <strong class="tbc-chat-gift-receiver">{{gift.receiverNickname}}</strong>님에게 {{gift.tierName}} 구독권 선물
    </div>
{{/gift.toChannel}}
`;
}

/**
 * 예전 버전의 기본 템플릿. 저장된 모양을 알아보고 옮기는 데만 쓴다.
 *  - 'v2.36': v2.36.0. 후원에 영상 후원 표시가 없다.
 *  - 'v2.35': v2.33.0 ~ v2.35.0. 위에 더해 구독과 선물이 "○○님이 / 문장" 두 줄이 아니다.
 *  - 'v2.32': v2.28.0 ~ v2.32.0. 위에 더해 후원에 파티 후원 갈래와 연속 후원이 없다.
 *  - 'v2.27': v2.25.0 ~ v2.27.0. 위에 더해 미션 참여 갈래가 없고, 선물 받은 사람 알림에 보낸 사람이 없다.
 *  - 'v2.24': v2.24.1까지. 위에 더해 후원 금액이 이름 줄 끝.
 */
export type LegacyTemplates = 'v2.36' | 'v2.35' | 'v2.32' | 'v2.27' | 'v2.24';
const LEGACY: LegacyTemplates[] = ['v2.36', 'v2.35', 'v2.32', 'v2.27', 'v2.24'];

/**
 * 모양에 맞는 네 종류 템플릿. 편집기에 그대로 보이므로 읽기 좋게 줄을 나눠 둔다 — 줄바꿈
 * 공백은 렌더 때 지워진다(stripNewlineWhitespace).
 */
export function buildTemplates(look: TemplateLook, legacy?: LegacyTemplates): ChzzkTemplates {
    const h = head(look.badges);
    const out: ChzzkTemplates = {
        chat: chat(look.badges, look.layout, arrangeOf(look)),
        donation: legacy === 'v2.24' ? legacyDonation(h) : legacy === 'v2.27' ? plainDonationV232(h) : legacy === 'v2.32' ? donationV232(h)
            : legacy ? donation(h, plainDonationV236) : donation(h),
        subscription: legacy && legacy !== 'v2.36' ? subscriptionV235(h) : subscription(h),
        gift: legacy === 'v2.27' || legacy === 'v2.24' ? legacyGift(h) : legacy && legacy !== 'v2.36' ? giftV235(h) : gift(h),
    };
    if (look.size === 'large') {
        for (const k of Object.keys(out) as ChzzkChatKind[]) {
            out[k] = `<div class="tbc-chat-large">\n${indent(out[k].trimEnd())}\n</div>\n`;
        }
    }
    return out;
}

export const DEFAULT_CHZZK_TEMPLATES: ChzzkTemplates = buildTemplates(DEFAULT_LOOK);

const ALL_LOOKS: TemplateLook[] = LOOK_LAYOUTS.flatMap(layout =>
    [true, false].flatMap(badges => LOOK_SIZES.map(size => ({ layout, badges, size }))),
);

/** 순서를 바꾼 모양은 많아(배치 3 x 순서 24 x 콜론) 처음 찾을 때 한 번만 만든다. 배지 숨김은 스타일(badge.hide)이 맡는다 */
let arranged: Map<string, TemplateLook> | undefined;
function findArranged(templates: ChzzkTemplates): TemplateLook | null {
    arranged ??= new Map(LOOK_LAYOUTS.flatMap(layout => SEQS.flatMap(seq => [false, true].map(colon =>
        withArrange<TemplateLook>({ layout, badges: true, size: 'normal' }, { seq, colon })))).filter(l => l.arrange).map(l => [buildTemplates(l).chat, l]));
    const look = arranged.get(templates.chat);
    return look && sameAs(buildTemplates(look), templates) ? look : null;
}

const sameAs = (built: ChzzkTemplates, templates: ChzzkTemplates) =>
    (Object.keys(built) as ChzzkChatKind[]).every(k => built[k] === templates[k]);

/**
 * 템플릿 네 개가 어떤 모양 선택과 정확히 같으면 그 모양. 직접 고쳤으면 null.
 * 예전 기본 템플릿으로 만든 모양도 같은 모양으로 본다 — 다시 고르면 새 템플릿으로 바뀐다.
 */
export function detectLook(templates: ChzzkTemplates): TemplateLook | null {
    return ALL_LOOKS.find(look => sameAs(buildTemplates(look), templates)) ?? findLegacyLook(templates) ?? findArranged(templates);
}

function findLegacyLook(templates: ChzzkTemplates): TemplateLook | null {
    for (const legacy of LEGACY) {
        const look = ALL_LOOKS.find(look => sameAs(buildTemplates(look, legacy), templates));
        if (look) return look;
    }
    return null;
}

/** 예전 기본 템플릿으로 만든 모양이면 지금 템플릿으로 다시 만든 것, 아니면 null. */
export function upgradeLegacyLook(templates: ChzzkTemplates): ChzzkTemplates | null {
    if (ALL_LOOKS.some(look => sameAs(buildTemplates(look), templates))) return null;
    const look = findLegacyLook(templates);
    return look ? buildTemplates(look) : null;
}
