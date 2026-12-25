// 가게와 상관없는 페이지 도구. 가게마다 다른 선택자는 여기에 두지 않는다.

export const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
export const compact = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, "").toLowerCase();

export function visible(el: Element | null | undefined): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.getClientRects().length === 0) return false;
  const style = getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

export const all = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] => [...root.querySelectorAll<T>(selector)];

/** 지금 화면에 보이는 글을 줄 단위로 */
export const pageLines = (doc: Document): string[] => (doc.body?.innerText ?? "").split("\n").map(squash).filter(Boolean);

export const disabled = (el: Element) => (el as HTMLButtonElement).disabled === true || el.getAttribute("aria-disabled") === "true";

/** 화면 라이브러리가 값을 알아채도록 입력 칸의 값을 바꾼다 */
export function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  input.focus();
  if (setter) setter.call(input, value); else input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  input.blur();
}

export function setSelectValue(select: HTMLSelectElement, index: number): void {
  select.selectedIndex = index;
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

/** el에서 위로 올라가며 조건에 맞는 첫 조상 */
export function ancestor(el: Element, levels: number, test: (node: HTMLElement) => boolean): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement;
  for (let i = 0; node && i < levels; i++, node = node.parentElement) if (test(node)) return node;
  return null;
}
