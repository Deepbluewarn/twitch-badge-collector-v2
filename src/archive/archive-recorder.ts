import { onStorageChange } from '@/utils/extension-api';
import { archiveStore, channelOf, type ArchiveMode, type ArchivePlatform, type ArchivedChat, type ChatStore } from './chat-archive';

/**
 * 콘텐츠 스크립트 쪽 보관함 기록기 — 필터를 통과한 채팅을 모아 FLUSH_MS마다 백그라운드로 보낸다.
 * 무엇을 넣을지는 부르는 쪽이 정한다(치지직 라이브: chzzk-archive-feed, 트위치 라이브: 수집 session).
 * 보내기에 실패하면(백그라운드 깨는 중) 다음에 다시 보낸다. 확장과 끊기면 남은 건 버린다.
 * store는 어느 저장소에 넣을지 — 설정(켜짐)을 따르고, 그 저장소의 메시지로 보낸다.
 */
const FLUSH_MS = 2000;
/** 보내지 못하고 쌓아 둘 최대 개수 — 백그라운드가 계속 안 받을 때 메모리를 묶어 둔다 */
const QUEUE_LIMIT = 5000;

/** 백그라운드가 저장하지 못했으면(ok:false·응답 없음) 다시 보내게 던진다. */
function ok(res: unknown) {
    if ((res as { ok?: boolean } | undefined)?.ok !== true) throw new Error('archive not saved');
}

/** 기록할 채팅 하나 — key는 같은 채널 안에서 채팅마다 하나(같은 채팅이 다시 오면 같은 값) */
export type ArchiveEntry = Pick<ArchivedChat, 'time' | 'nickname' | 'text' | 'emojis' | 'badges' | 'kind' | 'amount' | 'marker' | 'hidden'> & { key: string };

export interface ArchiveRecorder {
    /** channelId를 주면 지금 보는 채널 대신 그 채널에 넣는다 */
    record(entry: ArchiveEntry, channelId?: string): void;
    /** 이 사이 채팅이 빠졌을 수 있다 (from·until은 채팅 시각) */
    gap(from: number, until: number, channelId?: string): void;
    /** 이미 보관한 채팅이 나중에 블라인드됨. 새로고침 전에 보관한 것도 가린다. 보관하지 않은 채팅이면 아무 일도 없다 */
    hide(key: string, channelId?: string): void;
    /** 남은 걸 바로 보낸다 (탭을 닫거나 숨길 때) */
    flush(): Promise<void>;
    stop(): void;
}

export function createArchiveRecorder(
    platform: ArchivePlatform,
    getChannel: () => { channelId: string; mode: ArchiveMode } | null,
    send: (msg: unknown) => Promise<unknown> = msg => browser.runtime.sendMessage(msg),
    store: Pick<ChatStore, 'settingKey' | 'defaults' | 'loadSetting' | 'sanitizeSetting' | 'putMessage' | 'hideMessage'> = archiveStore,
): ArchiveRecorder {
    let enabled = store.defaults.enabled;
    let puts: ArchivedChat[] = [];
    let hides: string[] = [];
    /** 채팅 key → 보관함 id (블라인드 때 찾으려고) */
    const idByKey = new Map<string, string>();
    let sending = false;

    store.loadSetting().then(s => { enabled = s.enabled; }).catch(() => { /* 기본값 */ });
    const onStorage = (changes: Record<string, { newValue?: unknown }>) => {
        if (store.settingKey in changes) enabled = store.sanitizeSetting(changes[store.settingKey].newValue).enabled;
    };
    const stopWatching = onStorageChange(onStorage);

    async function flush() {
        if (sending || (puts.length === 0 && hides.length === 0)) return;
        sending = true;
        const p = puts, h = hides;
        puts = [];
        hides = [];
        try {
            if (p.length) ok(await send({ type: store.putMessage, chats: p }));
            if (h.length) ok(await send({ type: store.hideMessage, ids: h }));
        } catch {
            // 다음 차례에 다시 — 순서는 상관없다(id로 덮어쓴다)
            puts = [...p, ...puts].slice(-QUEUE_LIMIT);
            hides = [...h, ...hides].slice(-QUEUE_LIMIT);
        } finally {
            sending = false;
        }
    }

    function push(chat: ArchivedChat) {
        puts.push(chat);
        if (puts.length > QUEUE_LIMIT) puts.shift();
    }

    const timer = setInterval(flush, FLUSH_MS);
    const onHide = () => { if (document.visibilityState === 'hidden') void flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);

    /** 채팅에 적힌 채널이 있으면 그것이다. 지금 보는 페이지를 읽으면, 막 떠난 방송의 채팅이 빠진다. 보관은 라이브만 한다 */
    const channelFor = (channelId?: string) => {
        const ch = channelId ? { channelId, mode: 'live' as const } : getChannel();
        return ch && channelOf(platform, ch.channelId, ch.mode);
    };

    return {
        record(entry, channelId) {
            if (!enabled) return;
            const channel = channelFor(channelId);
            if (!channel) return;
            const id = `${channel}|${entry.key}`;
            idByKey.set(entry.key, id);
            if (idByKey.size > QUEUE_LIMIT) idByKey.delete(idByKey.keys().next().value!);
            const { time, nickname, text, emojis, badges, kind, amount, marker, hidden } = entry;
            push({
                id, channel, time, savedAt: Date.now(), nickname, text: hidden ? '' : text,
                ...(emojis && !hidden ? { emojis } : {}), badges, kind,
                ...(amount ? { amount } : {}), ...(marker ? { marker } : {}), ...(hidden ? { hidden } : {}),
            });
        },
        gap(from, until, channelId) {
            if (!enabled) return;
            const channel = channelFor(channelId);
            if (!channel) return;
            push({ id: `${channel}|gap_${from}`, channel, time: from, until, savedAt: Date.now(), nickname: '', text: '', badges: [], kind: 'gap' });
        },
        hide(key, channelId) {
            let id = idByKey.get(key);
            if (!id) {
                // 이 페이지에서 기록하지 않았다. 새로고침 전에 보관했을 수 있어 같은 규칙으로 id를 만든다
                const channel = channelFor(channelId);
                if (!channel) return;
                id = `${channel}|${key}`;
            }
            // 아직 보내지 않았으면 큐에서 바로 가린다
            for (const c of puts) if (c.id === id) { c.text = ''; delete c.emojis; c.hidden = true; }
            hides.push(id);
        },
        flush,
        stop() {
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', onHide);
            stopWatching();
        },
    };
}
