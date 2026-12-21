/**
 * 새 배지의 공식 이름을 찾는다.
 *
 * 채팅 패킷의 배지에는 badgeId, scope, imageUrl만 있고 이름이 없다. 이름(title)과 설명(description)은
 * 그 배지를 단 사람의 프로필 카드에만 있다. 그래서 harvester가 그 배지를 본 채널의 채팅에 다시 붙어
 * 배지를 단 사람을 찾고, 프로필 카드를 한 번 조회한다. 사용자 ID와 닉네임은 남기지 않는다.
 */
import { collectChat } from '../../scripts/capture/socket-client.ts';
import { fetchJson } from './state.ts';

export interface BadgeName {
    title: string;
    description: string;
}

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => !!x && typeof x === 'object';

/** 패킷 원문에서 imageUrl 배지를 단 사람. profile이 JSON 문자열로 들어 있어 풀어 가며 찾는다 */
export function findWearers(raw: string, imageUrls: string[]): { imageUrl: string; uid: string }[] {
    if (!imageUrls.some((u) => raw.includes(u))) return [];
    const out: { imageUrl: string; uid: string }[] = [];
    const walk = (x: unknown): void => {
        if (typeof x === 'string') {
            if (!/^[[{]/.test(x)) return;
            let parsed: unknown;
            try { parsed = JSON.parse(x); } catch { return; }
            walk(parsed);
            return;
        }
        if (!isObj(x)) return;
        if (typeof x.userIdHash === 'string') {
            const text = JSON.stringify(x);
            for (const imageUrl of imageUrls) if (text.includes(JSON.stringify(imageUrl))) out.push({ imageUrl, uid: x.userIdHash });
            return;
        }
        Object.values(x).forEach(walk);
    };
    walk(raw);
    return out;
}

/** 프로필 카드 응답에서 그 배지의 이름 */
export function nameFromCard(card: unknown, imageUrl: string): BadgeName | undefined {
    if (!isObj(card)) return undefined;
    if (card.imageUrl === imageUrl && typeof card.title === 'string' && card.title) {
        return { title: card.title, description: typeof card.description === 'string' ? card.description : '' };
    }
    for (const v of Object.values(card)) {
        const hit = nameFromCard(v, imageUrl);
        if (hit) return hit;
    }
    return undefined;
}

const MAX_CHANNELS = 120;
const LISTEN_MS = 40_000;
/** 배지 하나에 조회할 사람 수. 카드가 실패하거나 배지를 숨긴 사람일 때 다음 사람으로 */
const MAX_CARDS = 5;

async function chatChannel(id: string): Promise<string | undefined> {
    if (!/^[0-9a-f]{32}$/.test(id)) return id;
    const body = await fetchJson<{ content?: { chatChannelId?: string } }>(`https://api.chzzk.naver.com/polling/v2/channels/${id}/live-status`);
    return body.content?.chatChannelId;
}

/** 배지마다 본 채널을 고르게 섞어 MAX_CHANNELS까지. 많이 본 배지 하나가 자리를 다 쓰지 않게 */
export function pickChannels(lists: string[][], max: number): string[] {
    const out = new Set<string>();
    for (let i = 0; out.size < max && lists.some((l) => i < l.length); i++) {
        for (const l of lists) if (i < l.length && out.size < max) out.add(l[i]);
    }
    return [...out];
}

/** imageUrl → 이름. 배지를 단 사람을 못 만나면 빠진다(다음 실행에서 다시 찾는다) */
export async function lookupNames(badges: { imageUrl: string; channels: string[] }[]): Promise<Record<string, BadgeName>> {
    const names: Record<string, BadgeName> = {};
    if (!badges.length) return names;
    const urls = badges.map((b) => b.imageUrl);
    const tried = new Map<string, Set<string>>(urls.map((u) => [u, new Set<string>()]));
    const until = Date.now() + LISTEN_MS;
    // 뒤쪽 채널부터 (harvester가 뒤에 덧붙인다면 최근에 본 채널)
    const channels = pickChannels(badges.map((b) => [...b.channels].reverse()), MAX_CHANNELS);

    await Promise.allSettled(channels.map(async (id) => {
        const cid = await chatChannel(id);
        if (!cid) return;
        await collectChat(cid, until, (raw) => {
            for (const { imageUrl, uid } of findWearers(raw, urls)) {
                const seen = tried.get(imageUrl)!;
                if (names[imageUrl] || seen.has(uid) || seen.size >= MAX_CARDS) continue;
                seen.add(uid);
                fetchJson(`https://comm-api.game.naver.com/nng_main/v1/chats/${cid}/users/${uid}/profile-card?chatType=STREAMING`)
                    .then((card) => {
                        const name = nameFromCard(card, imageUrl);
                        if (name) names[imageUrl] ??= name;
                    })
                    .catch(() => { /* 다음 사람으로 */ });
            }
        });
    }));
    while (Date.now() < until && urls.some((u) => !names[u])) await new Promise((r) => setTimeout(r, 500));
    return names;
}
