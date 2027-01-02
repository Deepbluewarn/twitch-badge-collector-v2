import { BaseContainer } from "../base/container";
import { Handle } from "../base/handler";
import { watchVodChannel } from "../base/filter-channel";
import { addHistoryStateListener } from "../base/historyStateListener";
import { Observer } from "../base/observer";
import { Logger } from "@/utils/logger";
import { TwitchAdapter } from "@/platform/twitch";
import {
    getPlatformConfig, manifestReady, getManifest,
    SELECTORS_MESSAGE_TYPE, SELECTORS_REQUEST_TYPE,
} from "@/platform/host-selectors";
import { createSession } from "@/collect/session";
import { clearHostMarks, setupChannelOff } from "../base/channel-off";
import { onTeardown, startInstance } from "../base/lifecycle";
import { setupSlimChat } from "../base/slim-chat";
import { twitchSlimChat } from "./slim-chat";

async function bootstrap() {
    // 업데이트 전 버전의 스크립트를 물러나게 하고 남은 창을 치운 뒤, 연결이 끊기는지 지켜본다.
    startInstance('twitch', new TwitchAdapter().getCurrentChannelId());
    // Manifest(OTA 또는 bundled) 적용 완료까지 대기 후 observer 부착.
    // 안 그러면 bundled selector로 attach해서 OTA 효과 못 봄.
    await manifestReady;

    // MAIN world inject가 같은 manifest 쓰도록 forward. MAIN 은 browser API 가 없어
    // storage 를 못 읽으므로 이 경로가 유일하다.
    // 듣기 먼저, 보내기 나중: MAIN 이 우리보다 먼저 떠서 요청을 이미 쐈다면 초기 push
    // 전에 그 요청을 받을 수 있어야 한다.
    const sendManifest = () =>
        window.postMessage({ type: SELECTORS_MESSAGE_TYPE, manifest: getManifest() }, '*');

    window.addEventListener('message', (e) => {
        if (e.source !== window) return;
        if (e.data?.type !== SELECTORS_REQUEST_TYPE) return;
        sendManifest();
    });

    sendManifest();

    const adapter = new TwitchAdapter();

    const SEL = getPlatformConfig('twitch').selectors;

    // 채팅 받기, 필터 판정, 수집 목록. 수집 창은 목록을 그리기만 한다
    const session = createSession(adapter, SEL.video);

    const liveContainer = new BaseContainer(
        adapter,
        new Handle(adapter, '#tbc-twitch-chat-list-container'),
        SEL.chatRoomLive,
        session.list,
    );

    const vodContainer = new BaseContainer(
        adapter,
        new Handle(adapter, '#tbc-twitch-chat-list-container'),
        SEL.chatRoomVod,
        session.list,
    );

    // 이 채널에서 끄기 — 끄면 창을 걷어 수집·보관까지 멈추고, 다시 켜면 창을 새로 만든다.
    const channelOff = setupChannelOff(adapter, off => {
        if (off) {
            for (const c of [liveContainer, vodContainer]) { c.destroy(); c.restoreHost(); }
            session.stop();
            clearHostMarks();
        } else {
            init();
        }
    });

    // 다시보기의 채널. 채널을 지정한 필터가 쓴다
    onTeardown(watchVodChannel());

    // 입력창, 후원 순위 접기
    onTeardown(setupSlimChat(twitchSlimChat(SEL)));

    async function init() {
        if (await channelOff.evaluate()) return;
        session.start();
        if (adapter.getPageMode() === 'video') {
            vodContainer.create();
        } else {
            liveContainer.create();
        }
    }

    init();

    addHistoryStateListener('www.twitch.tv', init);
    addHistoryStateListener('www.twitch.tv', () => {
        window.postMessage({ action: 'tbc-historyUpdated' });
        // 수집 목록(session.ts)과 창이 바로 채널을 다시 읽게 한다
        window.dispatchEvent(new CustomEvent('tbc-channel-changed'));
    });

    // 포인트 상자 자동 클릭
    if (SEL.pointButtonContainer && SEL.pointButton) {
        const pointObserver = new Observer(SEL.pointButtonContainer, false);
        onTeardown(() => pointObserver.disconnect());
        pointObserver.observe(async (elem) => {
            if (!elem) return;
            const boxBtn = elem.querySelector<HTMLButtonElement>(SEL.pointButton!);
            if (!boxBtn) return;

            if (channelOff.isOff()) return;
            const isPointAutoOn = (await browser.storage.local.get('pointBoxAuto')).pointBoxAuto;
            if (isPointAutoOn === 'off') return;

            boxBtn.click();
            Logger('observe pointButtonContainer callback: ', '포인트 박스를 클릭했어요!');
        });
    }
}

bootstrap();
