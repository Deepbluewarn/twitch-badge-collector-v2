import { markUsage } from '@/telemetry/usage-mark';
import { SettingInterface } from "@/interfaces/setting";
import { PlatformAdapter } from "@/platform";
import { applyRatio } from "./layout";

/**
 * Container Class에서 내부적으로 생성하는 클래스
 */
export class Handle {
    handleContainer: HTMLDivElement;
    handle: HTMLDivElement;

    adapter: PlatformAdapter;
    type: SettingInterface['platform'];
    tbcContainer: HTMLElement | null;
    position: SettingInterface['position'] = 'up';
    ratio: number = 0;
    // mousedown→mouseup만 발생한 경우(드래그 없이 클릭만) endDrag가 초기값 ratio=0을
    // storage에 써서 컨테이너 비율이 100/0으로 깨지는 회귀를 막기 위한 플래그.
    didDrag: boolean = false;

    // 끄는 동안 화면을 덮는 투명한 막. 채팅창 아래 광고(iframe) 위로 가면 광고가 마우스 신호를 가져가
    // 놓은 것을 알 수 없다. 비율이 저장되지 않고 구분선이 계속 마우스를 따라다닌다.
    shield: HTMLDivElement;

    chatRoomSelector: string;

    // 바인딩된 메소드 참조를 저장할 변수
    boundStartDrag: (e: MouseEvent | TouchEvent) => void;
    boundDoDrag: (e: MouseEvent | TouchEvent) => void;
    boundEndDrag: (e: MouseEvent | TouchEvent) => void;

    constructor(adapter: PlatformAdapter, chatRoomSelector: string) {
        this.adapter = adapter;
        this.type = adapter.type;
        this.tbcContainer = document.getElementById(`${this.type}-container`);
        this.chatRoomSelector = chatRoomSelector;

        this.handleContainer = document.createElement('div');
        this.handle = document.createElement('div');
        this.handleContainer.id = "handle-container";
        this.handle.id = "tbc-resize-handle";

        // 메소드 바인딩
        this.boundStartDrag = this.startDrag.bind(this);
        this.boundDoDrag = this.doDrag.bind(this);
        this.boundEndDrag = this.endDrag.bind(this);

        // 이벤트 리스너 추가
        this.handleContainer.addEventListener("mousedown", this.boundStartDrag);
        this.handleContainer.addEventListener("touchstart", this.boundStartDrag);
        this.handleContainer.appendChild(this.handle);

        this.shield = document.createElement('div');
        this.shield.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:row-resize;';
    }

    getHandle() {
        return this.handleContainer;
    }

    startDrag(e: MouseEvent | TouchEvent) {
        // 막대 안에 붙은 탭 고르기 같은 버튼은 끌기 대상이 아니다. React의 stopPropagation은
        // 이 리스너보다 늦게 돌아 막지 못한다 — 막지 않으면 첫 mousemove에 막대가 커서로
        // 옮겨 가면서 누른 항목이 커서 밑에서 비켜나 클릭이 빠진다(notes #70).
        if (e.target instanceof Element && e.target.closest('[data-tbc-no-drag]')) return;
        e.preventDefault();

        this.tbcContainer = document.getElementById(`${this.type}-container`);

        if (!this.tbcContainer) return;

        this.tbcContainer.classList.add("freeze");
        document.body.appendChild(this.shield);
        this.didDrag = false;

        this.position = Handle.getPosition(this.type);

        window.addEventListener("mousemove", this.boundDoDrag);
        window.addEventListener("touchmove", this.boundDoDrag);
        window.addEventListener("mouseup", this.boundEndDrag);
        window.addEventListener("touchend", this.boundEndDrag);
    };

    doDrag(e: MouseEvent | TouchEvent) {
        const chatListContainer = document.querySelector(this.chatRoomSelector);

        const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;

        if (chatListContainer) {
            const rect = chatListContainer.getBoundingClientRect();
            const next = this.adapter.computeDragRatio(rect, clientY);

            // 계산이 실패하면(NaN/Infinity) 이 프레임을 통째로 버린다 — 화면 반영도
            // 저장도 안 하고 didDrag도 안 세운다. 호스트 DOM이 아직 높이 0이거나
            // OTA config에서 drag offset이 빠지면 여기로 온다. NaN을 그대로 저장하면
            // storage가 null로 직렬화해서 사용자에겐 "비율이 저장이 안 된다"로 보인다.
            if (!Number.isFinite(next)) return;

            this.ratio = next;
            this.didDrag = true;
            applyRatio(this.type, this.ratio, this.position);
        }
    };

    endDrag() {
        // tbcContainer가 mid-drag 중 사라졌을 때(SPA 채널 이동, chzzk 자체 re-render 등)
        // 첫 줄 throw로 storage write + listener cleanup 모두 건너뛰어
        // "화면엔 반영됐는데 저장 안 됨" 회귀가 발생. 각 단계 독립 try/catch로 보호.
        try {
            this.tbcContainer?.classList.remove("freeze");
        } catch (e) {
            console.warn('[tbcv2] endDrag freeze cleanup failed', e);
        }

        this.shield.remove();

        // didDrag만으론 부족 — doDrag가 걸러도 여기서 한 번 더 확인. 저장은 유일한
        // 영속 경로라 잘못된 값이 들어가면 새로고침 이후까지 깨진 채로 남는다.
        if (this.didDrag && Number.isFinite(this.ratio)) {
            // storage.local.set은 Promise를 reject하지 정적 throw를 하지 않는다.
            // try/catch만 두면 quota 초과 등 실제 실패가 unhandled rejection으로
            // 새어나가 조용히 묻힌다 — .catch로 받아야 로그에 남는다.
            markUsage('resize');
            try {
                browser.storage.local.set({ containerRatio: this.ratio })
                    .catch((e) => console.warn('[tbcv2] endDrag storage write rejected', e));
            } catch (e) {
                console.warn('[tbcv2] endDrag storage write failed', e);
            }
        }

        // listener cleanup은 무조건 — 누락 시 다음 drag에서 중복 핸들러로 ratio 두 번 계산.
        window.removeEventListener("mousemove", this.boundDoDrag);
        window.removeEventListener("touchmove", this.boundDoDrag );
        window.removeEventListener("mouseup", this.boundEndDrag );
        window.removeEventListener("touchend", this.boundEndDrag );
    };

    static getPosition(type: SettingInterface['platform']) {
        const container = document.getElementById(`${type}-container`);

        if(!container) return 'up';

        return container.style.order === "1" ? "up" : "down";
    }

}
