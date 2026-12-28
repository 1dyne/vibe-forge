import { partsList, type PartRow } from "./parts-list";
import type { LocalProject, PartSource } from "./project-types";
import { workflowFor } from "./workflow";

// 구매 장부: 실제로 무엇을 어디서 몇 개 샀고, 몇 개가 왔는가.
//
// 예전 부품목록은 부품 한 줄에 상태 하나(살 것·주문함·받았어요)와 달그락이 찾아 둔 링크 여러 개를
// 붙여 보였다. 현실의 주문은 그렇게 생기지 않는다: 한 가게에서 재고가 있는 것만 여러 부품을
// 한 번에 사고, 같은 부품을 두 가게에서 나눠 사기도 한다. 그래서 '주문'을 따로 둔다.
//   주문 한 건 = 가게 하나 + 그 주문의 링크 하나 + 부품 여러 줄(부품·수량·받은 수량)
// 장부에 남는 링크는 실제로 산 주문의 링크뿐이다. 달그락이 찾아 둔 후보는 살 때만 펼쳐 본다.
//
// 부품은 이름으로 묶는다(회로의 R1·R2가 같은 저항이면 한 줄, 필요한 수는 더한다). 이름으로 묶으면
// 회로 전(설계도)과 회로 후의 줄이 같은 열쇠를 가져서, 일찍 산 주문이 회로가 생긴 뒤에도 이어진다.
// 새 값을 만들지 않는다: 살 수량은 lib/parts-list 의 계산이고, 사람이 고친 값만 덮어쓴다.

export type OrderLine = { key: string; name: string; qty: number; received: number };
export type Order = {
  id: string;
  /** 산 곳(가게 이름). 사람이 적는다 */
  shop: string;
  /** 그 주문의 링크(주문 내역이나 상품 주소). 없어도 된다 */
  url?: string;
  lines: OrderLine[];
  /** 배송비까지 실제로 낸 값 */
  totalKRW?: number | null;
  orderedAt: string;
  expectedAt?: string | null;
  arrivedAt?: string;
  problem?: string;
  updatedAt: string;
};
export type Ledger = {
  orders: Order[];
  /** 사람이 고친 '살 수량' (부품 열쇠 → 개수) */
  qty: Record<string, number>;
  /** 구매 확정: 이 목록으로 사겠다고 사람이 누른 때와 그때의 목록 */
  confirmedAt?: string | null;
  confirmed?: Array<{ key: string; name: string; buy: number }>;
};

export const emptyLedger = (): Ledger => ({ orders: [], qty: {} });
export const ledgerOf = (project: Pick<LocalProject, "ledger">): Ledger => project.ledger ?? emptyLedger();

const norm = (text: string) => text.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
export const partKey = (name: string) => `n:${norm(name) || name.trim().toLowerCase()}`;
const DAY = 86_400_000;
const dueTime = (date: string) => new Date(date.length <= 10 ? `${date}T23:59:59` : date).getTime();

export type ItemState = "owned" | "buy" | "ordered" | "received" | "problem";
export const ITEM_STATE_LABEL: Record<ItemState, string> = { owned: "가지고 있어요", buy: "살 것", ordered: "오는 중", received: "받았어요", problem: "문제 있음" };

export type BookItem = {
  key: string; name: string; use: string;
  /** 회로 부품 번호들 (회로가 있을 때) */
  refs: string[];
  need: number; have: number;
  /** 살 수량. 사람이 고쳤으면 그 값 */
  buy: number;
  /** 달그락이 계산한 살 수량 */
  buyAuto: number;
  edited: boolean;
  ordered: number; received: number;
  /** 아직 주문하지 않은 수 */
  left: number;
  unitKRW: number | null;
  search: string; where: string;
  /** 달그락이 찾아 둔 후보 링크. 장부에는 보이지 않고 살 때만 펼친다 */
  candidates: PartSource[];
  /** 지금 사도 되는지 (회로 단계) */
  when?: PartRow["when"];
  ownedMaybe?: string;
  state: ItemState;
  /** 주문 기록 없이 상태만 적혀 있던 예전 기록(또는 달그락이 대화에서 적은 것) */
  legacy: boolean;
  lines: Array<{ orderId: string; shop: string; qty: number; received: number; expectedAt: string | null }>;
};
export type OrderView = Order & { state: "coming" | "late" | "arrived" | "partial" | "problem"; daysLate: number; count: number; receivedCount: number };
export type Book = {
  stage: "circuit" | "plan" | "none";
  items: BookItem[];
  orders: OrderView[];
  /** 지금 목록에 없는 부품의 주문 줄 (설계가 바뀌어 빠진 것, 여분으로 산 것) */
  extras: Array<{ orderId: string; shop: string; name: string; qty: number; received: number }>;
  confirmedAt: string | null;
  /** 확정한 뒤에 목록이 달라진 것 */
  changes: Array<{ name: string; was: number; now: number }>;
  /** 회로가 승인돼 부품이 정해졌는가. 아니면 '바뀔 수 있어요' */
  settled: boolean;
  summary: { kinds: number; toBuy: number; coming: number; received: number; owned: number; spentKRW: number; leftKRW: number; unpriced: number; nextArrival: string | null; lastArrival: string | null; late: number };
};

export function purchaseBook(project: LocalProject, now = Date.now()): Book {
  const ledger = ledgerOf(project);
  const list = partsList(project);
  const groups = new Map<string, PartRow[]>();
  for (const row of list.rows) { const key = partKey(row.name); groups.set(key, [...(groups.get(key) ?? []), row]); }

  const linesOf = new Map<string, BookItem["lines"]>();
  const extras: Book["extras"] = [];
  for (const order of ledger.orders) for (const line of order.lines) {
    const key = groups.has(line.key) ? line.key : groups.has(partKey(line.name)) ? partKey(line.name) : null;
    if (!key) { extras.push({ orderId: order.id, shop: order.shop, name: line.name, qty: line.qty, received: line.received }); continue; }
    linesOf.set(key, [...(linesOf.get(key) ?? []), { orderId: order.id, shop: order.shop, qty: line.qty, received: line.received, expectedAt: order.expectedAt ?? null }]);
  }
  const troubled = new Set(ledger.orders.filter((o) => o.problem).flatMap((o) => o.lines.map((l) => groups.has(l.key) ? l.key : partKey(l.name))));

  const items: BookItem[] = [...groups.entries()].map(([key, rows]) => {
    const first = rows[0];
    const need = rows.reduce((n, r) => n + r.need, 0);
    const have = rows.reduce((n, r) => n + r.have, 0);
    const buyAuto = rows.reduce((n, r) => n + r.buy, 0);
    const edited = ledger.qty[key] != null && ledger.qty[key] !== buyAuto;
    const buy = ledger.qty[key] ?? buyAuto;
    const lines = linesOf.get(key) ?? [];
    let ordered = lines.reduce((n, l) => n + l.qty, 0);
    let received = lines.reduce((n, l) => n + l.received, 0);
    // 주문 기록이 없는데 상태만 적혀 있으면(예전 화면, 달그락이 대화에서 적은 것) 그 상태를 따른다
    const old = rows.some((r) => r.status === "problem") ? "problem" : rows.every((r) => r.status === "received" || r.status === "owned") && rows.some((r) => r.status === "received") ? "received" : rows.some((r) => r.status === "ordered" || r.status === "received") ? "ordered" : null;
    const legacy = !lines.length && old != null && buy > 0;
    if (legacy) { ordered = buy; received = old === "received" ? buy : 0; }
    const left = Math.max(0, buy - ordered);
    const state: ItemState = troubled.has(key) || (legacy && old === "problem") ? "problem" : buy === 0 && !ordered ? "owned" : left > 0 ? "buy" : received >= Math.max(buy, 1) || (ordered > 0 && received >= ordered) ? "received" : "ordered";
    const candidates = rows.flatMap((r) => r.sources).filter((s, i, all) => all.findIndex((x) => x.url === s.url) === i);
    return { key, name: first.name, use: first.use, refs: rows.map((r) => r.ref).filter((r): r is string => !!r), need, have, buy, buyAuto, edited, ordered, received, left,
      unitKRW: first.unitKRW, search: first.search, where: first.where, candidates, ...(first.when ? { when: worstWhen(rows) } : {}), ...(first.ownedMaybe ? { ownedMaybe: first.ownedMaybe } : {}), state, legacy, lines };
  });

  const orders: OrderView[] = [...ledger.orders].sort((a, b) => b.orderedAt.localeCompare(a.orderedAt)).map((order) => {
    const count = order.lines.reduce((n, l) => n + l.qty, 0);
    const receivedCount = order.lines.reduce((n, l) => n + Math.min(l.qty, l.received), 0);
    const late = !order.arrivedAt && order.expectedAt ? dueTime(order.expectedAt) < now : false;
    const state: OrderView["state"] = order.problem ? "problem" : receivedCount >= count && count > 0 ? "arrived" : receivedCount > 0 ? "partial" : late ? "late" : "coming";
    return { ...order, state, daysLate: late && state !== "arrived" ? Math.max(1, Math.ceil((now - dueTime(order.expectedAt!)) / DAY)) : 0, count, receivedCount };
  });

  const buying = items.filter((i) => i.state === "buy");
  const open = orders.filter((o) => o.state !== "arrived" && o.state !== "problem" && o.expectedAt).map((o) => o.expectedAt!).sort();
  const confirmed = ledger.confirmedAt ? ledger.confirmed ?? [] : [];
  const changes = !ledger.confirmedAt ? [] : [
    ...items.filter((i) => i.buy > 0 || confirmed.some((c) => c.key === i.key)).map((i) => ({ name: i.name, was: confirmed.find((c) => c.key === i.key)?.buy ?? 0, now: i.buy })),
    ...confirmed.filter((c) => !items.some((i) => i.key === c.key)).map((c) => ({ name: c.name, was: c.buy, now: 0 }))
  ].filter((c) => c.was !== c.now);

  return {
    stage: list.stage, items, orders, extras, confirmedAt: ledger.confirmedAt ?? null, changes,
    settled: list.stage === "circuit" && Boolean(workflowFor(project).circuitApprovedAt),
    summary: {
      kinds: items.length, toBuy: buying.length, coming: items.filter((i) => i.state === "ordered").length, received: items.filter((i) => i.state === "received").length, owned: items.filter((i) => i.state === "owned").length,
      spentKRW: orders.reduce((sum, o) => sum + (o.totalKRW ?? 0), 0),
      leftKRW: buying.reduce((sum, i) => sum + (i.unitKRW ?? 0) * i.left, 0), unpriced: buying.filter((i) => i.unitKRW == null).length,
      nextArrival: open[0] ?? null, lastArrival: open[open.length - 1] ?? null, late: orders.filter((o) => o.state === "late").length
    }
  };
}

// 묶인 줄 가운데 가장 조심스러운 판단을 보인다(하나라도 '고친 뒤에'면 그 부품은 아직 사면 안 된다)
const WHEN_ORDER = ["blocked", "wait_design", "verify", "ready", "owned"];
const worstWhen = (rows: PartRow[]) => rows.map((r) => r.when!).filter(Boolean).sort((a, b) => WHEN_ORDER.indexOf(a.verdict) - WHEN_ORDER.indexOf(b.verdict))[0];

export function bookSummaryText(book: Book): string {
  const s = book.summary;
  return [`부품 ${s.kinds}종`, s.toBuy ? `살 것 ${s.toBuy}종` : "", s.coming ? `오는 중 ${s.coming}종` : "", s.received ? `받음 ${s.received}종` : "", s.owned ? `가진 것 ${s.owned}종` : ""].filter(Boolean).join(" · ");
}

// ── 고치기 ─────────────────────────────────────────────────────────────────

export class OrderError extends Error {}
const int = (n: number, max = 9999) => Math.max(0, Math.min(max, Math.round(n)));
const cleanUrl = (url?: string) => { const u = url?.trim(); if (!u) return undefined; if (!/^https?:\/\//i.test(u)) throw new OrderError("링크는 http:// 나 https:// 로 시작해야 해요."); return u.slice(0, 600); };

export type OrderInput = { shop: string; url?: string; lines: Array<{ key: string; name: string; qty: number }>; totalKRW?: number | null; expectedAt?: string | null; orderedAt?: string };

export function addOrder(ledger: Ledger, input: OrderInput, id: string, now = new Date().toISOString()): Ledger {
  const lines = input.lines.map((l) => ({ key: l.key, name: l.name.trim().slice(0, 120), qty: int(l.qty), received: 0 })).filter((l) => l.qty > 0 && l.name);
  if (!input.shop.trim()) throw new OrderError("어디서 샀는지 적어주세요.");
  if (!lines.length) throw new OrderError("이 주문에 담은 부품을 하나 이상 골라주세요.");
  if (ledger.orders.length >= 60) throw new OrderError("주문이 너무 많아요. 끝난 주문을 지워주세요.");
  const order: Order = { id, shop: input.shop.trim().slice(0, 60), ...(cleanUrl(input.url) ? { url: cleanUrl(input.url) } : {}), lines, totalKRW: input.totalKRW == null ? null : int(input.totalKRW, 99_999_999), orderedAt: input.orderedAt ?? now.slice(0, 10), expectedAt: input.expectedAt ?? null, updatedAt: now };
  return { ...ledger, orders: [...ledger.orders, order] };
}

export function updateOrder(ledger: Ledger, id: string, change: Partial<Pick<OrderInput, "shop" | "url" | "totalKRW" | "expectedAt">> & { problem?: string | null; lines?: Array<{ key: string; name: string; qty: number; received?: number }> }, now = new Date().toISOString()): Ledger {
  const before = ledger.orders.find((o) => o.id === id);
  if (!before) throw new OrderError("그 주문을 찾을 수 없어요.");
  const next: Order = { ...before, updatedAt: now };
  if (change.shop != null) { if (!change.shop.trim()) throw new OrderError("어디서 샀는지 적어주세요."); next.shop = change.shop.trim().slice(0, 60); }
  if (change.url !== undefined) { const u = cleanUrl(change.url); if (u) next.url = u; else delete next.url; }
  if (change.totalKRW !== undefined) next.totalKRW = change.totalKRW == null ? null : int(change.totalKRW, 99_999_999);
  if (change.expectedAt !== undefined) next.expectedAt = change.expectedAt;
  if (change.problem !== undefined) { if (change.problem?.trim()) next.problem = change.problem.trim().slice(0, 200); else delete next.problem; }
  if (change.lines) {
    next.lines = change.lines.map((l) => { const qty = int(l.qty); return { key: l.key, name: l.name.trim().slice(0, 120), qty, received: Math.min(qty, int(l.received ?? before.lines.find((b) => b.key === l.key)?.received ?? 0)) }; }).filter((l) => l.qty > 0 && l.name);
    if (!next.lines.length) throw new OrderError("부품이 하나도 남지 않아요. 주문을 지우려면 ‘주문 지우기’를 눌러주세요.");
  }
  return { ...ledger, orders: ledger.orders.map((o) => (o.id === id ? settle(next, now) : o)) };
}

/** 받은 수량을 적는다. counts가 없으면 그 주문이 전부 왔다 */
export function receiveOrder(ledger: Ledger, id: string, counts?: Record<string, number>, now = new Date().toISOString()): Ledger {
  const before = ledger.orders.find((o) => o.id === id);
  if (!before) throw new OrderError("그 주문을 찾을 수 없어요.");
  const lines = before.lines.map((l) => ({ ...l, received: counts ? Math.min(l.qty, int(counts[l.key] ?? l.received)) : l.qty }));
  return { ...ledger, orders: ledger.orders.map((o) => (o.id === id ? settle({ ...before, lines, updatedAt: now }, now) : o)) };
}
function settle(order: Order, now: string): Order {
  const all = order.lines.length > 0 && order.lines.every((l) => l.received >= l.qty);
  const next = { ...order };
  if (all) next.arrivedAt = order.arrivedAt ?? now.slice(0, 10); else delete next.arrivedAt;
  return next;
}

export const removeOrder = (ledger: Ledger, id: string): Ledger => ({ ...ledger, orders: ledger.orders.filter((o) => o.id !== id) });

/** 살 수량을 사람이 고친다. null이면 달그락의 계산으로 돌아간다 */
export function setQty(ledger: Ledger, key: string, qty: number | null): Ledger {
  const next = { ...ledger.qty };
  if (qty == null) delete next[key]; else next[key] = int(qty);
  return { ...ledger, qty: next };
}

/** 구매 확정: 지금 목록으로 사겠다. 다시 누르면 지금 목록으로 새로 확정한다 */
export function confirmPurchase(ledger: Ledger, book: Book, on: boolean, now = new Date().toISOString()): Ledger {
  if (!on) { const next = { ...ledger }; delete next.confirmed; next.confirmedAt = null; return next; }
  if (!book.items.length) throw new OrderError("아직 부품목록이 없어요.");
  return { ...ledger, confirmedAt: now, confirmed: book.items.filter((i) => i.buy > 0).map((i) => ({ key: i.key, name: i.name, buy: i.buy })) };
}

/** 회로 부품의 구매 상태(workflow.purchases)를 장부에 맞춘다. 달그락과 '지금 사도 되나' 계산이 그 값을 읽는다 */
export function mirrorPurchases(project: LocalProject): void {
  if (!project.workflow) return;
  const book = purchaseBook(project);
  for (const item of book.items) {
    if (!item.lines.length || !item.refs.length) continue;
    const status = item.state === "received" ? "received" : item.state === "problem" ? "problem" : item.state === "ordered" ? "ordered" : "needed";
    for (const ref of item.refs) project.workflow.purchases[ref] = status;
  }
}
