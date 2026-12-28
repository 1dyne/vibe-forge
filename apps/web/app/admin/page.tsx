"use client";
import { FormEvent, useEffect, useState } from "react";
import Keyring from "./keyring";
import AdminSuggestions from "./suggestions";

type User = { id: string; name: string; webAi: boolean; aiPath?: "web" | "own"; webFirst?: boolean; credit?: { balanceUsd: number; spentUsd: number }; createdAt: string; revokedAt: string | null; source?: "operator" | "signup"; auth?: "password" | "google" | "link"; email?: string; emailVerifiedAt?: string | null; lock?: "password" | "server" | "link"; planNow?: PlanNow };
type PlanNow = { tier: string; name: string; until: string | null; next: string | null; monthUsd: number; limit: { monthKrw?: number; projectKrw?: number } | null; wish: string[] };
type Plans = { tiers: Array<{ id: string; name: string; priceKrw: number; allowanceUsd: number }>; freeMonthlyUsd: number; usdKrw: number };
type Invite = { id: string; label: string; maxUses: number; used: number; expiresAt: string | null; createdAt: string; disabledAt: string | null };
type InviteState = { mode: "closed" | "invite" | "open"; joinUrl: string; invites: Invite[] };
type Issued = { name: string; connectorUrl: string; dashboardUrl: string };
type Spend = { today: number; month: number; sharedToday?: number; sharedMonth?: number; absorbedToday?: number; absorbedMonth?: number; turnsToday: number; reserved: number; activeTurns: number; caps: { dayUsd: number; monthUsd: number; turnsPer10Min: number }; alerts: Array<{ at: string; kind: string; detail: string }>; model: string | null; live: boolean };
const KIND: Record<string, string> = { day_cap: "하루 상한", month_cap: "한 달 상한", price_unknown: "모델·값 설정 없음", model_error: "모델 호출 실패", no_answer: "답 없는 턴" };

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return <div><small>{label}</small><div className="copy-row"><code>{value}</code><button type="button" onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? "복사됨" : "복사"}</button></div></div>;
}

export default function AdminPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [name, setName] = useState("");
  const [webAi, setWebAi] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => fetch("/api/admin/users", { cache: "no-store" }).then(async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b.error); setUsers(b.users); setPlans(b.plans ?? null); }).catch((e) => setError(e instanceof Error ? e.message : "불러오지 못했습니다."));
  const [inviteState, setInviteState] = useState<InviteState | null>(null);
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteUses, setInviteUses] = useState(50);
  const [inviteDays, setInviteDays] = useState(14);
  const [issuedCode, setIssuedCode] = useState<{ label: string; code: string } | null>(null);
  const loadInvites = () => fetch("/api/admin/invites", { cache: "no-store" }).then(async (r) => { const b = await r.json(); if (r.ok) setInviteState(b); }).catch(() => {});
  // 웹 안의 AI: 전체 지출과 상한, 참여자 잔액 더하기(결제 연동 전의 충전 자리)
  const [spend, setSpend] = useState<Spend | null>(null);
  const [topup, setTopup] = useState<Record<string, string>>({});
  const loadSpend = () => fetch("/api/admin/web-ai", { cache: "no-store" }).then(async (r) => { if (r.ok) setSpend(await r.json()); }).catch(() => {});
  async function addCredit(user: User) {
    const usd = Number(topup[user.id]); if (!Number.isFinite(usd) || usd === 0) { setError("더할 금액(달러)을 넣어 주세요. 빼려면 음수로 넣어요."); return; }
    setError(""); const r = await fetch(`/api/admin/users/${user.id}/credit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ usd, note: "운영자가 더함" }) }); const b = await r.json();
    if (!r.ok) setError(b.error); else { setTopup((t) => ({ ...t, [user.id]: "" })); await load(); }
  }
  // 요금제: 결제가 붙기 전에는 운영자만 월정액을 줄 수 있다. 올리기는 바로, 낮추기·무료는 다음 달 1일부터.
  const [plans, setPlans] = useState<Plans | null>(null);
  const [planPick, setPlanPick] = useState<Record<string, { tier?: string; months?: string }>>({});
  const tierLabel = (id: string) => (id === "free" ? "무료" : plans?.tiers.find((t) => t.id === id)?.name ?? id);
  async function assignPlan(user: User) {
    const pick = planPick[user.id] ?? {};
    const tier = pick.tier ?? user.planNow?.tier ?? "free";
    const months = pick.months ? Number(pick.months) : null;
    if (months !== null && (!Number.isInteger(months) || months < 1 || months > 24)) { setError("기간은 1~24달로 넣어 주세요. 비우면 바꿀 때까지 이어져요."); return; }
    setError(""); const r = await fetch(`/api/admin/users/${user.id}/plan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tier, months }) }); const b = await r.json();
    if (!r.ok) setError(b.error); else { setPlanPick((p) => ({ ...p, [user.id]: {} })); await load(); }
  }
  useEffect(() => { void load(); void loadInvites(); void loadSpend(); }, []);
  async function createCode(e: FormEvent) {
    e.preventDefault(); if (!inviteLabel.trim() || busy) return; setBusy(true); setError("");
    try {
      const r = await fetch("/api/admin/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: inviteLabel.trim(), maxUses: inviteUses, days: inviteDays || null }) });
      const b = await r.json(); if (!r.ok) throw new Error(b.error);
      setIssuedCode({ label: b.invite.label, code: b.code }); setInviteLabel(""); await loadInvites();
    } catch (err) { setError(err instanceof Error ? err.message : "만들지 못했습니다."); } finally { setBusy(false); }
  }
  async function stopCode(id: string) {
    const r = await fetch(`/api/admin/invites/${id}`, { method: "DELETE" }); const b = await r.json();
    if (!r.ok) setError(b.error); else await loadInvites();
  }
  async function create(e: FormEvent) {
    e.preventDefault(); if (!name.trim() || busy) return; setBusy(true); setError("");
    try {
      const r = await fetch("/api/admin/users", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim(), webAi }) });
      const b = await r.json(); if (!r.ok) throw new Error(b.error);
      setIssued({ name: b.user.name, connectorUrl: b.connectorUrl, dashboardUrl: b.dashboardUrl }); setName(""); setWebAi(false); await load();
    } catch (err) { setError(err instanceof Error ? err.message : "만들지 못했습니다."); } finally { setBusy(false); }
  }
  async function patch(id: string, body: Record<string, unknown>) {
    setError("");
    const r = await fetch(`/api/admin/users/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const b = await r.json(); if (!r.ok) setError(b.error); else await load();
  }
  async function erase(user: User) {
    if (!confirm(`${user.name}님의 링크와 모든 프로젝트 기록을 삭제할까요? 되돌릴 수 없어요.`)) return;
    setError("");
    const r = await fetch(`/api/admin/users/${user.id}`, { method: "DELETE" });
    const b = await r.json();
    if (!r.ok) setError(b.error); else await load();
  }
  return <main className="admin-shell">
    <header><h1>참여자 관리</h1><a href="#suggestions">건의 ↓</a> <a href="/admin/find#entries">입구별 가입 흐름 →</a> <a href="/">← 대장간으로</a></header>
    {error && <div role="alert" className="error-banner">{error}</div>}
    <section className="admin-card">
      <h2>웹 안의 AI 지출</h2>
      {spend ? <>
        <div className="admin-spend"><div><small>오늘</small><b>${spend.today.toFixed(2)}</b><small>상한 ${spend.caps.dayUsd} · {spend.turnsToday}턴</small></div><div><small>이번 달</small><b>${spend.month.toFixed(2)}</b><small>상한 ${spend.caps.monthUsd}</small></div><div><small>공용 캐시 쓰기</small><b>${(spend.sharedMonth ?? 0).toFixed(2)}</b><small>이번 달 · 오늘 ${(spend.sharedToday ?? 0).toFixed(2)}</small></div><div><small>답 없는 턴</small><b>${(spend.absorbedMonth ?? 0).toFixed(2)}</b><small>이번 달 · 오늘 ${(spend.absorbedToday ?? 0).toFixed(2)}</small></div><div><small>진행 중</small><b>{spend.activeTurns}턴</b><small>잡아 둔 금액 ${spend.reserved.toFixed(2)}</small></div><div><small>모델</small><b style={{ fontSize: 13 }}>{spend.live ? spend.model ?? "설정 없음" : "연습 모드(mock)"}</b><small>계정당 10분에 {spend.caps.turnsPer10Min}턴</small></div></div>
        <p className="muted">공용 캐시 쓰기는 모든 사용자에게 같은 도구 목록·지침을 캐시에 새로 쓴 값이에요. 사용자 잔액에서 빼지 않고 운영자가 내며, 위의 오늘·이번 달 지출에 들어 있어요.</p>
        <p className="muted">답 없는 턴은 사람에게 쓸 답을 내지 못하고 끝난 턴이에요. 그 비용은 사용자 잔액에서 빼지 않고 운영자가 내며, 아래 기록에 남아요.</p>
        <p className="muted">상한은 Railway 변수 <code>WEB_AI_SPEND_CAP_DAY_USD</code>, <code>WEB_AI_SPEND_CAP_MONTH_USD</code>로 바꿔요. 상한에 닿으면 새 턴을 막고 아래에 남아요.</p>
        {spend.alerts.length > 0 ? <table className="user-table"><thead><tr><th>언제</th><th>무엇</th><th>내용</th></tr></thead><tbody>{spend.alerts.map((a, i) => <tr key={i}><td>{new Date(a.at).toLocaleString("ko-KR")}</td><td>{KIND[a.kind] ?? a.kind}</td><td><small>{a.detail}</small></td></tr>)}</tbody></table> : <p className="muted">상한에 닿은 기록이 없어요.</p>}
      </> : <p className="muted">불러오는 중…</p>}
    </section>
    <section className="admin-card">
      <h2>참여자 초대</h2>
      <form className="admin-form" onSubmit={create}>
        <input type="text" aria-label="참여자 이름" placeholder="이름 (예: 주최측 김OO)" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <label><input type="checkbox" checked={webAi} onChange={(e) => setWebAi(e.target.checked)} />웹 안의 AI 대화도 허용 <small>(내 API 비용)</small></label>
        <button className="primary" disabled={busy || !name.trim()}>링크 만들기</button>
      </form>
      {issued && <div className="issued">
        <p><strong>{issued.name}</strong>님 링크예요. 이 화면을 벗어나면 다시 볼 수 없으니 지금 전달해주세요.</p>
        <CopyRow label="① 대시보드 링크 (비밀, 본인에게만) — 열면 바로 로그인되고, 기록을 여는 열쇠예요" value={issued.dashboardUrl} />
        <CopyRow label="② Claude 커넥터 주소 (공개) — claude.ai 설정 → 커넥터 → 커스텀 커넥터 추가 → 연결 → 허용" value={issued.connectorUrl} />
      </div>}
    </section>
    <section className="admin-card">
      <h2>가입 코드</h2>
      <p className="muted">가입 방식: <b>{inviteState?.mode === "open" ? "누구나 가입" : inviteState?.mode === "invite" ? "초대 코드로 가입" : "닫힘 (위의 링크 만들기만 가능)"}</b> · Railway 변수 <code>SIGNUP_MODE</code>(closed / invite / open)로 바꿔요.{inviteState && inviteState.mode !== "closed" && <> 가입 주소: <code>{inviteState.joinUrl}</code></>}</p>
      <form className="admin-form" onSubmit={createCode}>
        <input type="text" aria-label="코드 이름" placeholder="코드 이름 (예: 11월 강연)" value={inviteLabel} maxLength={60} onChange={(e) => setInviteLabel(e.target.value)} />
        <label>사용 횟수 <input type="number" min={1} max={1000} value={inviteUses} onChange={(e) => setInviteUses(Number(e.target.value))} /></label>
        <label>기간(일) <input type="number" min={1} max={365} value={inviteDays} onChange={(e) => setInviteDays(Number(e.target.value))} /></label>
        <button className="primary" disabled={busy || !inviteLabel.trim()}>코드 만들기</button>
      </form>
      {issuedCode && <div className="issued"><p><strong>{issuedCode.label}</strong> 코드예요. 다시 볼 수 없으니 지금 전달해주세요.</p><CopyRow label="초대 코드" value={issuedCode.code} /></div>}
      {!!inviteState?.invites.length && <table className="user-table"><thead><tr><th>이름</th><th>사용</th><th>만료</th><th></th></tr></thead><tbody>
        {inviteState.invites.map((i) => <tr key={i.id}><td className={i.disabledAt ? "revoked" : ""}>{i.label}</td><td>{i.used}/{i.maxUses}</td><td>{i.expiresAt ? new Date(i.expiresAt).toLocaleDateString("ko-KR") : "없음"}</td><td>{i.disabledAt ? <small>중지됨</small> : <button onClick={() => void stopCode(i.id)}>중지</button>}</td></tr>)}
      </tbody></table>}
    </section>
    <section className="admin-card">
      <h2>참여자에게 보낼 안내</h2>
      <ol className="admin-steps">
        <li>claude.ai → 설정 → 커넥터 → <b>커스텀 커넥터 추가</b>에서 ② 주소를 붙여넣고 이름을 “달그락 대장간”으로 저장한 뒤 <b>연결</b>을 눌러요. 뜨는 창에 ① 링크를 붙여넣어 로그인하고 <b>허용</b>해요.</li>
        <li>새 대화에서 + 버튼 → 커넥터 목록에서 달그락 대장간을 켜요.</li>
        <li>“달그락 대장간으로 ○○ 만들고 싶어. 프로젝트로 시작해줘”라고 말해요.</li>
        <li>① 링크로 대시보드를 열어두면 Claude가 정리한 설계·회로·할 일이 자동으로 쌓여요. 회로와 3D 승인은 대시보드에서 직접 눌러요.</li>
      </ol>
    </section>
    <section className="admin-card">
      <h2>참여자 {users.filter((u) => !u.revokedAt).length}명</h2>
      <p className="muted">참여자의 프로젝트는 각자의 링크로만 열리게 암호화돼 있어 여기서도, 서버에서도 볼 수 없어요. 링크를 잃어버린 참여자의 기록은 복구할 수 없고, 삭제만 할 수 있어요.</p>
      {plans && <p className="muted">요금제: 무료(달마다 ${plans.freeMonthlyUsd}){plans.tiers.map((t) => ` · ${t.name} ${t.priceKrw.toLocaleString("ko-KR")}원(달마다 $${t.allowanceUsd})`).join("")}. 결제가 붙기 전에는 여기서만 월정액을 줄 수 있어요. 올리면 바로 바뀌고 이번 달 제공분의 차액이 들어가요. 낮추거나 무료로 돌리면 다음 달 1일부터 바뀌어요. 기간을 비우면 바꿀 때까지 이어져요.</p>}
      <table className="user-table"><thead><tr><th>이름</th><th>웹 AI</th><th>잔액</th><th>요금제</th><th>만든 날</th><th></th></tr></thead><tbody>
        {users.map((u) => <tr key={u.id}>
          <td className={u.revokedAt ? "revoked" : ""}>{u.name}<br /><small>{u.email ?? "개인 링크"}{u.auth === "google" ? " · 구글" : u.auth === "password" ? " · 이메일" : ""}{u.email && !u.emailVerifiedAt ? " · 인증 대기" : ""}{u.lock === "server" ? " · 서버 보관 잠금" : u.lock === "password" ? " · 비밀번호 잠금" : ""}</small></td>
          <td><label><input type="checkbox" checked={u.webAi} disabled={!!u.revokedAt} onChange={(e) => void patch(u.id, { webAi: e.target.checked })} /> 허용</label>{u.webAi && u.aiPath === "own" && !u.webFirst && <><br /><small>본인이 내 AI 선택</small></>}</td>
          <td><b>${(u.credit?.balanceUsd ?? 0).toFixed(2)}</b><br /><small>쓴 금액 ${(u.credit?.spentUsd ?? 0).toFixed(2)}</small>{!u.revokedAt && <div className="admin-credit"><input type="number" step="0.5" aria-label={`${u.name} 잔액에 더할 달러`} placeholder="$" value={topup[u.id] ?? ""} onChange={(e) => setTopup((t) => ({ ...t, [u.id]: e.target.value }))} /><button onClick={() => void addCredit(u)}>더하기</button></div>}</td>
          <td>{u.planNow && <><b>{u.planNow.name}</b>{u.planNow.until && <small> · {u.planNow.until}까지</small>}{u.planNow.next && <small> · 다음 달부터 {tierLabel(u.planNow.next)}</small>}<br />
            <small>이번 달 ${u.planNow.monthUsd.toFixed(2)}{plans ? ` (약 ${Math.round(u.planNow.monthUsd * plans.usdKrw).toLocaleString("ko-KR")}원)` : ""} · 한도 {u.planNow.limit?.monthKrw != null ? `월 ${u.planNow.limit.monthKrw.toLocaleString("ko-KR")}원` : "없음"}{u.planNow.limit?.projectKrw != null ? ` · 프로젝트 ${u.planNow.limit.projectKrw.toLocaleString("ko-KR")}원` : ""}{u.planNow.wish.length > 0 ? ` · 관심 ${u.planNow.wish.join(", ")}` : ""}</small>
            {!u.revokedAt && plans && <div className="admin-credit"><select aria-label={`${u.name} 요금제`} value={planPick[u.id]?.tier ?? u.planNow.tier} onChange={(e) => setPlanPick((p) => ({ ...p, [u.id]: { ...p[u.id], tier: e.target.value } }))}><option value="free">무료</option>{plans.tiers.map((t) => <option key={t.id} value={t.id}>{t.name} · ${t.allowanceUsd}/달</option>)}</select><input type="number" min={1} max={24} aria-label={`${u.name} 요금제 기간(달)`} placeholder="달" value={planPick[u.id]?.months ?? ""} onChange={(e) => setPlanPick((p) => ({ ...p, [u.id]: { ...p[u.id], months: e.target.value } }))} /><button onClick={() => void assignPlan(u)}>정하기</button></div>}</>}</td>
          <td>{new Date(u.createdAt).toLocaleDateString("ko-KR")}</td>
          <td>{u.revokedAt ? <small>중지됨</small> : <button onClick={() => { if (confirm(`${u.name}님의 커넥터와 대시보드 링크를 중지할까요? 되돌릴 수 없어요.`)) void patch(u.id, { revoke: true }); }}>링크 중지</button>} <button onClick={() => void erase(u)}>기록 삭제</button></td>
        </tr>)}
        {!users.length && <tr><td colSpan={6} className="muted">아직 초대한 참여자가 없어요.</td></tr>}
      </tbody></table>
    </section>
    <AdminSuggestions />
    <Keyring />
  </main>;
}
