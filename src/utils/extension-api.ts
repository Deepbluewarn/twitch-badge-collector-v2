/**
 * 확장 API를 안전하게 부르는 곳. 확장이 업데이트되면 열려 있던 페이지의 옛 스크립트는 연결이 끊기고, 그 뒤 확장 API는
 * 부르는 순간 예외("Extension context invalidated")를 던진다. React가 그리거나 정리하는 도중이면 수집 창이 통째로
 * 내려가 채팅이 사라지고, 정리 함수에서는 그 아래 정리가 건너뛰어진다.
 *
 * 페이지에서 도는 코드는 문구와 저장소 감시를 아래 함수로만 쓴다(extension-api.test.ts가 import를 따라가 확인한다).
 */

/** 확장과 아직 연결돼 있나 */
export function contextAlive(): boolean {
    try {
        return !!browser.runtime?.id;
    } catch {
        return false;
    }
}

/** 확장 API를 부른다. 끊겨서 난 예외만 삼키고 undefined를 준다. 연결된 동안의 예외는 진짜 버그라 그대로 던진다 */
export function whileConnected<T>(call: () => T): T | undefined {
    try {
        return call();
    } catch (e) {
        if (contextAlive() && !/context invalidated/i.test(String(e))) throw e;
        return undefined;
    }
}

const seen = new Map<string, string>();

/** 화면 문구(_locales). 끊긴 뒤에는 앞서 읽은 문구를 준다 */
export function uiMessage(key: string, subs?: string | string[]): string {
    const id = JSON.stringify([key, subs]);
    try {
        const text = browser.i18n.getMessage(key as any, subs as any);
        seen.set(id, text);
        return text;
    } catch {   // 그리는 도중에 불리므로 까닭을 가리지 않고 던지지 않는다
        return seen.get(id) ?? '';
    }
}

export type StorageChanges = Record<string, { oldValue?: unknown; newValue?: unknown }>;

/** 저장소가 바뀌면 부른다. 돌려준 함수는 감시를 멈추고, 끊긴 뒤에 불러도 된다 */
export function onStorageChange(listener: (changes: StorageChanges) => void): () => void {
    whileConnected(() => browser.storage.local.onChanged.addListener(listener));
    return () => { whileConnected(() => browser.storage.local.onChanged.removeListener(listener)); };
}
