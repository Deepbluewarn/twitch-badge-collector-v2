/**
 * 수집 한 벌. 수집기와 수집 목록을 만들고 설정, 필터, 지금 보는 방송을 따라가게 한다.
 * 콘텐츠 스크립트가 페이지마다 하나 만들고, 수집 창은 list를 구독해 그리기만 한다.
 */
import type { PlatformAdapter } from '@/platform';
import type { SettingInterface } from '@/interfaces/setting';
import type { CollectTab } from '@/filter/tabs';
import { evaluateTabs } from '@/filter/tabs';
import { watchFilterState, type FilterState } from '@/filter/store';
import { maxChatsOf } from '@/reducer/setting';
import { isVideoId } from '@/platform/chat-channel';
import { sanitizeStoredTemplates, TEMPLATE_STORAGE_KEY } from '@/render/template-store';
import { createArchiveRecorder } from '@/archive/archive-recorder';
import { filterChannelOf, onFilterChannel } from '@/content-scripts/base/filter-channel';
import { onTeardown } from '@/content-scripts/base/lifecycle';
import { takeLeftoverChats } from '@/content-scripts/base/salvage';
import { CHAT_HISTORY_PREFIX } from '@/utils/chat-history-store';
import { contextAlive, onStorageChange, whileConnected } from '@/utils/extension-api';
import { markUsage } from '@/telemetry/usage-mark';
import { createCollectedList, type CollectedList } from './collected-list';
import { createCollector, type Collector } from './collector';

const KEYS = ['chatPersistence', 'maximumNumberChats', 'collectedChatMarker', 'chzzkCustomTemplate', TEMPLATE_STORAGE_KEY] as const;
type Stored = Partial<Pick<SettingInterface, 'chatPersistence' | 'maximumNumberChats' | 'collectedChatMarker' | 'chzzkCustomTemplate'>> & Record<string, unknown>;

/** 이벤트가 오지 않아도 방송 이동을 아는 간격 */
const CHANNEL_CHECK_MS = 1000;
const MARK_COLOR = '#FFC107';

export interface Session {
    list: CollectedList;
    /** 채팅을 받는다. 이미 받고 있으면 아무 일도 없다 */
    start(): void;
    /** 이 채널에서 껐다. 받기를 멈추고 목록을 버린다 */
    stop(): void;
}

export function createSession(adapter: PlatformAdapter, videoSelector?: string): Session {
    const { type } = adapter;
    let channel = adapter.getCurrentChannelId();
    const list = createCollectedList({ order: adapter.chatOrder, timed: adapter.supportsChatPersistence, channel });
    let collector: Collector | null = null;

    // 저장된 값을 읽기 전에는 null. 기본값으로 판정하거나 자르거나 불러오지 않는다
    let settings: Stored | null = null;
    let filters: FilterState | null = null;

    // 트위치 라이브의 보관함. 치지직 라이브는 chzzk-archive-feed가 맡고, 다시보기는 보관하지 않는다
    const recorder = type === 'twitch' ? createArchiveRecorder(type, () => {
        const id = adapter.getCurrentChannelId();
        return id && adapter.getPageMode() === 'live' ? { channelId: id, mode: 'live' } : null;
    }) : null;

    const templateMode = () => ({
        custom: type === 'chzzk' && settings?.chzzkCustomTemplate === 'on',
        templates: sanitizeStoredTemplates(settings?.[TEMPLATE_STORAGE_KEY]),
    });
    const templateKey = () => {
        const mode = templateMode();
        return mode.custom ? JSON.stringify(mode.templates) : 'off';
    };
    let drawnWith = '';
    /** 다시보기의 채널을 모른 채 판정한 채팅이 있다. 채널용 필터가 적용되지 않았다 */
    let judgedUnknown = false;

    function newCollector() {
        return createCollector({
            adapter,
            templateMode: () => templates,
            predicate(chat, from) {
                const filterChannel = filterChannelOf(adapter, from);
                // 채널을 모르는 것은 다시보기뿐이 아니다(방송이 아닌 페이지). 알게 되면 그때 다시 판정한다
                if (!filterChannel) judgedUnknown = true;
                const r = evaluateTabs(chat, filters?.filters ?? [], filters?.tabs ?? [], filterChannel);
                return {
                    pass: r.pass,
                    tabIds: r.tabIds,
                    provisional: !filterChannel,
                    markerColor: !r.pass || settings?.collectedChatMarker === 'off' ? undefined : (r.markerColor ?? MARK_COLOR),
                };
            },
            sink: {
                add(chat) {
                    // 자정을 넘겨 보는 동안에도 새 날 기록에 남게 채팅마다 부른다(하루 한 번만 보낸다)
                    markUsage('collected');
                    markUsage(type);
                    if (adapter.getPageMode() === 'video') markUsage('vod');
                    // 트위치는 채팅 시각을 알 수 없어 받은 시각으로 남긴다
                    if (chat.archive && !isVideoId(type, chat.channel)) recorder?.record({ key: chat.key, time: chat.time || Date.now(), nickname: chat.nickname, text: chat.text, ...chat.archive }, chat.channel ?? undefined);
                    list.add(chat);
                },
                update(update) {
                    // 나중에 가려지면 본문이 빈다. 보관해 둔 본문도 지운다
                    if (!('tabs' in update) && !('text' in update && update.text)) recorder?.hide(update.key);
                    list.update(update);
                },
            },
        });
    }
    let templates = templateMode();

    /** 설정과 필터를 지금 목록에 적용한다. 둘 다 읽기 전에는 아무것도 하지 않는다 */
    function apply() {
        if (!collector || !settings || !filters) return;
        list.setLimit(maxChatsOf(settings.maximumNumberChats), (filters.tabs as CollectTab[])[0]?.id ?? '');
        const keep = adapter.supportsChatPersistence && channel && !isVideoId(type, channel) && settings.chatPersistence !== 'off';
        list.persist(keep ? `${CHAT_HISTORY_PREFIX}${type}:${channel}:live` : undefined);
        const key = templateKey();
        if (key !== drawnWith) {
            drawnWith = key;
            templates = templateMode();
            list.redraw(collector.draw);
        }
        collector.ready();
    }

    /** 확장 업데이트 전 창에 있던 채팅 */
    function adoptLeftovers() {
        const old = takeLeftoverChats(channel);
        if (old.length) list.adopt(old.map(c => ({ ...c, restored: true, nickname: '', text: '' })));
    }

    /**
     * 주소를 다시 읽는다. 메시지를 처리하기 전마다 부르므로, 옮긴 방송의 채팅이 앞 방송의 목록에 들어가거나
     * 옮긴 것을 늦게 알아 새 방송의 채팅을 비우는 일이 없다.
     */
    function sync() {
        const now = adapter.getCurrentChannelId();
        if (!collector || now === channel) return;
        // 떠나는 방송의 채팅. 원본을 기다리던 것까지 넣고 저장한다
        collector.settle();
        channel = now;
        if (list.setChannel(now)) { collector.forget(); judgedUnknown = false; }
        adoptLeftovers();
        apply();
        window.dispatchEvent(new CustomEvent('tbc-channel-changed'));
    }

    // 수집기보다 먼저 등록해야 메시지마다 먼저 불린다
    const onMessage = (e: MessageEvent) => { if (e.source === window) sync(); };
    window.addEventListener('message', onMessage);
    window.addEventListener('tbc-channel-changed', sync);
    const timer = setInterval(sync, CHANNEL_CHECK_MS);

    const stopFilterChannel = onFilterChannel(() => {
        if (!judgedUnknown || !filterChannelOf(adapter)) return;
        judgedUnknown = false;
        collector?.retry();
    });

    let early: Stored = {};
    const stopSettings = onStorageChange(changes => {
        const mine = Object.fromEntries(KEYS.filter(k => k in changes).map(k => [k, changes[k].newValue]));
        if (!Object.keys(mine).length) return;
        if (!settings) { early = { ...early, ...mine }; return; }
        settings = { ...settings, ...mine };
        apply();
    });
    const failed = (what: string) => (e?: unknown) => { if (contextAlive()) console.warn(`[tbcv2] ${what} read failed`, e); };
    void whileConnected(() => browser.storage.local.get([...KEYS]))?.then(stored => {
        settings = { ...stored, ...early };
        apply();
    }).catch(failed('settings'));
    const stopFilters = watchFilterState(({ filters: all, tabs }) => {
        filters = { filters: all.filter(f => f.platform === type), tabs };
        apply();
    }, failed('filters'));

    // 다시보기를 뒤로 감으면 비운다. 되감은 위치보다 뒤의 채팅이 보이면 안 되고, 다시 지나가며 온 채팅은 받아야 한다.
    // 탐색이 끝날 때가 아니라 시작할 때 비운다. 끝날 때 비우면 그사이 호스트가 그린 새 위치의 채팅까지 지워진다.
    // 재생 이벤트는 위로 올라오지 않아 capture로 받는다. 영상 요소가 바뀌어도 다시 찾을 필요가 없다
    let playing: HTMLMediaElement | null = null;
    let playedTo = 0;
    const onVideo = (e: Event) => {
        const video = e.target as HTMLMediaElement;
        if (!collector || !videoSelector || adapter.getPageMode() !== 'video' || !video.matches?.(videoSelector)) return;
        if (e.type === 'timeupdate' && video.seeking) return;
        if (e.type === 'seeking' && video === playing && video.currentTime < playedTo) {
            collector.forget();
            list.clear();
        }
        playing = video;
        playedTo = video.currentTime;
    };
    for (const ev of ['timeupdate', 'seeking']) document.addEventListener(ev, onVideo, true);

    // 팝업의 비우기. 비운 채팅은 이 페이지에서 다시 들어오지 않는다
    const onCommand = (msg: { type?: string }) => {
        if (msg?.type !== 'tbc-clear-chats' || !collector) return;
        collector.know(list.chats().map(c => c.key));
        list.clear();
        return Promise.resolve({ ok: true });
    };
    whileConnected(() => browser.runtime.onMessage.addListener(onCommand as any));

    function stop() {
        if (!collector) return;
        collector.settle();
        collector.stop();
        collector = null;
        list.drop();
        void recorder?.flush();
    }

    onTeardown(() => {
        list.flush();
        collector?.stop();
        collector = null;
        clearInterval(timer);
        window.removeEventListener('message', onMessage);
        window.removeEventListener('tbc-channel-changed', sync);
        for (const ev of ['timeupdate', 'seeking']) document.removeEventListener(ev, onVideo, true);
        whileConnected(() => browser.runtime.onMessage.removeListener(onCommand as any));
        stopFilterChannel();
        stopSettings();
        stopFilters();
        void recorder?.flush();
        recorder?.stop();
    });

    return {
        list,
        start() {
            if (collector) { sync(); return; }
            channel = adapter.getCurrentChannelId();
            list.setChannel(channel);
            collector = newCollector();
            adoptLeftovers();
            apply();
        },
        stop,
    };
}
