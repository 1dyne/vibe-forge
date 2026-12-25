"use client";
import { errorLine, readJson } from "../../lib/read-json";
import { useInAppBrowser } from "../intro-kit";
import { useEffect, useLayoutEffect, useRef, FormEvent, useState } from "react";
import GoogleNotice from "../google-notice";
import { saveIdeaDraft } from "../seed-draft";
import InAppNotice from "./in-app-notice";
import { readTyped, takeEarlyTap, type EarlyWindow } from "./early-input";
import { currentEntry, rememberEntry, track, type Entry } from "../find/track";

/** 가입 버튼을 누른 입구. 가입을 마치고 처음 들어온 화면(/welcome)이 이것을 보고 "가입"을 한 번 센다. */
export const SIGNUP_PENDING_KEY = "dalgrak_signup_pending";

type Done = { name: string; email: string; recoveryCode: string; /** 인증 메일이 필요 없는 계정이라 이미 로그인됐다 */ signedIn: boolean; /** 온보딩의 아이디어로 만든 첫 프로젝트 */ projectId: string | null; kind: string | null };
const SEED_KEY = "dalgrak_seed";

export default function JoinForm({ needsCode, google, email: emailOpen, askGoogleConsent, seedIdea = null, seedToken = null, nickname = "", serverInApp = null, entryParam = null }: { needsCode: boolean; google: boolean; /** 이메일 가입을 화면에 내놓을지(가입을 열었고 메일 발송 설정이 있을 때만) */ email: boolean; askGoogleConsent: boolean; /** 온보딩에서 들고 온 아이디어 */ seedIdea?: string | null; /** 그 아이디어가 담긴 쪽지(서버가 읽을 수 있는 것만 온다) */ seedToken?: string | null; /** 온보딩에서 지은 이름: 별명 칸에 미리 넣는다 */ nickname?: string; /** 서버가 사용자 에이전트로 본 앱 속 브라우저 */ serverInApp?: string | null; /** ?entry= 로 넘어온 입구 */ entryParam?: Entry | null }) {
  // 가입 방법은 같은 크기의 버튼 둘로 고른다. 이메일을 고르면 그때 입력 칸이 열린다.
  const [byEmail, setByEmail] = useState(false);
  const [name, setName] = useState(nickname);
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
  const [step, setStep] = useState<"code" | "mail">("code");
  const [copied, setCopied] = useState(false);
  const [mailNote, setMailNote] = useState("");
  const [replayGoogle, setReplayGoogle] = useState(false);
  const form = useRef<HTMLFormElement | null>(null);
  const agreedAll = age14 && terms && privacy;

  // 화면이 살아나기 전에 사람이 먼저 적고 누른 것을 그대로 받는다.
  // 전에는 그동안 적은 별명과 체크가 다음에 화면이 다시 그려질 때 지워지고, 그때 누른 가입 버튼도 사라졌다.
  useLayoutEffect(() => {
    const root = form.current;
    if (root) {
      const typed = readTyped(root);
      let saved = "";
      try { const v = localStorage.getItem("find_name") ?? ""; if (v && v !== "이름 없는 도깨비") saved = v.slice(0, 30); } catch { /* 없으면 빈 칸 */ }
      // 적은 것이 먼저, 없으면 온보딩에서 지은 이름
      if (typed.name.trim()) setName(typed.name); else if (!nickname && saved) setName(saved);
      if (typed.code) setCode(typed.code);
      if (typed.age14) setAge14(true);
      if (typed.terms) setTerms(true);
      if (typed.privacy) setPrivacy(true);
    }
    const early = takeEarlyTap(window as EarlyWindow);
    if (early === "email" && emailOpen) setByEmail(true);
    else if (early === "google" && google) setReplayGoogle(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 이메일 칸은 가입 버튼 아래에 열려서 휴대폰에서는 화면 밖이었다: 열리면 첫 칸으로 데려간다.
  // 다시 눌러도 닫지 않는다(화면이 살아나기 전후로 두 번 누른 사람에게서 칸이 도로 사라졌다).
  function toEmailField() {
    const first = document.getElementById("join-email");
    first?.scrollIntoView({ block: "center", behavior: "smooth" });
    first?.focus({ preventScroll: true });
  }
  useEffect(() => { if (byEmail) toEmailField(); }, [byEmail]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !emailOpen || !byEmail) return;
    if (password !== confirm) { setError("비밀번호 확인이 일치하지 않아요."); return; }
    setBusy(true); setError("");
    try {
      // 온보딩의 아이디어 쪽지를 같이 보낸다: 가입하는 자리에서 첫 프로젝트가 만들어진다(로그인을 어디서 하든 기다린다).
      let seed = seedToken;
      try { seed ??= localStorage.getItem(SEED_KEY); } catch { /* 저장소 없이도 된다 */ }
      const response = await fetch("/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim(), email: email.trim(), password, ...(needsCode ? { inviteCode: code.trim() } : {}), ...(seed ? { seed } : {}), agreeTerms: terms, agreePrivacy: privacy, age14 }) });
      const body = await readJson<Record<string, any>>(response); // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!response.ok) throw new Error(body.error);
      track("signup_done", { entry });
      if (body.projectId) { track("first_project", { entry, kind: String(body.kind ?? "") }); try { localStorage.removeItem(SEED_KEY); } catch { /* 다음에 지워진다 */ } }
      // 프로젝트로 옮기지 못했으면 글만이라도 새 아이디어 칸에 채워지게 적어 둔다.
      else saveIdeaDraft(seedIdea);
      setDone(body as Done); setStep("code");
    } catch (err) {
      setError(errorLine(err));
    } finally {
      setBusy(false);
    }
  }
  /** 가입을 마친 사람이 갈 곳: 온 곳(next)이 있으면 그곳, 아니면 내 첫 프로젝트, 그것도 없으면 새 아이디어 칸 */
  function enter() {
    const back = new URLSearchParams(window.location.search).get("next");
    if (back && /^\/(?!\/)[\w\-./]*$/.test(back)) { window.location.assign(back); return; }
    window.location.assign(done?.projectId ? `/?p=${encodeURIComponent(done.projectId)}&from=join` : "/?new=1&from=join");
  }
  /** 메일의 버튼을 누르고 돌아온 사람: 방금 정한 비밀번호로 바로 들어간다 */
  async function verified() {
    if (!done || busy) return;
    setBusy(true); setMailNote("");
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: done.email, password, remember: true }) });
      if (response.ok) { enter(); return; }
      const body = await response.json().catch(() => ({}));
      setMailNote(body.code === "unverified" ? "아직 인증 전이에요. 메일의 ‘이메일 인증하기’를 먼저 눌러 주세요." : body.error ?? "들어가지 못했어요. 잠시 뒤 다시 눌러 주세요.");
    } catch { setMailNote("들어가지 못했어요. 잠시 뒤 다시 눌러 주세요."); }
    setBusy(false);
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
    // 쪽지 없이 글만 들고 온 사람: 가입 뒤 새 아이디어 칸에 채워지게 적어 둔다.
    if (!seedToken) saveIdeaDraft(seedIdea);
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
    setMailNote(response.ok ? "메일을 다시 보냈어요." : (await response.json()).error);
  }
  useEffect(() => { if (!replayGoogle) return; setReplayGoogle(false); openGoogle(); }, [replayGoogle]); // eslint-disable-line react-hooks/exhaustive-deps

  // 가입 뒤 한 장: 복구 코드를 보여 주고 '다음' 하나로 넘어간다.
  if (done && step === "code") return <div key="code" className="join-issued" data-step="code">
    <strong className="join-step">복구 코드</strong>
    <p>비밀번호를 잊었을 때 내 기록을 여는 열쇠예요. 지금만 보여요.</p>
    <code className="recovery-code">{done.recoveryCode}</code>
    <button type="button" className="join-copy-button" onClick={() => { void navigator.clipboard?.writeText(done.recoveryCode).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? "복사했어요" : "복사"}</button>
    <button type="button" className="join-next" onClick={() => { if (done.signedIn) enter(); else setStep("mail"); }}>다음</button>
  </div>;
  // 인증 메일이 필요한 계정만 여기로 온다: 어느 주소로 갔는지, 다시 받기, 인증한 뒤 들어가기.
  if (done) return <div key="mail" className="join-issued" data-step="mail">
    <strong className="join-step">메일 인증</strong>
    <p><b>{done.email}</b>로 메일을 보냈어요. 메일의 ‘이메일 인증하기’를 누르고 돌아와 주세요.</p>
    {mailNote && <p className="notice" role="status">{mailNote}</p>}
    <button type="button" className="join-next" disabled={busy} onClick={() => void verified()}>{busy ? "확인하는 중…" : "인증했어요"}</button>
    <button type="button" className="join-copy-button" onClick={() => void resend()}>메일 다시 받기</button>
    <p className="muted"><small>안 보이면 스팸함도 봐 주세요.</small></p>
  </div>;

  return <>
    {inApp && <InAppNotice app={inApp} entry={entry} hasSeed={Boolean(seedIdea)} />}
    <form onSubmit={submit} className="join-form" ref={form}>
      {seedIdea ? <div className="join-seed"><small>가입하면 이 아이디어가 내 첫 프로젝트가 돼요</small><b>“{seedIdea.length > 90 ? `${seedIdea.slice(0, 90)}…` : seedIdea}”</b><span>대장 달그락이 바로 받아서 같이 설계해요.</span></div>
        : <p>아이디어를 넣으면 달그락들이 내 물건의 조립 설명서를 만들어요.</p>}
      {error && <p className="login-error" role="alert">{error}</p>}
      <label htmlFor="join-name">별명 <small>(다른 사람에게 보이지 않아요. 실명 대신 별명을 권해요)</small></label>
      <input id="join-name" value={name} maxLength={30} required onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
      {needsCode && <><label htmlFor="join-code">초대 코드</label><input id="join-code" value={code} maxLength={40} required onChange={(e) => setCode(e.target.value)} autoComplete="off" /></>}
      <label className="remember-session agree-row"><input type="checkbox" data-agree="age14" checked={age14} onChange={(e) => setAge14(e.target.checked)} /><span>만 14세 이상이에요</span></label>
      <label className="remember-session agree-row"><input type="checkbox" data-agree="terms" checked={terms} onChange={(e) => setTerms(e.target.checked)} /><span><a href="/terms" target="_blank">이용약관</a>에 동의해요 (필수)</span></label>
      <label className="remember-session agree-row"><input type="checkbox" data-agree="privacy" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} /><span><a href="/privacy" target="_blank">개인정보 수집·이용</a>에 동의해요 (필수)</span></label>
      {!google && !emailOpen && <p className="notice">지금은 가입 방법을 준비하고 있어요. 운영자에게 문의해주세요.</p>}
      <div className={"join-methods" + (google && emailOpen ? " two" : "")}>
        {google && <button type="button" data-join-method="google" className={"join-method google" + (inApp ? " inapp" : "")} onClick={openGoogle}>{inApp ? "그래도 여기서 구글로 가입해 보기" : "구글로 가입하기"}</button>}
        {emailOpen && <button type="button" data-join-method="email" className={"join-method" + (byEmail ? " on" : "")} aria-expanded={byEmail} onClick={() => { if (byEmail) toEmailField(); else setByEmail(true); }}>이메일로 가입하기</button>}
      </div>
      {google && emailOpen && <p className="muted"><small>구글은 빠르고, 이메일은 내 기록이 내 비밀번호로 잠겨 운영자도 볼 수 없어요.</small></p>}
      {emailOpen && byEmail && <div className="join-email-fields">
      <label htmlFor="join-email">이메일</label>
      <input id="join-email" type="email" value={email} maxLength={254} required={byEmail} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      <label htmlFor="join-password">비밀번호 <small>(10자 이상)</small></label>
      <input id="join-password" type="password" value={password} minLength={10} maxLength={200} required={byEmail} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      <label htmlFor="join-confirm">비밀번호 확인</label>
      <input id="join-confirm" type="password" value={confirm} maxLength={200} required={byEmail} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        {/* 오류는 누른 단추 바로 위에도 보인다(위쪽의 글은 화면을 올려야 보인다) */}
        {error && <p className="login-error" role="status">{error}</p>}
        <button type="submit" disabled={busy || !name.trim() || !email.trim() || password.length < 10 || !confirm || !agreedAll || (needsCode && !code.trim())}>{busy ? "가입하는 중…" : "이메일로 가입 마치기"}</button>
      </div>}
    </form>
    {notice && <GoogleNotice onClose={() => setNotice(false)} onEmail={() => { setNotice(false); if (emailOpen) setByEmail(true); }} onContinue={continueGoogle} />}
  </>;
}
