"use client";
import { useInAppBrowser } from "../intro-kit";
import { useEffect, FormEvent, useState } from "react";
import GoogleNotice from "../google-notice";
import RecoveryCode from "../recovery-code";
import InAppNotice from "./in-app-notice";
import { currentEntry, rememberEntry, track, type Entry } from "../find/track";

/** 가입 버튼을 누른 입구. 가입을 마치고 처음 들어온 화면(/welcome)이 이것을 보고 "가입"을 한 번 센다. */
export const SIGNUP_PENDING_KEY = "dalgrak_signup_pending";

type Done = { name: string; email: string; recoveryCode: string };

export default function JoinForm({ needsCode, google, email: emailOpen, askGoogleConsent, seedIdea = null, serverInApp = null, entryParam = null }: { needsCode: boolean; google: boolean; /** 이메일 가입을 화면에 내놓을지(가입을 열었고 메일 발송 설정이 있을 때만) */ email: boolean; askGoogleConsent: boolean; /** 온보딩에서 들고 온 아이디어 */ seedIdea?: string | null; /** 서버가 사용자 에이전트로 본 앱 속 브라우저 */ serverInApp?: string | null; /** ?entry= 로 넘어온 입구 */ entryParam?: Entry | null }) {
  // 가입 방법은 같은 크기의 버튼 둘로 고른다. 이메일을 고르면 그때 입력 칸이 열린다.
  const [byEmail, setByEmail] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [age14, setAge14] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(askGoogleConsent ? "구글로 가입하려면 아래 안내를 확인하고 동의해주세요." : "");
  const [notice, setNotice] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [saved, setSaved] = useState(false);
  const [resent, setResent] = useState("");
  const agreedAll = age14 && terms && privacy;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !emailOpen || !byEmail) return;
    if (password !== confirm) { setError("비밀번호 확인이 일치하지 않아요."); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim(), email: email.trim(), password, ...(needsCode ? { inviteCode: code.trim() } : {}), agreeTerms: terms, agreePrivacy: privacy, age14 }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setDone(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "가입하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }
  // 온보딩에서 들고 온 아이디어 쪽지를 가입이 끝날 때까지 이 브라우저에 맡겨 둔다.
  useEffect(() => { try { const seed = new URLSearchParams(window.location.search).get("seed"); if (seed) localStorage.setItem("dalgrak_seed", seed); } catch { /* 없어도 가입은 된다 */ } }, []);
  const clientInApp = useInAppBrowser();
  const inApp = clientInApp ?? serverInApp;
  const [entry, setEntry] = useState<Entry>(entryParam ?? "main");
  useEffect(() => {
    const e = entryParam ?? currentEntry("main");
    rememberEntry(e); setEntry(e);
    track("join_view", { entry: e, inApp: Boolean(serverInApp), seed: Boolean(seedIdea) });
  }, [entryParam, serverInApp, seedIdea]);
  function openGoogle() {
    track(inApp ? "join_inapp_google" : "join_google", inApp ? { entry, app: inApp } : { entry });
    if (!agreedAll) { setError("구글로 가입할 때도 만 14세 이상 확인과 약관·개인정보 동의가 필요해요."); return; }
    if (needsCode && !code.trim()) { setError("초대 코드를 먼저 입력해주세요."); return; }
    setError("");
    try { localStorage.setItem(SIGNUP_PENDING_KEY, entry); } catch { /* 못 적어도 가입은 된다 */ }
    continueGoogle();
  }
  function continueGoogle() {
    // 가입을 마치면 환영 화면으로 간다(마을 소개, 홈 화면에 추가, 내 아이디어로 시작).
    // 다른 곳에서 가입하러 온 사람은 가입 뒤 그곳으로 돌려보낸다.
    const back = new URLSearchParams(window.location.search).get("next");
    const params = new URLSearchParams({ intent: "signup", agree: "1", next: back && /^\/(?!\/)[\w\-./]*$/.test(back) ? back : "/welcome" });
    if (name.trim()) params.set("name", name.trim());
    if (needsCode) params.set("invite", code.trim());
    window.location.assign(`/api/auth/google/start?${params}`);
  }
  async function resend() {
    if (!done) return;
    const response = await fetch("/api/auth/resend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: done.email }) });
    setResent(response.ok ? "인증 메일을 다시 보냈어요." : (await response.json()).error);
  }

  if (done) return <div className="join-issued">
    <p><strong>{done.name}</strong>님, 가입 신청이 됐어요. 두 가지만 하면 끝나요.</p>
    <p><b>1. 복구 코드 저장하기</b></p>
    <RecoveryCode code={done.recoveryCode} onSaved={setSaved} />
    <p><b>2. 메일함에서 인증하기</b></p>
    <p className={saved ? "" : "muted"}><b>{done.email}</b>로 인증 메일을 보냈어요. 메일의 버튼을 누르면 로그인할 수 있어요. 메일이 안 보이면 스팸함도 확인해주세요.</p>
    <div className="delete-actions"><button type="button" disabled={!saved} onClick={() => void resend()}>인증 메일 다시 받기</button><a className={`join-continue${saved ? "" : " disabled"}`} aria-disabled={!saved} href={saved ? "/login" : undefined}>로그인 화면으로</a></div>
    {resent && <p className="muted" role="status">{resent}</p>}
  </div>;

  return <>
    {inApp && <InAppNotice app={inApp} entry={entry} hasSeed={Boolean(seedIdea)} />}
    <form onSubmit={submit} className="join-form">
      {seedIdea ? <div className="join-seed"><small>가입하면 이 아이디어의 조립 설명서를 만들어요</small><b>“{seedIdea.length > 90 ? `${seedIdea.slice(0, 90)}…` : seedIdea}”</b><span>3D 완성품 모습, 따라 할 조립 순서, 부품 목록과 어림 비용을 한 장에 받아요.</span></div>
        : <p>아이디어를 넣으면 달그락들이 내 물건의 조립 설명서를 만들어요.</p>}
      {error && <p className="login-error" role="alert">{error}</p>}
      <label htmlFor="join-name">별명 <small>(다른 사람에게 보이지 않아요. 실명 대신 별명을 권해요)</small></label>
      <input id="join-name" value={name} maxLength={30} required onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
      {needsCode && <><label htmlFor="join-code">초대 코드</label><input id="join-code" value={code} maxLength={40} required onChange={(e) => setCode(e.target.value)} autoComplete="off" /></>}
      <label className="remember-session"><input type="checkbox" checked={age14} onChange={(e) => setAge14(e.target.checked)} />만 14세 이상이에요</label>
      <label className="remember-session"><input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} /><span><a href="/terms" target="_blank">이용약관</a>에 동의해요 (필수)</span></label>
      <label className="remember-session"><input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} /><span><a href="/privacy" target="_blank">개인정보 수집·이용</a>에 동의해요 (필수)</span></label>
      {!google && !emailOpen && <p className="notice">지금은 가입 방법을 준비하고 있어요. 운영자에게 문의해주세요.</p>}
      <div className={"join-methods" + (google && emailOpen ? " two" : "")}>
        {google && <button type="button" className={"join-method google" + (inApp ? " inapp" : "")} onClick={openGoogle}>{inApp ? "그래도 여기서 구글로 가입해 보기" : "구글로 가입하기"}</button>}
        {emailOpen && <button type="button" className={"join-method" + (byEmail ? " on" : "")} aria-expanded={byEmail} onClick={() => setByEmail((v) => !v)}>이메일로 가입하기</button>}
      </div>
      {google && emailOpen && <p className="muted"><small>구글은 빠르고, 이메일은 내 기록이 내 비밀번호로 잠겨 운영자도 볼 수 없어요.</small></p>}
      {emailOpen && byEmail && <div className="join-email-fields">
      <label htmlFor="join-email">이메일</label>
      <input id="join-email" type="email" value={email} maxLength={254} required={byEmail} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      <label htmlFor="join-password">비밀번호 <small>(10자 이상)</small></label>
      <input id="join-password" type="password" value={password} minLength={10} maxLength={200} required={byEmail} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      <label htmlFor="join-confirm">비밀번호 확인</label>
      <input id="join-confirm" type="password" value={confirm} maxLength={200} required={byEmail} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        <button type="submit" disabled={busy || !name.trim() || !email.trim() || password.length < 10 || !confirm || !agreedAll || (needsCode && !code.trim())}>{busy ? "가입하는 중…" : "이메일로 가입 마치기"}</button>
      </div>}
    </form>
    {notice && <GoogleNotice onClose={() => setNotice(false)} onEmail={() => { setNotice(false); if (emailOpen) { setByEmail(true); setTimeout(() => document.getElementById("join-email")?.focus(), 50); } }} onContinue={continueGoogle} />}
  </>;
}
