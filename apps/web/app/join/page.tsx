import { OPERATOR_CONTACT } from "../../lib/policies";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SeedKeeper } from "../intro-kit";
import { googleConfigured } from "../../lib/google";
import { inAppBrowserName } from "../../lib/in-app-browser";
import { mailConfigured } from "../../lib/mailer";
import { emailSignupOpen, signupMode } from "../../lib/policies";
import { readSeed } from "../../lib/find/seed";
import { viewerFromCookie } from "../../lib/viewer";
import { EARLY_TAP_SCRIPT } from "./early-input";
import JoinForm from "./join-form";

export const dynamic = "force-dynamic";

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ google?: string; seed?: string; entry?: string; name?: string; idea?: string }> }) {
  const mode = signupMode();
  const params = await searchParams;
  // 이미 로그인한 사람에게 가입 칸을 다시 보여 주지 않는다: 하던 프로젝트(없으면 새 아이디어)로 보낸다.
  const viewer = await viewerFromCookie((await cookies()).get("dalgeurak_session")?.value);
  if (viewer?.kind === "user") redirect("/");
  // 이메일 가입은 인증 메일을 보내야 끝난다. 메일 발송 설정(RESEND_API_KEY·MAIL_FROM)이 없으면 가입이 실패하므로
  // 화면에서 숨긴다(코드는 그대로 두고, 설정이 생기면 다시 보인다).
  const emailOpen = emailSignupOpen() && mailConfigured();
  // 온보딩에서 들고 온 아이디어: 가입하면 이것이 첫 프로젝트가 된다고 먼저 보여 준다.
  const seed = readSeed(params.seed);
  // 쪽지를 못 읽었거나 없으면, 같이 넘어온 글(?idea=)만이라도 보여 주고 가입 뒤 새 아이디어 칸에 채운다.
  const idea = seed?.idea ?? (typeof params.idea === "string" && params.idea.trim() ? params.idea.trim().slice(0, 300) : null);
  const nickname = typeof params.name === "string" ? params.name.trim().slice(0, 30) : "";
  const inApp = inAppBrowserName((await headers()).get("user-agent"));
  const entry = params.entry === "main" || params.entry === "find" ? params.entry : null;
  return (
    <main className="login-shell">
      <SeedKeeper />
      <section className="login-card join-card">
        {!inApp && <img src="/characters/idle.png" alt="대장 달그락" width="85" height="85" style={{ objectFit: "contain" }} />}
        <script dangerouslySetInnerHTML={{ __html: EARLY_TAP_SCRIPT }} />
        <p className="eyebrow">달그락 대장간 가입</p>
        <h1>{idea ? "내 조립 설명서 받기" : "달그락 대장간"}</h1>
        {mode === "closed"
          ? <p>지금은 가입을 받지 않아요.<br />열리면 알려 드릴게요. <a href={`mailto:${OPERATOR_CONTACT()}?subject=${encodeURIComponent("달그락 대장간 가입 문의")}`}>{OPERATOR_CONTACT()}</a>로 메일을 보내 주세요.</p>
          : <JoinForm needsCode={mode === "invite"} google={googleConfigured()} email={emailOpen} askGoogleConsent={params.google === "consent"} seedIdea={idea} seedToken={seed ? params.seed ?? null : null} nickname={nickname} serverInApp={inApp} entryParam={entry} />}
        <p className="login-links"><a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a> · 이미 계정이 있나요? <a href="/login">로그인</a>{!idea && <> · <a href="/landing">달그락이 뭔가요?</a></>}</p>
      </section>
    </main>
  );
}
