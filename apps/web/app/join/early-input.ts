// 가입 화면이 뜬 뒤 화면이 살아나기 전(느린 휴대폰에서는 몇 초)에 사람이 먼저 적고 누른 것을 잃지 않게 하는 두 조각.
// 전에는 그동안 적은 별명과 체크가 화면이 다시 그려질 때 지워지고, 그때 누른 가입 버튼도 사라졌다.

/** 화면이 살아나기 전에 누른 가입 방법을 적어 두는 작은 스크립트(가입 화면의 맨 앞에 넣는다) */
export const EARLY_TAP_SCRIPT = `document.addEventListener("click",function(e){if(window.__joinReady)return;var b=e.target&&e.target.closest&&e.target.closest("[data-join-method]");if(b)window.__joinEarly=b.getAttribute("data-join-method")},true)`;

export type EarlyWindow = { __joinReady?: boolean; __joinEarly?: string };
export type Typed = { name: string; code: string; age14: boolean; terms: boolean; privacy: boolean };
type Field = { value?: string; checked?: boolean } | null;

/** 화면에 이미 적혀 있는 값(별명·초대 코드·체크 셋)을 읽는다 */
export function readTyped(root: { querySelector(selector: string): unknown }): Typed {
  const field = (selector: string) => root.querySelector(selector) as Field;
  const ticked = (key: string) => field(`input[data-agree="${key}"]`)?.checked === true;
  return { name: field("#join-name")?.value ?? "", code: field("#join-code")?.value ?? "", age14: ticked("age14"), terms: ticked("terms"), privacy: ticked("privacy") };
}

/** 화면이 살아났다고 알리고, 그 전에 누른 가입 방법을 꺼낸다(한 번만) */
export function takeEarlyTap(w: EarlyWindow): "email" | "google" | null {
  const early = w.__joinEarly;
  w.__joinReady = true; w.__joinEarly = undefined;
  return early === "email" || early === "google" ? early : null;
}
