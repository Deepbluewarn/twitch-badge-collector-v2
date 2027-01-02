import { findElement, selectElement } from "@/utils/utils-common";

/** 붙어 있던 요소가 페이지에서 빠졌는지 보는 간격 */
const RECHECK_MS = 1000;

export class Observer {
    private observer: MutationObserver | null;
    private selector: string;
    private temporal: boolean;
    private stopFinding: (() => void) | null = null;
    private watch: ReturnType<typeof setInterval> | undefined;

    /** text: 이미 있는 글자의 값이 바뀌는 것도 받는다 */
    constructor(selector: string, temporal: boolean = true, private text = false) {
        this.observer = null;
        this.selector = selector;
        this.temporal = temporal;
    }

    observe(callback: (elem: Element | null, mr?: MutationRecord[]) => void) {
        if (!this.observer) {
            this.observer = new MutationObserver((mr) => {
                callback(selectElement(this.selector), mr);
                if (this.temporal) {
                    this.observer?.disconnect();
                }
            });
        }

        // 다시 부르면 앞서 돌던 찾기를 멈춘다. 찾기는 끝이 없어 그대로 두면 쌓인다
        this.stopFinding?.();
        clearInterval(this.watch);
        this.stopFinding = findElement(this.selector, (elem) => {
            if (!elem) return;
            if (!this.observer) return;

            // selector 매칭 발생 시점에 즉시 1회 callback 호출 — DOM 준비 신호.
            // 호출자가 dup check로 idempotent하게 처리한다는 전제.
            callback(elem, undefined);

            // 이후 mutation도 감시 — chzzk reconcile 등 후속 변경 대응.
            // temporal=true면 첫 mutation에 disconnect, false면 계속.
            this.observer.observe(elem, {
                childList: true,
                subtree: true,
                characterData: this.text,
            });
            if (this.temporal) return;
            // 방송이 끝났다 다시 시작할 때처럼 페이지 이동 없이 채팅방이 새로 그려지면 새 채팅방을 다시 찾는다
            this.watch = setInterval(() => {
                if (!elem.isConnected) this.observe(callback);
            }, RECHECK_MS);
        })
    }

    /** 찾는 중이면 찾기를, 붙어 있으면 감시를 끊는다. 다시 붙이려면 새 Observer를 만든다. */
    disconnect() {
        this.stopFinding?.();
        this.stopFinding = null;
        clearInterval(this.watch);
        this.observer?.disconnect();
        this.observer = null;
    }
}
