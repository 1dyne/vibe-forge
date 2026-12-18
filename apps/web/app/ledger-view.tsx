"use client";
import { useMemo, useState } from "react";
import { ITEM_STATE_LABEL, bookSummaryText, purchaseBook, type BookItem, type OrderView } from "../lib/orders";
import type { LocalProject } from "../lib/project-types";

// 구매 장부. 휴대폰에서 가장 자주 여는 화면이라 표가 아니라 한 줄짜리 카드로 쌓는다.
//
//   살 것: 무엇을 몇 개. 수량은 여기서 고친다. 고른 것들을 '주문 적기'로 한 주문에 담는다.
//   주문: 가게 하나에 부품 여러 개. 링크는 여기에만 있다(실제로 산 주문의 링크). 받은 수량을 적는다.
//   전체: 부품마다 필요·주문·받은 수.
// 달그락이 찾아 둔 후보 링크는 살 때만 펼쳐 본다. 장부에 쌓이지 않는다.

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

type Tab = "buy" | "orders" | "all";
type Draft = { id?: string; shop: string; url: string; expectedAt: string; total: string; lines: Array<{ key: string; name: string; qty: number; max?: number }> };
export type LedgerAct = (body: Record<string, unknown>) => Promise<unknown> | void;

function Stepper({ value, min = 0, max = 9999, label, disabled, onChange }: { value: number; min?: number; max?: number; label: string; disabled?: boolean; onChange: (n: number) => void }) {
  return <span className="lg-step" role="group" aria-label={label}>
    <button type="button" disabled={disabled || value <= min} onClick={() => onChange(value - 1)} aria-label="하나 줄이기">−</button>
    <input inputMode="numeric" pattern="[0-9]*" value={value} disabled={disabled} aria-label={label} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "")); if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))); }} />
    <button type="button" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label="하나 늘리기">+</button>
  </span>;
}

const ORDER_STATE: Record<OrderView["state"], string> = { coming: "오는 중", late: "예정일 지남", partial: "일부 받음", arrived: "다 받음", problem: "문제 있음" };

export default function LedgerView({ project, busy, onOrders, onAction, onBoard }: {
  project: LocalProject; busy: boolean;
  onOrders: LedgerAct;
  /** 주문 기록 없이 상태만 적혀 있던 예전 줄을 '받았어요'로 바꿀 때 */
  onAction?: (input: Record<string, unknown>) => void;
  onBoard?: (body: Record<string, unknown>) => Promise<void> | void;
}) {
  const book = useMemo(() => purchaseBook(project), [project]);
  const s = book.summary;
  const buying = book.items.filter((i) => i.state === "buy");
  const openOrders = book.orders.filter((o) => o.state !== "arrived");
  const [tab, setTab] = useState<Tab>(buying.length ? "buy" : book.orders.length ? "orders" : "all");
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [openItem, setOpenItem] = useState<string | null>(null);
  if (!book.items.length && !book.orders.length) return null;

  const pickedItems = buying.filter((i) => picked.includes(i.key));
  const startOrder = (items: BookItem[]) => setDraft({ shop: "", url: "", expectedAt: "", total: "", lines: items.map((i) => ({ key: i.key, name: i.name, qty: Math.max(1, i.left), max: undefined })) });
  const editOrder = (o: OrderView) => setDraft({ id: o.id, shop: o.shop, url: o.url ?? "", expectedAt: o.expectedAt ?? "", total: o.totalKRW ? String(o.totalKRW) : "", lines: o.lines.map((l) => ({ key: l.key, name: l.name, qty: l.qty })) });
  const save = async () => {
    if (!draft) return;
    const base = { shop: draft.shop.trim(), ...(draft.url.trim() ? { url: draft.url.trim() } : draft.id ? { url: "" } : {}), expectedAt: draft.expectedAt || null, totalKRW: draft.total ? Number(draft.total) : null, lines: draft.lines.filter((l) => l.qty > 0).map(({ key, name, qty }) => ({ key, name, qty })) };
    await onOrders(draft.id ? { action: "update", id: draft.id, ...base } : { action: "order", ...base, orderedAt: today() });
    setDraft(null); setPicked([]); setTab("orders");
  };
  const legacyReceive = (item: BookItem) => {
    if (item.refs.length && onAction) item.refs.forEach((ref) => onAction({ action: "purchase", ref, status: "received" }));
    else void onBoard?.({ action: "delivery", label: item.name.slice(0, 80), status: "arrived" });
  };
  const notReady = (item: BookItem) => item.when && item.when.verdict !== "ready" && item.when.verdict !== "owned";

  return <div className="ledger">
    <header className="lg-head">
      <h3>구매 장부</h3>
      <p className="lg-sum">{bookSummaryText(book)}</p>
      <dl className="lg-facts">
        {s.spentKRW > 0 && <div><dt>쓴 돈</dt><dd>{won(s.spentKRW)}</dd></div>}
        {s.toBuy > 0 && (s.leftKRW > 0 || s.unpriced > 0) && <div><dt>남은 것 어림</dt><dd>{s.leftKRW > 0 ? won(s.leftKRW) : null}{s.unpriced ? <small>{s.leftKRW > 0 ? " + " : ""}값 모름 {s.unpriced}종</small> : null}</dd></div>}
        {s.lastArrival && <div className={s.late ? "late" : ""}><dt>{s.late ? "예정일 지남" : "다 오는 날"}</dt><dd>{md(s.lastArrival)}</dd></div>}
      </dl>
      {!book.settled && book.items.length > 0 && <p className="lg-note">회로가 승인되기 전이라 목록이 바뀔 수 있어요. 급한 것만 먼저 사세요.</p>}
      {book.settled && (book.confirmedAt
        ? <div className="lg-confirm done"><b>구매 확정 · {md(book.confirmedAt)}</b>
            {book.changes.length > 0 && <><p>확정한 뒤에 달라졌어요: {book.changes.map((c) => `${c.name} ${c.was}개→${c.now}개`).join(", ")}</p><button type="button" disabled={busy} onClick={() => void onOrders({ action: "confirm", on: true })}>지금 목록으로 다시 확정</button></>}
          </div>
        : buying.length > 0 && <div className="lg-confirm"><p>아래 ‘살 것’의 부품과 수량이 맞으면 확정해 주세요. 확정한 뒤에도 수량은 고칠 수 있어요.</p><button type="button" className="primary" disabled={busy} onClick={() => void onOrders({ action: "confirm", on: true })}>이대로 살게요</button></div>)}
    </header>

    <div className="lg-tabs" role="tablist" aria-label="구매 장부 보기">
      {([["buy", "살 것", buying.length], ["orders", "주문", openOrders.length], ["all", "전체", book.items.length]] as Array<[Tab, string, number]>).map(([id, label, n]) =>
        <button key={id} role="tab" type="button" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>{label}<em>{n}</em></button>)}
    </div>

    {tab === "buy" && <section className="lg-list" aria-label="살 것">
      {!buying.length && <p className="lg-empty">살 것이 없어요.{openOrders.length ? " 주문한 것이 오기를 기다리면 돼요." : ""}</p>}
      {buying.map((item) => { const on = picked.includes(item.key); const open = openItem === item.key; return <article key={item.key} className={"lg-item" + (on ? " picked" : "")}>
        <label className="lg-pick"><input type="checkbox" checked={on} onChange={() => setPicked((p) => on ? p.filter((k) => k !== item.key) : [...p, item.key])} aria-label={`${item.name} 이번 주문에 담기`} /></label>
        <div className="lg-main">
          <b>{item.name}</b>
          <small>{item.ordered > 0 ? `${item.buy}개 중 ${item.ordered}개 주문함 · ${item.left}개 남음` : item.have > 0 ? `${item.need}개 필요 · ${item.have}개 있음` : item.use}</small>
          {notReady(item) && <small className="lg-warn" title={item.when!.reason}>{item.when!.label}</small>}
          {item.edited && <small className="lg-edited">내가 고친 수량 · 달그락 계산은 {item.buyAuto}개 <button type="button" className="lg-link" disabled={busy} onClick={() => void onOrders({ action: "qty", key: item.key, qty: null })}>되돌리기</button></small>}
        </div>
        <Stepper value={item.buy} label={`${item.name} 살 수량`} disabled={busy} onChange={(n) => void onOrders({ action: "qty", key: item.key, qty: n })} />
        <button type="button" className="lg-more" aria-expanded={open} onClick={() => setOpenItem(open ? null : item.key)}>{open ? "접기" : item.candidates.length ? `찾아 둔 곳 ${item.candidates.length}` : "자세히"}</button>
        {open && <div className="lg-detail">
          <p>{item.use}</p>
          {item.unitKRW != null && <p>한 개 약 {won(item.unitKRW)} (달그락의 어림값)</p>}
          {item.search && <p>찾을 때 넣을 말: <b>{item.search}</b></p>}
          {item.ownedMaybe && <p>‘{item.ownedMaybe}’을 가지고 있다면 같은 것인지 확인해 주세요.</p>}
          {item.candidates.length > 0 && <ul>{item.candidates.map((c) => <li key={c.url}><a href={c.url} target="_blank" rel="noreferrer noopener">{c.title}</a><small>{[c.price, host(c.url), `${c.checkedAt.slice(0, 10)} 확인`].filter(Boolean).join(" · ")}</small></li>)}</ul>}
        </div>}
      </article>; })}
      {buying.length > 0 && <div className="lg-bar"><span>{pickedItems.length ? `${pickedItems.length}종 골랐어요` : "한 가게에서 산 것들을 골라 주세요"}</span>
        <button type="button" disabled={busy} onClick={() => { if (!pickedItems.length) setPicked(buying.map((i) => i.key)); else startOrder(pickedItems); }}>{pickedItems.length ? "주문 적기" : "모두 고르기"}</button></div>}
    </section>}

    {tab === "orders" && <section className="lg-list" aria-label="주문">
      {!book.orders.length && <p className="lg-empty">아직 적은 주문이 없어요. ‘살 것’에서 산 부품을 고르고 ‘주문 적기’를 눌러 주세요.</p>}
      {book.orders.map((o) => <article key={o.id} className={"lg-order lg-" + o.state}>
        <header>
          <b>{o.url ? <a href={o.url} target="_blank" rel="noreferrer noopener">{o.shop}</a> : o.shop}</b>
          <em>{ORDER_STATE[o.state]}{o.state === "late" ? ` ${o.daysLate}일` : ""}</em>
        </header>
        <p className="lg-meta">{md(o.orderedAt)} 주문{o.arrivedAt ? ` · ${md(o.arrivedAt)} 받음` : o.expectedAt ? ` · ${md(o.expectedAt)} 도착 예정` : " · 도착일 모름"}{o.totalKRW ? ` · ${won(o.totalKRW)}` : ""}</p>
        {o.problem && <p className="lg-warn">{o.problem}</p>}
        <ul>{o.lines.map((l) => <li key={l.key}><span>{l.name}</span>
          <span className="lg-recv"><Stepper value={l.received} max={l.qty} label={`${l.name} 받은 수량`} disabled={busy} onChange={(n) => void onOrders({ action: "receive", id: o.id, counts: { [l.key]: n } })} /><small>/ {l.qty}개</small></span></li>)}</ul>
        <footer>
          {o.state !== "arrived" && <button type="button" className="primary" disabled={busy} onClick={() => void onOrders({ action: "receive", id: o.id })}>전부 받았어요</button>}
          <button type="button" disabled={busy} onClick={() => editOrder(o)}>고치기</button>
          {o.problem
            ? <button type="button" disabled={busy} onClick={() => void onOrders({ action: "update", id: o.id, problem: null })}>문제 해결됨</button>
            : o.state !== "arrived" && <button type="button" disabled={busy} onClick={() => { const text = window.prompt("무슨 문제인가요? (예: 품절로 취소됨, 다른 물건이 옴)"); if (text?.trim()) void onOrders({ action: "update", id: o.id, problem: text.trim() }); }}>문제가 있어요</button>}
          <button type="button" className="lg-danger" disabled={busy} onClick={() => { if (window.confirm(`${o.shop} 주문 기록을 지울까요? 담긴 부품은 ‘살 것’으로 돌아가요.`)) void onOrders({ action: "remove", id: o.id }); }}>지우기</button>
        </footer>
      </article>)}
      {book.extras.length > 0 && <p className="lg-note">지금 부품목록에 없는 것도 샀어요: {book.extras.map((e) => `${e.name} ${e.qty}개`).join(", ")}</p>}
    </section>}

    {tab === "all" && <section className="lg-list" aria-label="전체 부품">
      {book.items.map((item) => <article key={item.key} className={"lg-row lg-s-" + item.state}>
        <div className="lg-main"><b>{item.name}</b>
          <small>{item.state === "owned" ? `${item.need}개 필요 · 가지고 있어요` : `필요 ${item.need} · 살 것 ${item.buy} · 주문 ${item.ordered} · 받음 ${item.received}`}{item.lines.length ? ` · ${[...new Set(item.lines.map((l) => l.shop))].join(", ")}` : ""}</small>
          {item.legacy && <small className="lg-edited">주문 기록 없이 상태만 적혀 있어요{item.state === "ordered" && <> <button type="button" className="lg-link" disabled={busy} onClick={() => legacyReceive(item)}>받았어요</button></>}</small>}
        </div>
        <em className={"lg-state lg-state-" + item.state}>{ITEM_STATE_LABEL[item.state]}</em>
      </article>)}
    </section>}

    {draft && <div className="lg-sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setDraft(null); }}>
      <form className="lg-sheet" role="dialog" aria-modal="true" aria-label={draft.id ? "주문 고치기" : "주문 적기"} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h4>{draft.id ? "주문 고치기" : "주문 적기"}</h4>
        <label>어디서 샀나요<input required autoFocus maxLength={60} value={draft.shop} placeholder="예: 디바이스마트, 쿠팡, 알리" onChange={(e) => setDraft({ ...draft, shop: e.target.value })} /></label>
        <div className="lg-two">
          <label>도착 예정일<input type="date" value={draft.expectedAt} onChange={(e) => setDraft({ ...draft, expectedAt: e.target.value })} /></label>
          <label>낸 돈 (배송비 포함)<input inputMode="numeric" value={draft.total} placeholder="원" onChange={(e) => setDraft({ ...draft, total: e.target.value.replace(/\D/g, "").slice(0, 8) })} /></label>
        </div>
        <label>주문 링크 (없어도 돼요)<input type="url" inputMode="url" maxLength={600} value={draft.url} placeholder="https://" onChange={(e) => setDraft({ ...draft, url: e.target.value })} /></label>
        <p className="lg-sheet-h">이 주문에 담은 부품</p>
        <ul>{draft.lines.map((l, i) => <li key={l.key}><span>{l.name}</span><Stepper value={l.qty} label={`${l.name} 주문 수량`} onChange={(n) => setDraft({ ...draft, lines: draft.lines.map((x, j) => j === i ? { ...x, qty: n } : x) })} /></li>)}</ul>
        <p className="lg-note">가게에 재고가 모자라 일부만 샀으면 수량을 줄여 주세요. 남은 것은 ‘살 것’에 그대로 남아요.</p>
        <footer><button type="button" onClick={() => setDraft(null)}>취소</button><button className="primary" disabled={busy || !draft.shop.trim() || !draft.lines.some((l) => l.qty > 0)}>{draft.id ? "저장" : "주문 적었어요"}</button></footer>
      </form>
    </div>}
  </div>;
}

/** 작업대 첫 화면에 얹는 한 줄 요약. 누르면 장부가 열린다 */
export function LedgerSummary({ project, onOpen }: { project: LocalProject; onOpen?: () => void }) {
  const book = purchaseBook(project);
  const s = book.summary;
  if (!book.items.length && !book.orders.length) return null;
  const coming = book.orders.filter((o) => o.state !== "arrived" && o.state !== "problem");
  return <section className="status-block lg-mini" aria-label="구매 장부">
    <h3>구매 장부 <small>{bookSummaryText(book)}</small></h3>
    <ul>
      {s.toBuy > 0 && <li><b>살 것 {s.toBuy}종</b><small>{book.items.filter((i) => i.state === "buy").slice(0, 3).map((i) => `${i.name} ${i.left}개`).join(" · ")}{s.toBuy > 3 ? ` 외 ${s.toBuy - 3}종` : ""}</small></li>}
      {coming.map((o) => <li key={o.id} className={o.state === "late" ? "late" : ""}><b>{o.shop}</b><small>{o.lines.length}종 · {o.expectedAt ? `${md(o.expectedAt)} 도착 예정` : "도착일 모름"}{o.state === "late" ? ` · ${o.daysLate}일 지남` : ""}</small></li>)}
      {!s.toBuy && !coming.length && <li><b>다 받았어요</b></li>}
    </ul>
    {onOpen && <button className="parts-open" onClick={onOpen}>구매 장부 열기</button>}
  </section>;
}
