import type { CartItem } from "../../../../apps/web/lib/cart-protocol";
import { all, ancestor, compact, disabled, pageLines, setInputValue, setSelectValue, squash, visible } from "./dom";
import type { PageTools, ShopAdapter, StepResult } from "./types";

// 네이버 스마트스토어·브랜드스토어.
//
// 주의: 이 파일의 선택자와 문구는 실제 네이버 페이지에서 끝까지 확인하지 못했다(README의 '확인하지 못한 것').
// 스마트스토어의 class 이름은 배포 때마다 바뀌므로 class 대신 역할(role)·보이는 글·입력 종류로 찾고,
// 찾지 못하면 추측해서 누르지 않고 이유를 적어 멈춘다. 결제·구매 단추는 어떤 경우에도 누르지 않는다.
// 사람처럼 한 단계씩 짧게 쉬며 진행한다. 탐지를 피하는 장치는 넣지 않는다.

// ── 문구 (보이는 글로 판단하는 곳) ───────────────────────────────────────────
const CART_BUTTON_TEXT = ["장바구니", "장바구니담기", "장바구니에담기"];
const BUY_BUTTON = /^(구매하기|바로구매|바로구매하기|npay구매|n pay 구매)/i;
const ADDED = /장바구니에\s*(상품(이|을)\s*)?(담겼|담았|담김|추가)|상품이\s*장바구니에|장바구니로\s*이동하시겠/;
const NEED_OPTION = /옵션을?\s*(먼저\s*)?선택|필수\s*(옵션|선택|입력)|선택하신\s*상품이\s*없|상품을\s*선택해/;
const SOLD_OUT = /품절|재고가?\s*(부족|없)|구매(하실)?\s*수\s*없는\s*상품|판매(가)?\s*(중지|종료)/;
const LOGIN = /로그인(이|을)?\s*(필요|해\s*주세요|후\s*이용)/;
const LIMIT = /최대\s*구매|최소\s*구매|구매\s*가능\s*수량|1인당|1회\s*구매/;
const GONE = /상품이\s*존재하지\s*않|판매(가)?\s*(중지|종료)된\s*상품|현재\s*판매\s*중인\s*상품이\s*아닙|삭제된\s*상품|페이지를\s*찾을\s*수\s*없|운영이\s*중지된/;
const CAPTCHA = /자동\s*입력\s*방지|보안\s*문자|보안\s*확인을\s*완료|비정상적인\s*(접근|요청)/;

// ── 선택자 ───────────────────────────────────────────────────────────────────
const CLICKABLE = "button, a, [role='button']";
const OPTION_TRIGGER = "[aria-haspopup='listbox'], select";
const OPTION_ENTRY = "[role='listbox'] [role='option'], [role='option']";
const QTY_INPUT = "input[type='number'], input[inputmode='numeric'], input[name*='quantity' i], input[class*='quantity' i], input[title*='수량'], input[aria-label*='수량']";
const QTY_PLUS = /추가|증가|더하기|늘리기|plus|\+/i;
const CAPTCHA_EL = "[id*='captcha' i], img[src*='captcha' i], iframe[src*='captcha' i]";
const PASSWORD_EL = "input[type='password']";

// ── 페이지 없이 돌릴 수 있는 판단 (tests/jo-cart.test.ts) ────────────────────

/** 담기를 누른 뒤 새로 보인 글에서 결과를 읽는다. 알 수 없으면 null */
export function classifyNotice(lines: string[]): StepResult | null {
  if (lines.some((l) => ADDED.test(l))) return { outcome: "added" };
  // 나쁜 소식은 짧은 줄에서만 읽는다(늦게 뜬 후기 글의 '품절' 같은 말에 속지 않게)
  const short = lines.filter((l) => l.length <= 70);
  const hit = (re: RegExp) => short.find((l) => re.test(l));
  if (hit(NEED_OPTION)) return { outcome: "needs_option" };
  if (hit(LOGIN)) return { wall: "login" };
  if (hit(CAPTCHA)) return { wall: "captcha" };
  if (hit(SOLD_OUT)) return { outcome: "sold_out" };
  if (hit(LIMIT)) return { outcome: "failed", reason: hit(LIMIT) };
  return null;
}

/** 옵션 목록에서 고를 것의 자리. 정확히 같은 것 → 그 말을 품은 것이 하나뿐일 때. 애매하면 -1(사람이 고른다) */
export function pickOption(labels: string[], wanted: string): number {
  const want = compact(wanted);
  if (!want) return -1;
  const names = labels.map(compact);
  const exact = names.findIndex((n) => n === want);
  if (exact >= 0) return exact;
  // 옵션 글에는 값이 붙는다: "빨강 (+1,000원)", "빨강 (품절)". 괄호 앞까지만 같아도 같은 것으로 본다
  const head = names.map((n) => n.replace(/[([].*$/, "")).reduce<number[]>((found, n, i) => (n === want ? [...found, i] : found), []);
  if (head.length === 1) return head[0];
  const holds = names.reduce<number[]>((found, n, i) => (n.includes(want) ? [...found, i] : found), []);
  return holds.length === 1 ? holds[0] : -1;
}

export const optionSoldOut = (label: string) => /품절|sold\s*out/i.test(label);

/** 상품 페이지가 없어졌거나 살 수 없는 상태인지 (담기 단추가 없을 때 읽는다) */
export function deadPage(lines: string[]): StepResult | null {
  const short = lines.filter((l) => l.length <= 70);
  if (short.some((l) => GONE.test(l))) return { outcome: "failed", reason: "판매 종료" };
  if (short.some((l) => SOLD_OUT.test(l))) return { outcome: "sold_out" };
  return null;
}

// ── 페이지에서 찾기 ──────────────────────────────────────────────────────────

/** 로그인·보안 확인 화면인가 */
export function findWall(doc: Document): StepResult | null {
  if (all(doc, CAPTCHA_EL).some(visible) || pageLines(doc).slice(0, 80).some((l) => l.length <= 70 && CAPTCHA.test(l))) return { wall: "captcha" };
  if (all(doc, PASSWORD_EL).some(visible)) return { wall: "login" };
  return null;
}

/** 장바구니 담기 단추. 위쪽 메뉴의 '장바구니 가기' 링크는 고르지 않는다 */
export function findCartButton(doc: Document): HTMLElement | null {
  const candidates = all(doc, CLICKABLE).filter((el) => {
    if (!visible(el) || !CART_BUTTON_TEXT.includes(compact(el.innerText))) return false;
    const href = el.getAttribute("href");
    return !href || href === "#" || href.startsWith("javascript:");
  });
  // 구매 단추 옆에 있는 것이 상품의 담기 단추다
  const nearBuy = candidates.find((el) => ancestor(el, 5, (node) => all(node, CLICKABLE).some((b) => b !== el && visible(b) && BUY_BUTTON.test(squash(b.innerText)))));
  return nearBuy ?? candidates[0] ?? null;
}

/** 담기 단추를 품은, 옵션·수량이 있는 구역 */
function purchaseArea(button: HTMLElement): HTMLElement | null {
  return ancestor(button, 10, (node) => all(node, `${OPTION_TRIGGER}, ${QTY_INPUT}`).some(visible));
}

const optionTriggers = (area: ParentNode) => all(area, OPTION_TRIGGER).filter(visible);

async function chooseOptions(page: PageTools, area: HTMLElement | null, item: CartItem): Promise<StepResult | null> {
  const count = area ? optionTriggers(area).length : 0;
  if (!count) return item.options.length ? { outcome: "needs_option", reason: "옵션 칸 없음" } : null;
  if (item.options.length < count) return { outcome: "needs_option" };
  for (let i = 0; i < count; i++) {
    const wanted = item.options[i];
    // 앞 옵션을 고르면 다음 칸이 다시 그려지므로 매번 새로 찾는다
    const trigger = optionTriggers(area!)[i];
    if (!trigger) break;
    if (trigger instanceof HTMLSelectElement) {
      const entries = [...trigger.options];
      const at = pickOption(entries.map((o) => o.text), wanted);
      if (at < 0) return { outcome: "needs_option", reason: `'${wanted}' 없음` };
      if (entries[at].disabled || optionSoldOut(entries[at].text)) return { outcome: "sold_out", reason: `'${wanted}' 품절` };
      setSelectValue(trigger, at);
    } else {
      trigger.click();
      const entries = await page.until(() => { const found = all(page.doc, OPTION_ENTRY).filter(visible); return found.length ? found : null; }, 4000);
      if (!entries) return { outcome: "needs_option", reason: "옵션 목록 안 열림" };
      const at = pickOption(entries.map((o) => squash(o.innerText)), wanted);
      if (at < 0) { trigger.click(); return { outcome: "needs_option", reason: `'${wanted}' 없음` }; }
      if (disabled(entries[at]) || optionSoldOut(entries[at].innerText)) { trigger.click(); return { outcome: "sold_out", reason: `'${wanted}' 품절` }; }
      entries[at].click();
    }
    await page.wait(900);
  }
  return null;
}

async function setQuantity(page: PageTools, area: HTMLElement | null, qty: number): Promise<StepResult | null> {
  // 옵션을 고르면 고른 상품 줄에 수량 칸이 생긴다. 가장 아래 것이 방금 고른 것이다
  const input = area ? all<HTMLInputElement>(area, QTY_INPUT).filter(visible).pop() : undefined;
  const now = () => Number(input?.value);
  if (!input) return qty === 1 ? null : { outcome: "failed", reason: "수량 칸 없음" };
  if (now() === qty) return null;
  setInputValue(input, String(qty));
  await page.wait(600);
  if (now() === qty) return null;
  // 직접 적는 것이 안 통하면 + 단추로 맞춘다
  const label = (b: HTMLElement) => `${b.innerText} ${b.getAttribute("aria-label") ?? ""} ${b.getAttribute("title") ?? ""}`;
  const plus = ancestor(input, 3, (node) => all(node, CLICKABLE).some((b) => QTY_PLUS.test(label(b))));
  const button = plus ? all(plus, CLICKABLE).find((b) => visible(b) && QTY_PLUS.test(label(b))) : null;
  for (let i = 0; button && now() < qty && i < 100; i++) { if (disabled(button)) break; button.click(); await page.wait(350); }
  return now() === qty ? null : { outcome: "failed", reason: `수량 ${qty}개 안 됨` };
}

export const naver: ShopAdapter = {
  id: "naver",
  async addToCart(page, item) {
    const wall = findWall(page.doc);
    if (wall) return wall;

    // 상품 구역이 그려질 때까지 기다린다
    const button = await page.until(() => findCartButton(page.doc), 12000);
    if (!button) return findWall(page.doc) ?? deadPage(pageLines(page.doc)) ?? { outcome: "failed", reason: "담기 단추 없음" };
    if (disabled(button)) return deadPage(pageLines(page.doc)) ?? { outcome: "sold_out" };
    await page.wait(800);

    const area = purchaseArea(button);
    const optionStop = await chooseOptions(page, area, item);
    if (optionStop) return optionStop;
    const qtyStop = await setQuantity(page, area, item.qty);
    if (qtyStop) return qtyStop;
    await page.wait(600);

    // 담기. 누르기 전의 글을 기억해 두고, 새로 보인 글에서 결과를 읽는다
    const before = new Set(pageLines(page.doc));
    const target = findCartButton(page.doc) ?? button;
    if (disabled(target)) return { outcome: "sold_out" };
    target.click();
    const result = await page.until(() => findWall(page.doc) ?? classifyNotice(pageLines(page.doc).filter((l) => !before.has(l))), 9000, 300);
    return result ?? { outcome: "failed", reason: "확인 안 됨" };
  }
};
