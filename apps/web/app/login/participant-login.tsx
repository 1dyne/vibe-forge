"use client";
import { FormEvent, useState } from "react";

export default function ParticipantLogin({ next, google, unlock, canJoin, emailOpen, startByEmail = false, noAccount = false, googleHint = null }: {
  next: string; google: boolean; unlock: boolean; canJoin: boolean;
  /** 이메일 가입을 받고 있는지(가입 화면과 같은 조건). 닫혀 있으면 큰 버튼 대신 작은 글 링크만 둔다 */
  emailOpen: boolean;
  /** "이 이메일은 이메일·비밀번호로 가입돼 있어요"처럼 이메일 칸을 바로 써야 하는 안내와 함께 열렸을 때 */
  startByEmail?: boolean;
  /** 방금 구글로 로그인했는데 그 계정으로 가입한 기록이 없어 돌아왔을 때 */
  noAccount?: boolean;
  /** 그때 방금 쓴 구글 계정 주소(본인에게만 보인다) */
  googleHint?: string | null;
}) {
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [byEmail, setByEmail] = useState(startByEmail);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const [info, setInfo] = useState("");

  async function post(url: string, body: unknown) {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error), { code: data.code });
    return data;
  }
  async function login(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(""); setInfo(""); setUnverified(false);
    try {
      const data = await post(unlock ? "/api/auth/unlock" : "/api/auth/login", unlock ? { password, next } : { email: email.trim(), password, remember, next });
      window.location.assign(data.next ?? "/");
    } catch (err) {
      const e = err as Error & { code?: string };
      setError(e.message); setUnverified(e.code === "unverified"); setBusy(false);
    }
  }
  async function forgot(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(""); setInfo("");
    try {
      await post("/api/auth/forgot", { email: email.trim() });
      setInfo("가입된 이메일이면 비밀번호를 다시 만드는 메일을 보냈어요. 메일함(스팸함 포함)을 확인해주세요.");
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function resend() {
    try { await post("/api/auth/resend", { email: email.trim() }); setInfo("인증 메일을 다시 보냈어요."); setError(""); setUnverified(false); }
    catch (err) { setError((err as Error).message); }
  }

  if (unlock) return <form className="join-form" onSubmit={login}>
    <p>구글로 확인됐어요. 이 계정은 기록이 비밀번호로 잠겨 있어서, 내 비밀번호를 한 번 더 입력해주세요.</p>
    {error && <p className="login-error" role="alert">{error}</p>}
    <label htmlFor="unlock-password">비밀번호</label>
    <input id="unlock-password" type="password" value={password} autoFocus required onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
    <button disabled={busy || !password}>{busy ? "여는 중…" : "내 대장간 열기"}</button>
  </form>;

  if (mode === "forgot") return <form className="join-form" onSubmit={forgot}>
    <p>가입한 이메일을 넣으면 비밀번호를 다시 만드는 링크를 보내드려요. 내 기록을 그대로 열려면 가입할 때 받은 <b>복구 코드</b>가 필요해요.</p>
    {error && <p className="login-error" role="alert">{error}</p>}
    {info && <p className="notice" role="status">{info}</p>}
    <label htmlFor="forgot-email">이메일</label>
    <input id="forgot-email" type="email" value={email} required onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
    <button disabled={busy || !email.trim()}>{busy ? "보내는 중…" : "메일 받기"}</button>
    <button type="button" className="link-button" onClick={() => { setMode("login"); setInfo(""); setError(""); }}>← 로그인으로</button>
  </form>;

  // 구글이 켜져 있으면 구글을 먼저 둔다. 이메일 가입을 받고 있으면 같은 크기의 버튼으로 펼치고,
  // 받지 않으면 버튼을 없애고 예전에 이메일로 가입한 사람이 들어올 작은 글 링크만 남긴다.
  return <form className="join-form" onSubmit={login}>
    {/* 다른 구글 계정으로 가입했을 때가 많다. 가입 화면으로 보내 버리지 않고, 방금 쓴 계정을
        보여 주고 계정을 바꿔 보게 한다. 휴대폰에서 쓰던 계정과 같아야 같은 기록이 열린다. */}
    {noAccount && <div className="notice" role="status">
      {googleHint && <p>방금 쓴 구글 계정은 <b>{googleHint}</b> 이에요.</p>}
      <p><small>휴대폰에서 쓰던 것과 같은 구글 계정인지 확인해 주세요. 구글 계정이 여러 개면 로그인 창에서 계정을 골라야 해요. 예전 개인 링크로 쓰던 계정이라면 그 링크로 들어와 ⚙ 내 계정에서 이메일·비밀번호를 정해 두면 다른 기기에서도 로그인할 수 있어요.</small></p>
    </div>}
    {error && <p className="login-error" role="alert">{error}</p>}
    {unverified && <button type="button" onClick={() => void resend()}>인증 메일 다시 받기</button>}
    {info && <p className="notice" role="status">{info}</p>}
    <div className={"join-methods" + (google && emailOpen ? " two" : "")}>
      {google && <a className="join-method google" href={`/api/auth/google/start?intent=login&next=${encodeURIComponent(next)}`}>구글로 로그인</a>}
      {google && emailOpen && <button type="button" className={"join-method" + (byEmail ? " on" : "")} aria-expanded={byEmail} onClick={() => setByEmail((v) => !v)}>이메일로 로그인</button>}
    </div>
    {google && !emailOpen && !byEmail && <button type="button" className="link-button login-email-link" aria-expanded={false} onClick={() => setByEmail(true)}>이메일로 가입했다면 여기로</button>}
    {(byEmail || !google) && <div className="join-email-fields">
      <label htmlFor="login-email">이메일</label>
      <input id="login-email" type="email" value={email} required onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      <label htmlFor="login-password">비밀번호</label>
      <input id="login-password" type="password" value={password} required onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      <label className="remember-session"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />로그인 유지 <small>30일 · 내 기기에서만</small></label>
      <button disabled={busy || !email.trim() || !password}>{busy ? "로그인하는 중…" : "로그인"}</button>
      <button type="button" className="link-button" onClick={() => { setMode("forgot"); setError(""); }}>비밀번호를 잊었어요</button>
    </div>}
    {canJoin && <p className="login-links">{noAccount ? <>가입한 적이 없다면 <a href="/join?google=consent">이 구글 계정으로 새로 가입하기</a></> : <>처음이라면 <a href="/join">가입하기</a></>}</p>}
  </form>;
}
