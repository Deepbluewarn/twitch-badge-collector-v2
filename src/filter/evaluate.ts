import { ChatInfo } from "@/interfaces/chat";
import { AtomicFilterElement, ChatKind, CompositeFilterElement } from "@/interfaces/filter";

/**
 * 배지 atomic Filter Element가 chat의 채널 스코프와 충돌하는지.
 *
 * filter.channelLogin/channelId가 비어있으면 (= 채널 스코프 없음) 항상 false.
 * 즉 Chzzk처럼 채널 스코프 개념이 없는 platform에서는 자동으로 통과.
 * Twitch sub/cheer 배지처럼 특정 채널 한정 배지를 위한 분기.
 */
function isBadgeChannelScopeMismatch(chat: ChatInfo, atom: AtomicFilterElement): boolean {
    const loginMismatch = !!chat.channelLogin && !!atom.channelLogin && chat.channelLogin !== atom.channelLogin;
    const idMismatch = !!chat.channelId && !!atom.channelId && chat.channelId !== atom.channelId;
    return loginMismatch || idMismatch;
}

export interface FilterEvalResult {
    pass: boolean;
    /** 최종 admit한 include 그룹의 마커 색. 없으면 undefined → 호출자에서 기본색 적용. */
    markerColor?: string;
}

/** composite가 이 채팅 판정에서 빠지는 이유. 빠지지 않으면 null */
export type CompositeSkip = 'channel' | 'unavailable' | null;

/**
 * 판정에서 빠지는 composite인지.
 *
 * - 채널 전용 필터는 채널 ID 값이 일치해야 한다.
 * - host DOM에서 값을 못 뽑은 Category(`chat.unavailable`)에 **exclude atomic**이 걸린 composite는 뺀다.
 *   값을 모르면 atomic은 false가 되는데, exclude가 그걸 뒤집어 true로 만들어서 "이 배지 없는 사람" 같은
 *   조건이 전원 매칭으로 변한다. 반대로 include atomic은 막을 필요가 없다. 값을 모르면 매칭이 안 되고,
 *   그건 정직한 결과다. 그런데도 composite를 통째로 건너뛰면, 판정이 틀렸을 때(오탐) 멀쩡히 동작하던
 *   include 필터까지 같이 꺼진다 — 사용자에게 아무 이득 없이 기능만 잃는 실패다.
 */
export function compositeSkip(chat: ChatInfo, composite: CompositeFilterElement, channelId?: string | null): CompositeSkip {
    if (composite.filterChannelId && composite.filterChannelId !== channelId) return 'channel';
    const unavailable = chat.unavailable;
    if (unavailable && unavailable.length > 0
        && composite.filters.some(f => f.type === 'exclude' && unavailable.includes(f.category))) return 'unavailable';
    if (composite.filters.some(f => f.type === 'exclude' && kindUnknown(chat, f))) return 'unavailable';
    return null;
}

/** 종류나 그 수를 못 읽어 맞는지 알 수 없는 kind 조건인지. 예: 금액을 못 읽은 후원에 "1만 원 이상" */
function kindUnknown(chat: ChatInfo, filter: AtomicFilterElement): boolean {
    if (filter.category !== 'kind') return false;
    const kind = filter.value as ChatKind;
    return !!chat.unknownKinds?.includes(kind)
        || (!!filter.min && !!chat.kinds?.includes(kind) && chat.kindAmounts?.[kind] === undefined);
}

/** atomic 하나가 이 채팅에 맞는지. exclude는 뒤집고, sleep은 늘 false(부모 composite가 판정에 영향이 없게 된다) */
export function conditionMatches(chat: ChatInfo, filter: AtomicFilterElement): boolean {
    if (filter.type === 'sleep') return false;
    let matched = false;
    if (filter.category === "badge") {
        matched = !isBadgeChannelScopeMismatch(chat, filter)
            && chat.badges.some(badge => badge === filter.value || badge === filter.badgeSetId);
    } else if (filter.category === "name") {
        // 사람으로 고른 조건은 ID로 맞춘다. 채팅에서 ID를 못 꺼냈으면 예전처럼 닉네임으로.
        matched = filter.userId && chat.userId
            ? chat.userId === filter.userId
            : chat.loginName.toLowerCase() === filter.value.toLowerCase() ||
                chat.nickName.toLowerCase() === filter.value.toLowerCase();
    } else if (filter.category === "keyword") {
        matched = chat.textContents.some(text => text !== null ? text.includes(filter.value) : false);
    } else if (filter.category === "kind") {
        const kind = filter.value as ChatKind;
        matched = !!chat.kinds?.includes(kind)
            && (!filter.min || (chat.kindAmounts?.[kind] ?? 0) >= Number(filter.min));
    }
    return filter.type === 'exclude' ? !matched : matched;
}

/**
 * Filter Group이 한 채팅을 Container에 admit할지 판정한다.
 *
 * @param chat 평가 대상 채팅
 * @param filterGroup 사용자의 Filter Group
 * @param channelId 현재 Host page의 채널 ID. composite Channel Scope 게이팅에 사용
 * @returns pass=true면 admit. markerColor는 마지막으로 admit한 include 그룹의 마커 색.
 */
export function evaluateFilterGroup(
    chat: ChatInfo,
    filterGroup: CompositeFilterElement[],
    channelId?: string | null
): FilterEvalResult {
    if (typeof filterGroup === 'undefined' || filterGroup.length === 0) return { pass: false };

    let res = false;
    let lastIncludeColor: string | undefined;

    for (const composite of filterGroup) {
        if (compositeSkip(chat, composite, channelId)) continue;
        if (!composite.filters.every(f => conditionMatches(chat, f))) continue;
        if (composite.filterType === 'include') {
            // include면 뒤에 exclude로 뒤집힐 수 있으니 계속 평가.
            res = true;
            lastIncludeColor = composite.markerColor;
        } else if (composite.filterType === 'exclude') {
            // exclude면 즉시 드롭하고 단락.
            res = false;
            lastIncludeColor = undefined;
            break;
        }
        // sleep이면 res 변경 없이 다음 composite로.
    }

    return { pass: res, markerColor: lastIncludeColor };
}

/** composite 하나의 판정 설명 */
export interface CompositeTrace {
    /** 판정에서 빠진 이유. 꺼진(sleep) composite는 판정에 영향이 없어 'sleep' */
    skip: CompositeSkip | 'sleep';
    /** 모든 조건이 맞았다(빠진 composite도 조건 자체는 본다) */
    matched: boolean;
    /** 조건별 맞음 여부. 꺼진 조건은 빠진다 */
    conditions: Map<string, boolean>;
}

/**
 * 판정과 그 이유. 필터 시험처럼 줄마다, 조건마다 결과를 보여 줄 때 쓴다. 판정은 evaluateFilterGroup과 같다
 * (같은 compositeSkip, conditionMatches). 수집 창은 조건을 다 보지 않는 evaluateFilterGroup을 쓴다.
 */
export function explainFilterGroup(
    chat: ChatInfo,
    filterGroup: CompositeFilterElement[],
    channelId?: string | null,
): FilterEvalResult & { composites: Map<string, CompositeTrace> } {
    const composites = new Map<string, CompositeTrace>();
    for (const composite of filterGroup) {
        const conditions = new Map<string, boolean>();
        for (const f of composite.filters) if (f.type !== 'sleep') conditions.set(f.id, conditionMatches(chat, f));
        const matched = composite.filters.every(f => f.type !== 'sleep' && conditions.get(f.id));
        const skip = composite.filterType === 'sleep' ? 'sleep' : compositeSkip(chat, composite, channelId);
        composites.set(composite.id, { skip, matched, conditions });
    }
    return { ...evaluateFilterGroup(chat, filterGroup, channelId), composites };
}
