"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PlanView } from "../lib/web-ai/plan";
import "./css/plan.css";

// 내 계정 → 요금. 한 화면에 넷: 지금 요금제와 잔액, 이번 달에 쓴 금액(막대), 스스로 정하는 한도, 고를 수 있는 네 가지 길.
// 글은 짧은 이름만 두고 나머지는 그림과 숫자로 보인다. 금액은 원으로 보이고, 장부는 달러 그대로다(원은 어림).
// 월정액과 충전은 결제가 붙기 전이라 "곧 열려요"로만 보인다. 누를 수 있는 결제 단계는 없다.

type CardId = "free" | "monthly" | "topup" | "own";

const won = (krw: number) => `${Math.round(krw).toLocaleString("ko-KR")}원`;

function Ink({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>;
}
// 무료: 새싹
const IconSprout = () => <Ink><path d="M10 17v-6.5" /><path d="M10 10.5C10 7.4 7.8 5.4 4.2 5.4c0 3.3 2.2 5.1 5.8 5.1Z" /><path d="M10 8.6c0-2.7 2-4.7 5.6-4.7 0 3-2 4.7-5.6 4.7Z" /><path d="M6.4 17h7.2" /></Ink>;
// 월정액: 달력
const IconCalendar = () => <Ink><rect x="3.2" y="4.6" width="13.6" height="12" rx="2.2" /><path d="M3.2 8.6h13.6M6.8 3v3M13.2 3v3" /><path d="m7.4 12.6 1.8 1.8 3.4-3.4" /></Ink>;
// 충전: 동전에 더하기
const IconCoin = () => <Ink><circle cx="10" cy="10" r="6.8" /><path d="M10 7v6M7 10h6" /></Ink>;
// 내 AI: 플러그
const IconPlug = () => <Ink><path d="M7.2 3v3.6M12.8 3v3.6" /><path d="M5 6.6h10v2.6a5 5 0 0 1-10 0Z" /><path d="M10 14.2V17" /></Ink>;
// 월 한도: 계기판
const IconGauge = () => <Ink size={18}><path d="M3.4 14.2a6.9 6.9 0 1 1 13.2 0" /><path d="m10 11.6 3-3.6" /><circle cx="10" cy="11.8" r=".6" /></Ink>;
// 프로젝트 한도: 상자
const IconBox = () => <Ink size={18}><path d="M10 2.8 16.6 6v8L10 17.2 3.4 14V6Z" /><path d="M3.4 6 10 9.2 16.6 6M10 9.2v8" /></Ink>;
const IconStar = ({ on }: { on: boolean }) => <svg viewBox="0 0 20 20" width={18} height={18} fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" aria-hidden="true"><path d="m10 2.9 2.2 4.5 4.9.7-3.6 3.5.9 4.9-4.4-2.3-4.4 2.3.9-4.9-3.6-3.5 4.9-.7Z" /></svg>;

const CARD_ICON: Record<CardId, () => ReactNode> = { free: IconSprout, monthly: IconCalendar, topup: IconCoin, own: IconPlug };
const CARD_NAME: Record<CardId, string> = { free: "무료", monthly: "월정액", topup: "충전", own: "내 AI" };

/** 한도 한 줄: 켜고 끄기, 미는 막대, 금액 */
function LimitRow({ icon, label, value, max, step, disabled, onCommit }: { icon: ReactNode; label: string; value: number | null; max: number; step: number; disabled: boolean; onCommit: (next: number | null) => void }) {
  const [draft, setDraft] = useState<number | null>(value);
  useEffect(() => { setDraft(value); }, [value]);
  const usable = max >= step;
  const on = draft !== null;
  const shown = on ? Math.min(draft, Math.max(max, step)) : null;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const commit = (next: number | null) => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } if (next !== value) onCommit(next); };
  // 막대를 움직이는 동안에는 보내지 않고, 손을 떼거나 잠깐 멈추면 한 번 보낸다
  const later = (next: number) => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => commit(next), 700); };
  return <div className={`plan-limit ${on ? "on" : ""}`}>
    <label className="plan-limit-head">
      <span className="plan-limit-name">{icon}{label}</span>
      <b className="plan-limit-value">{shown !== null ? won(shown) : usable ? "없음" : "잔액 없음"}</b>
      <input type="checkbox" role="switch" className="plan-switch" aria-label={`${label} 켜기`} checked={on} disabled={disabled || !usable}
        onChange={(e) => { const next = e.target.checked ? (value ?? max) : null; setDraft(next); commit(next); }} />
    </label>
    {on && usable && <input type="range" className="plan-range" aria-label={`${label} 금액`} min={step} max={max} step={step} value={shown ?? max} disabled={disabled}
      style={{ "--fill": `${max > step ? ((shown ?? max) - step) / (max - step) * 100 : 100}%` } as React.CSSProperties}
      onChange={(e) => { const next = Number(e.target.value); setDraft(next); later(next); }}
      onPointerUp={() => commit(draft)} onBlur={() => commit(draft)} />}
  </div>;
}

export default function PlanPanel({ onConnect, standalone = false }: { /** "AI 연결" 탭으로 가기(내 계정 창 안에서만) */ onConnect?: () => void; standalone?: boolean }) {
  const [view, setView] = useState<PlanView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState<CardId | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    void fetch("/api/me/plan", { cache: "no-store" }).then(async (r) => { if (r.status === 403) { setHidden(true); return; } const b = await r.json(); if (!r.ok) throw new Error(b.error); if (alive.current) setView(b); }).catch((e) => setError(e instanceof Error ? e.message : "불러오지 못했어요."));
    return () => { alive.current = false; };
  }, []);
  async function send(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/me/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const b = await r.json(); if (!r.ok) throw new Error(b.error);
      if (alive.current) setView(b);
    } catch (e) {
      setError(e instanceof Error ? e.message : "바꾸지 못했어요.");
      // 받아들여지지 않은 값이 화면에 남지 않게 다시 읽는다
      void fetch("/api/me/plan", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => { if (b && alive.current) setView({ ...b }); }).catch(() => {});
    } finally { setBusy(false); }
  }
  if (hidden) return standalone ? <p className="plan-empty">참여자 계정에서 볼 수 있어요.</p> : null;
  if (!view) return error ? <p className="login-error" role="alert">{error}</p> : <p className="plan-empty">불러오는 중…</p>;

  const paid = view.tiers.find((tier) => tier.current) ?? null;
  const active: CardId = view.path === "own" ? "own" : paid ? "monthly" : "free";
  const capKrw = view.limit.monthKrw ?? view.month.usedKrw + view.balance.krw;
  const ratio = capKrw > 0 ? Math.min(1, view.month.usedKrw / capKrw) : view.month.usedKrw > 0 ? 1 : 0;
  const level = ratio >= 1 ? "full" : ratio >= 0.8 ? "near" : "ok";
  const soon = !view.paymentReady;
  const cardValue: Record<CardId, string> = {
    free: view.free.monthlyKrw > 0 ? `월 ${won(view.free.monthlyKrw)}` : "0원",
    monthly: paid ? `월 ${won(paid.priceKrw)}` : view.tiers.length ? `${won(Math.min(...view.tiers.map((t) => t.priceKrw)))}부터` : "",
    topup: view.topups.length ? `${won(Math.min(...view.topups.map((t) => t.priceKrw)))}부터` : "",
    own: "0원"
  };
  const cards: CardId[] = view.allowed ? ["free", "monthly", "topup", "own"] : ["own"];
  function pick(id: CardId) {
    setOpen((now) => (now === id ? null : id));
    if (busy) return;
    if (id === "own" && view!.path !== "own") void send({ action: "path", path: "own" });
    if (id === "free" && view!.path === "own" && view!.allowed) void send({ action: "path", path: "web" });
  }
  const saveLimit = (monthKrw: number | null, projectKrw: number | null) => void send({ action: "limit", monthKrw, projectKrw: projectKrw !== null && monthKrw !== null ? Math.min(projectKrw, monthKrw) : projectKrw });

  return <section className="plan-panel" aria-label="요금">
    <header className="plan-now">
      <span className="plan-chip">{CARD_ICON[active]()}<b>{active === "own" ? "내 AI" : view.plan.name}</b>{view.plan.until && active === "monthly" && <small>{Number(view.plan.until.slice(5))}월까지</small>}</span>
      <span className="plan-balance"><small>잔액</small><b>약 {won(view.balance.krw)}</b></span>
    </header>
    {/* 잔액이 모자라고 결제가 아직 열리지 않았을 때: 지금 할 수 있는 것을 그대로 말한다. 주 단추는 하나 */}
    {view.allowed && active !== "own" && view.low.design && <section className="plan-low" role="status" aria-label="잔액 부족" data-low={view.low.turn ? "turn" : "design"}>
      <b>{view.low.turn ? "잔액 부족 · 대장이 답할 수 없어요" : `잔액 부족 · 설계 받기는 약 ${won(view.low.designMinKrw)}부터`}</b>
      <ul>
        {/* 달마다 들어오는 무료 잔액이 있을 때만 기다리면 된다고 말한다. 없으면 기다려도 잔액은 늘지 않는다 */}
        {view.free.monthlyKrw > 0 && <li><span>기다리기</span>{view.month.resetMonth}월 {view.month.resetDay}일에 무료 {won(view.free.monthlyKrw)}이 다시 들어와요.</li>}
        <li><span>내 AI 연결</span>내 컴퓨터에 달그락 연결 앱을 켜면 내 Claude·ChatGPT 구독으로 답해요. 달그락 잔액은 들지 않아요.</li>
        {soon && view.topups[0] && <li><span>충전 알림</span>충전은 곧 열려요. 열리면 가입한 메일로 알려 드려요.</li>}
      </ul>
      <div className="plan-low-acts">
        {onConnect && <button type="button" className="plan-low-main" onClick={onConnect}>내 AI 연결</button>}
        {soon && view.topups[0] && <button type="button" disabled={busy || view.topups.some((t) => t.wished)} onClick={() => void send({ action: "wish", id: view.topups[0].id })}>{view.topups.some((t) => t.wished) ? "알림 신청됨" : "알림 받기"}</button>}
      </div>
    </section>}
    {view.plan.next && <p className="plan-next">{view.month.resetMonth}월 {view.month.resetDay}일부터 <b>{view.plan.nextName}</b><button type="button" disabled={busy} onClick={() => void send({ action: "cancel", undo: true })}>취소</button></p>}
    {!view.allowed && <p className="plan-note">이 계정은 내 AI로만 써요.</p>}

    <div className="plan-meter">
      <div className="plan-meter-head"><span>이번 달</span><span className="plan-meter-num"><b>{won(view.month.usedKrw)}</b>{capKrw > 0 && <small> / {won(capKrw)}</small>}</span></div>
      <div className={`plan-bar ${level}`} role="progressbar" aria-label="이번 달 사용" aria-valuemin={0} aria-valuemax={capKrw} aria-valuenow={Math.min(view.month.usedKrw, capKrw)} aria-valuetext={`${won(view.month.usedKrw)} / ${won(capKrw)}`}><i style={{ width: `${ratio * 100}%` }} /></div>
      <div className="plan-meter-foot"><small>{level === "full" && view.limit.monthKrw !== null && <b className="plan-hit">한도 도달 · </b>}{view.month.resetMonth}월 {view.month.resetDay}일 초기화</small><small>{view.mock ? "연습 모드" : ""}</small></div>
    </div>

    {view.allowed && <div className="plan-limits" role="group" aria-label="한도">
      <LimitRow icon={<IconGauge />} label="월 한도" value={view.limit.monthKrw} max={view.limit.maxKrw} step={view.limit.stepKrw} disabled={busy} onCommit={(next) => saveLimit(next, view.limit.projectKrw)} />
      <LimitRow icon={<IconBox />} label="프로젝트 한도" value={view.limit.projectKrw} max={view.limit.monthKrw ?? view.limit.maxKrw} step={view.limit.stepKrw} disabled={busy} onCommit={(next) => saveLimit(view.limit.monthKrw, next)} />
    </div>}
    {error && <p className="login-error" role="alert">{error}</p>}

    <div className="plan-cards">
      {cards.map((id) => { const isSoon = soon && (id === "monthly" || id === "topup") && active !== id; return <button key={id} type="button" className={`plan-card ${active === id ? "active" : ""} ${open === id ? "open" : ""} ${isSoon ? "soon" : ""}`} aria-pressed={active === id} aria-expanded={id === "monthly" || id === "topup" ? open === id : undefined} onClick={() => pick(id)}>
        <span className="plan-card-icon">{CARD_ICON[id]()}</span>
        <b>{CARD_NAME[id]}</b>
        <span className="plan-card-value">{cardValue[id]}</span>
        {active === id ? <em className="plan-badge on">사용 중</em> : isSoon ? <em className="plan-badge">곧 열려요</em> : null}
      </button>; })}
    </div>

    {open === "monthly" && view.allowed && <ul className="plan-options" aria-label="월정액">
      {view.tiers.map((tier) => <li key={tier.id} className={tier.current ? "current" : ""}>
        <span><b>{tier.name}</b><small>AI 약 {won(tier.allowanceKrw)}</small></span>
        <span className="plan-price">월 {won(tier.priceKrw)}</span>
        {tier.current
          ? view.plan.next ? <em className="plan-badge">해지 예정</em> : <button type="button" className="plan-text" disabled={busy} onClick={() => void send({ action: "cancel", undo: false })}>해지</button>
          : <button type="button" className={`plan-star ${tier.wished ? "on" : ""}`} aria-pressed={tier.wished} aria-label={`${tier.name} 관심`} disabled={busy} onClick={() => void send({ action: "wish", id: tier.id })}><IconStar on={tier.wished} /></button>}
      </li>)}
      {soon && <li className="plan-options-note"><small>곧 열려요. 별을 누르면 관심으로 남아요.</small></li>}
    </ul>}
    {open === "topup" && view.allowed && <ul className="plan-options" aria-label="충전">
      {view.topups.map((item) => <li key={item.id}>
        <span><b>{won(item.priceKrw)}</b><small>AI 약 {won(item.creditKrw)}</small></span>
        <button type="button" className={`plan-star ${item.wished ? "on" : ""}`} aria-pressed={item.wished} aria-label={`${won(item.priceKrw)} 충전 관심`} disabled={busy} onClick={() => void send({ action: "wish", id: item.id })}><IconStar on={item.wished} /></button>
      </li>)}
      {soon && <li className="plan-options-note"><small>곧 열려요. 충전한 잔액은 사라지지 않아요.</small></li>}
    </ul>}
    {open === "free" && view.allowed && <p className="plan-note">{view.free.monthlyKrw > 0 ? `매달 1일에 약 ${won(view.free.monthlyKrw)}이 들어와요. 안 쓴 만큼은 다음 달로 넘어가지 않아요.` : "가입할 때 받은 잔액으로 써요."}</p>}
    {open === "own" && <p className="plan-note">내 AI 앱으로 대화해요. 달그락 잔액은 줄지 않아요.{onConnect && <button type="button" className="plan-text" onClick={onConnect}>연결 방법</button>}</p>}

    {view.allowed && active !== "own" && <p className="plan-note">잔액은 대장과 대화할 때 조금씩 줄어요. 다 쓰면 대장의 답이 멈추고, 만든 것은 그대로 남아요.</p>}
    <p className="plan-foot"><small>금액은 어림한 값이에요.</small></p>
  </section>;
}
