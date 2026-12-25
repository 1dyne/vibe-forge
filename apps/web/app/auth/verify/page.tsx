"use client";
import { useEffect, useRef, useState } from "react";

// Opens /auth/verify#<token> from the sign-up email. The token stays in the
// fragment, so it never reaches the server's access log.
export default function VerifyPage() {
  const [state, setState] = useState<{ ok: boolean; text: string; email?: string } | null>(null);
  // 한 번만: 링크는 한 번만 쓸 수 있어서, 두 번 보내면 두 번째가 "이미 사용됐어요"로 첫 답을 덮는다.
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return; once.current = true;
    const token = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    fetch("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) })
      .then(async (r) => { const b = await r.json(); setState(r.ok ? { ok: true, text: `${b.email} 인증이 끝났어요.`, email: b.email } : { ok: false, text: b.error }); })
      .catch(() => setState({ ok: false, text: "인증하지 못했어요. 잠시 후 다시 시도해주세요." }));
  }, []);
  // 인증한 기기가 가입한 기기와 달라도, 로그인하면 가입할 때 넣어 둔 첫 프로젝트가 열린다.
  const login = state?.email ? `/login?email=${encodeURIComponent(state.email)}` : "/login";
  return <main className="login-shell"><section className="login-card">
    <img src="/characters/idle.png" alt="" width="85" height="85" style={{ objectFit: "contain" }} />
    <h1>이메일 인증</h1>
    {!state ? <p>확인하는 중…</p> : <p className={state.ok ? "" : "login-error"} role="status">{state.text}</p>}
    {state?.ok ? <><p>가입한 화면이 열려 있으면 거기서 ‘인증했어요’를 눌러요. 없으면 여기서 로그인해요.</p><a className="join-continue" href={login}>로그인</a></>
      : <p className="login-links"><a href="/login">로그인하기</a></p>}
  </section></main>;
}
