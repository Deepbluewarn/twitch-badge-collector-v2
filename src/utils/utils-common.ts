import { nanoid } from "nanoid";
import { FilterCategory, AtomicFilterElement, CompositeFilterElement, FilterType } from "../interfaces/filter"
import { Logger } from "./logger";

export const generateRandomString = (length: number): string => {
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  const charactersLength = characters.length;
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
  }
  return result;
}

export const getQueryParams = (queryName: string) => {
  const urlSearchParams = new URLSearchParams(window.location.search);
  const params = Object.fromEntries(urlSearchParams.entries());
  return params[`${queryName}`];
};
export function trim_hash(str: string) {
  let c1: string = "";

  if (str && str !== "") {
    c1 = str[0] === "#" ? str.substring(1) : str;
  }
  return c1;
}
export function defaultAtomicFilter(id?: string, category?: FilterCategory, type?: FilterType) {
  const _: AtomicFilterElement = {
    category: category || 'name',
    id: id || nanoid(),
    type: type || 'include',
    value: ''
  }
  return _;
}
export function getRandomString() {
  return Math.random().toString(36).substring(2, 12);
}
export function checkChannelValid(channel: string) {
  return /^[a-zA-Z0-9]*$/i.test(channel);
}
/**
 * Returns a random number between min (inclusive) and max (exclusive)
 */
export function getRandomArbitrary(min: number, max: number) {
  return Math.round(Math.random() * (max - min) + min);
}
export function getLocalStorageObject(key: string) {
  const obj = localStorage.getItem(key);
  return obj ? JSON.parse(obj) : null;
}
export function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function inIframe() {
  try {
    return window.self !== window.top;
  } catch (e) {
    return true;
  }
}
export const getRandomBooleanWithProbability = (probability: number) => {
  return Math.random() < probability;
}

// selector 매칭 실패 시 OTA 강제 갱신 트리거를 세션당 1회만 발화 — 중복 fetch 방지.
let forceFetchTriggered = false;

/** 처음 40초는 0.1초마다, 그 뒤로는 1초마다 찾는다 */
const FAST_TRIES = 400;
const SLOW_FIND_MS = 1000;

/** 찾을 때까지 계속 찾는다. 반환값을 부르면 찾기를 멈춘다 (이미 찾았으면 no-op). */
export function findElement(selector: string, cb: (elem: Element | null) => void): () => void {
  let tryCount = 0;
  const look = () => {
    const targetNode = selectElement(selector);

    // 100 tries(=10초) 지나도 못 찾으면 chzzk가 selector 바꿨다고 추정 → background에
    // 강제 OTA fetch 요청. 새 manifest 수신되면 다음 페이지 로드 시 적용됨.
    if (!targetNode && tryCount === 100 && !forceFetchTriggered) {
      forceFetchTriggered = true;
      try {
        browser.runtime.sendMessage({ type: 'tbc-force-ota-fetch' })
          .catch(() => { /* background 없는 컨텍스트 — 무시 */ });
      } catch { /* MAIN world 등 browser API 미접근 */ }
    }

    if (!targetNode) {
      tryCount++;
      // 방송이 꺼진 채널, 19세 확인 화면에는 채팅방이 없다가 나중에 생긴다. 그만두지 않고 느리게 계속 찾는다
      if (tryCount === FAST_TRIES) {
        clearInterval(loop);
        loop = setInterval(look, SLOW_FIND_MS);
      }
      return;
    }
    Logger('observe', `Elements found! selector: ${selector}`)

    clearInterval(loop);
    cb(targetNode)
  };
  let loop = setInterval(look, 100);
  return () => clearInterval(loop);
}

export function selectElement(selector: string): Element | null {
  if (!selector || selector === '') {
    return null;
  }
  // 공백이 포함된 선택자
  if (selector.includes(' ')) {
    return document.querySelector(selector);
  }
  // 클래스 선택자
  else if (selector.startsWith('.')) {
    return document.getElementsByClassName(selector.slice(1))[0] || null;
  }
  // ID 선택자
  else if (selector.startsWith('#')) {
    return document.getElementById(selector.slice(1));
  }
  // 태그 이름 선택자
  else {
    return document.querySelector(selector);
  }
}

export function msToTime(duration: number) {
  const seconds = Math.floor((duration / 1000) % 60);
  const minutes = Math.floor((duration / (1000 * 60)) % 60);
  const hours = Math.floor((duration / (1000 * 60 * 60)) % 24);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}