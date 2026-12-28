import type { CartItem, CartItemResult, CartJob, CartOutcome } from "./cart-protocol";
import { isKnownShopUrl, isOverseasUrl, isShopSource, shopOf, shopSearch, type ShopId, type ShopSearch } from "./cart-shops";
import { recheckOf } from "./housing-fit";
import { searchWord, partsList, type PartRow } from "./parts-list";
import type { LocalProject, PartSource, Recheck } from "./project-types";

// 조 장바구니: 달그락이 고른 부품을 가게별 '담을 목록'으로 바꾼다.
//
// 사람이 가장 지치는 일이 추천받은 부품을 하나씩 찾아 장바구니에 넣고 맞는지 견주는 일이다.
// 달그락이 찾아 둔 상품 링크(record_part_source)를 가게별로 묶어 주면, 확장 프로그램 '조 장바구니'가
// 그 가게의 장바구니에 담아 두고 사람은 한 번에 보고 결제한다. 조는 결제하지 않는다.
//
// 새 값을 만들지 않는다: 부품과 살 수량은 lib/parts-list 의 계산이고, 상품은 저장된 구매처뿐이다.
// 부품 열쇠는 구매 장부(lib/orders.ts, 이름으로 묶기)와 같아서 장부가 들어오면 그대로 이어진다.

const norm = (text: string) => text.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
/** 구매 장부(orders.ts)의 partKey와 같은 규칙 */
export const partKey = (name: string) => `n:${norm(name) || name.trim().toLowerCase()}`;

export type CartSwap = {
  id: string;
  key: string;
  name: string;
  refs: string[];
  /** 달그락이 골랐던 상품 */
  fromUrl: string | null;
  /** 사람이 대신 담은 상품 */
  url: string;
  title: string;
  note: string;
  at: string;
  /** 설계와 맞는지 달그락이 다시 봐야 한다. 확인하면 사라진다 */
  recheck?: Recheck;
  /** 달그락이 견준 결과 */
  verdict?: { fits: "yes" | "no"; note: string; at: string };
};
export type CartBook = {
  /** 부품 열쇠 → 조가 마지막으로 담아 본 결과 */
  results: Record<string, CartItemResult>;
  swaps: CartSwap[];
};
export const emptyCart = (): CartBook => ({ results: {}, swaps: [] });
export const cartOf = (project: Pick<LocalProject, "cart">): CartBook => project.cart ?? emptyCart();

export type CartPlanItem = CartItem & {
  use: string;
  price: string | null;
  /** 설계도에 적힌 한 개 값의 어림(원). 가게에서 본 값이 없을 때 주문 전에 보인다 */
  estKRW: number | null;
  checkedAt: string | null;
  /** 사람이 바꾼 상품이면 그 기록 */
  swap?: Pick<CartSwap, "id" | "recheck" | "verdict">;
  result?: CartItemResult;
};
export type CartPlanJob = Omit<CartJob, "items"> & { items: CartPlanItem[]; /** 해외 가게. 화면이 이름 옆에 '해외'라고 적는다 */ overseas?: true };
export type CartPlan = {
  /** 가게별 담을 목록. 조가 담을 수 있는 가게(cart)가 앞에 온다 */
  jobs: CartPlanJob[];
  /** 아직 상품 링크가 없는 부품 */
  unlinked: Array<{ key: string; name: string; qty: number; search: string; /** 설계도에 적힌 한 개 값의 어림(원) */ estKRW: number | null; /** 상품은 못 찾았지만 찾아볼 가게의 검색 쪽(설계도가 적은 가게, 없으면 네이버). 상품 주소가 아니다 */ find: ShopSearch }>;
  /** 설계와 맞는지 아직 확인하지 않은 바꾼 상품 */
  pendingSwaps: CartSwap[];
  summary: { parts: number; linked: number; added: number; shops: number };
};

type Part = { key: string; name: string; use: string; refs: string[]; qty: number; search: string; /** 설계도가 적은 살 곳(가게 이름) */ where: string; sources: PartSource[]; estKRW: number | null };

function partsToBuy(project: LocalProject): Part[] {
  const groups = new Map<string, PartRow[]>();
  for (const row of partsList(project).rows) { const key = partKey(row.name); groups.set(key, [...(groups.get(key) ?? []), row]); }
  // 구매 장부가 있으면 사람이 고친 '살 수량'을 따른다(장부가 아직 없는 프로젝트에는 없다)
  const edited = (project as { ledger?: { qty?: Record<string, number> } }).ledger?.qty ?? {};
  return [...groups.entries()].flatMap(([key, rows]) => {
    // 이미 주문했거나 받은 줄은 다시 담지 않는다
    const open = rows.filter((r) => r.status === "needed" || r.status === "problem");
    const qty = edited[key] ?? open.reduce((n, r) => n + r.buy, 0);
    if (!open.length || qty <= 0) return [];
    // 살 곳만: 자료로 남긴 것, 설명서·검색 결과 쪽, 값 없는 모르는 주소는 뺀다(예전에 저장된 것도 여기서 걸러진다)
    const sources = rows.flatMap((r) => r.sources).filter(isShopSource).filter((s, i, all) => all.findIndex((x) => x.url === s.url) === i);
    return [{ key, name: rows[0].name, use: rows[0].use, refs: rows.map((r) => r.ref).filter((r): r is string => !!r), qty, search: rows[0].search, where: rows.find((r) => r.where)?.where ?? "", sources, estKRW: rows.find((r) => r.unitKRW != null)?.unitKRW ?? null }];
  });
}

/** 한 상품에 여러 개가 들어 있으면(10개입) 담을 수를 줄인다 */
const cartQty = (need: number, source: Pick<PartSource, "packQty">) => Math.max(1, Math.min(99, Math.ceil(need / Math.max(1, source.packQty ?? 1))));

export function cartPlan(project: LocalProject): CartPlan {
  const cart = cartOf(project);
  const parts = partsToBuy(project);
  // 사람이 바꾼 상품: 그 부품의 가장 최근 것. 달그락이 '안 맞아요'라고 한 것은 쓰지 않는다
  const swapOf = (key: string) => [...cart.swaps].reverse().find((s) => s.key === key && s.verdict?.fits !== "no");

  // 가게를 고른다: 조가 담을 수 있는 가게가 먼저, 그다음은 한 가게에서 더 많은 부품을 살 수 있는 쪽.
  // (가게가 적을수록 배송비와 확인할 것이 준다. 같으면 가장 최근에 찾은 링크)
  const tally = new Map<string, number>();
  const groupOf = (url: string) => { const m = shopOf(url); return m ? `${m.mode}:${m.shop}:${m.shop === "other" ? m.host : ""}` : null; };
  for (const part of parts) for (const g of new Set(part.sources.filter(isShopSource).map((s) => groupOf(s.url)).filter((g): g is string => !!g))) tally.set(g, (tally.get(g) ?? 0) + 1);
  const score = (url: string) => { const g = groupOf(url); return g ? (g.startsWith("cart:") ? 1000 : 0) + (isOverseasUrl(url) ? -500 : 0) + (tally.get(g) ?? 0) : -1000; };

  const jobs = new Map<string, CartPlanJob>();
  const unlinked: CartPlan["unlinked"] = [];
  for (const part of parts) {
    const swap = swapOf(part.key);
    const picked: (PartSource & { swapped?: boolean }) | undefined = swap
      ? { url: swap.url, title: swap.title, price: null, checkedAt: swap.at, note: swap.note, swapped: true }
      : part.sources.filter((s) => shopOf(s.url) && isShopSource(s)).sort((a, b) => score(b.url) - score(a.url))[0];
    const match = picked ? shopOf(picked.url) : null;
    if (!picked || !match) { unlinked.push({ key: part.key, name: part.name, qty: part.qty, search: searchWord(part.search || part.name), estKRW: part.estKRW, find: shopSearch(part.where, searchWord(part.search || part.name)) }); continue; }
    const id = `${match.shop}${match.shop === "other" ? `:${match.host}` : ""}:${match.mode}`;
    const job = jobs.get(id) ?? { id, projectId: project.id, shop: match.shop as ShopId, shopName: match.name, mode: match.mode, ...(match.overseas ? { overseas: true as const } : {}), items: [] };
    const result = cart.results[part.key];
    job.items.push({
      key: part.key, name: part.name, refs: part.refs, url: picked.url, title: picked.title, qty: cartQty(part.qty, picked), options: (picked.options ?? []).slice(0, 4),
      ...(match.seller ? { seller: match.seller } : {}), use: part.use, price: picked.price, estKRW: part.estKRW, checkedAt: picked.checkedAt ?? null,
      ...(swap ? { swap: { id: swap.id, ...(swap.recheck ? { recheck: swap.recheck } : {}), ...(swap.verdict ? { verdict: swap.verdict } : {}) } } : {}),
      // 담은 뒤에 상품이 바뀌었으면 그 결과는 옛 상품의 것이라 보이지 않는다
      ...(result && result.url === picked.url ? { result } : {})
    });
    jobs.set(id, job);
  }
  const list = [...jobs.values()].sort((a, b) => (a.mode === b.mode ? b.items.length - a.items.length : a.mode === "cart" ? -1 : 1));
  const items = list.flatMap((j) => j.items);
  return {
    jobs: list, unlinked, pendingSwaps: cart.swaps.filter((s) => s.recheck),
    summary: { parts: parts.length, linked: items.length, added: items.filter((i) => i.result?.outcome === "added").length, shops: list.length }
  };
}

/** 확장 프로그램에 보낼 모양(화면용 값은 뺀다). 아는 가게의 https 주소만 보낸다. 모르는 주소는 화면의 링크로만 남는다 */
export const jobForExtension = (job: CartPlanJob): CartJob => ({
  id: job.id, projectId: job.projectId, shop: job.shop, shopName: job.shopName, mode: job.mode,
  items: job.items.filter((item) => isKnownShopUrl(item.url)).map(({ key, name, refs, url, title, qty, options, seller }) => ({ key, name, refs, url, title, qty, options, ...(seller ? { seller } : {}) }))
});

// ── 고치기 ─────────────────────────────────────────────────────────────────

export class CartError extends Error {}
const OUTCOMES: CartOutcome[] = ["added", "needs_option", "sold_out", "failed", "opened"];

/** 조가 담아 본 결과를 적는다 */
export function recordCartResults(cart: CartBook, results: CartItemResult[], now = new Date().toISOString()): CartBook {
  const next = { ...cart.results };
  for (const r of results.slice(0, 80)) {
    if (!OUTCOMES.includes(r.outcome) || !r.key || !shopOf(r.url)) continue;
    next[r.key.slice(0, 160)] = { key: r.key.slice(0, 160), url: r.url.slice(0, 600), outcome: r.outcome, ...(r.reason ? { reason: r.reason.slice(0, 200) } : {}), at: now };
  }
  return { ...cart, results: next };
}

/** 사람이 같은 부품의 다른 상품을 담았다. 설계와 맞는지 달그락이 다시 본다 */
export function recordSwap(project: LocalProject, input: { key: string; url: string; title?: string; note?: string }, id: string, now = new Date().toISOString()): CartSwap {
  const url = input.url.trim();
  if (!/^https?:\/\//i.test(url) || !shopOf(url)) throw new CartError("상품 주소는 http:// 나 https:// 로 시작해야 해요.");
  const item = cartPlan(project).jobs.flatMap((j) => j.items).find((i) => i.key === input.key);
  const part = item ?? partsToBuy(project).find((p) => p.key === input.key);
  if (!part) throw new CartError("그 부품을 목록에서 찾을 수 없어요.");
  if (item?.url === url) throw new CartError("지금 고른 상품과 같은 주소예요.");
  const title = input.title?.trim().slice(0, 200) || part.name;
  return {
    id, key: part.key, name: part.name, refs: part.refs, fromUrl: item?.url ?? null, url: url.slice(0, 600), title, note: input.note?.trim().slice(0, 300) ?? "", at: now,
    recheck: recheckOf([{ code: "parts_changed", message: `'${part.name}'을(를) 다른 상품(${title})으로 바꿔 담았어요. 전압·핀·크기가 설계와 맞는지 확인해야 해요.` }], "jo_cart")
  };
}

export function addSwap(cart: CartBook, swap: CartSwap): CartBook {
  // 같은 부품의 확인 안 된 옛 기록은 새 것으로 바뀐다
  return { ...cart, swaps: [...cart.swaps.filter((s) => !(s.key === swap.key && s.recheck)), swap].slice(-40) };
}

export function removeSwap(cart: CartBook, id: string): CartBook {
  if (!cart.swaps.some((s) => s.id === id)) throw new CartError("그 기록을 찾을 수 없어요.");
  return { ...cart, swaps: cart.swaps.filter((s) => s.id !== id) };
}

/** 달그락이 바꾼 상품을 설계와 견준 결과. 맞으면 '다시 확인'이 풀린다 */
export function reviewSwap(cart: CartBook, id: string, verdict: { fits: "yes" | "no"; note: string }, now = new Date().toISOString()): { cart: CartBook; swap: CartSwap } {
  const before = cart.swaps.find((s) => s.id === id);
  if (!before) throw new CartError("그 바꾼 상품 기록을 찾을 수 없어요. get_cart_plan의 pendingSwaps에서 swapId를 확인해 주세요.");
  const { recheck: _resolved, ...rest } = before;
  const swap: CartSwap = { ...rest, verdict: { fits: verdict.fits, note: verdict.note.trim().slice(0, 400), at: now } };
  return { cart: { ...cart, swaps: cart.swaps.map((s) => (s.id === id ? swap : s)) }, swap };
}
