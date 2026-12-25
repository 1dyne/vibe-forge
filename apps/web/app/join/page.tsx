import { OPERATOR_CONTACT } from "../../lib/policies";
import { headers } from "next/headers";
import { SeedKeeper } from "../intro-kit";
import { googleConfigured } from "../../lib/google";
import { inAppBrowserName } from "../../lib/in-app-browser";
import { mailConfigured } from "../../lib/mailer";
import { emailSignupOpen, signupMode } from "../../lib/policies";
import { readSeed } from "../../lib/find/seed";
import JoinForm from "./join-form";

export const dynamic = "force-dynamic";

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ google?: string; seed?: string; entry?: string }> }) {
  const mode = signupMode();
  const params = await searchParams;
  // 이메일 가입은 인증 메일을 보내야 끝난다. 메일 발송 설정(RESEND_API_KEY·MAIL_FROM)이 없으면 가입이 실패하므로
  // 화면에서 숨긴다(코드는 그대로 두고, 설정이 생기면 다시 보인다).
  const emailOpen = emailSignupOpen() && mailConfigured();
  // 온보딩에서 들고 온 아이디어: 가입하면 이것이 첫 프로젝트가 된다고 먼저 보여 준다.
  const seed = readSeed(params.seed);
  const inApp = inAppBrowserName((await headers()).get("user-agent"));
  const entry = params.entry === "main" || params.entry === "find" ? params.entry : null;
  return (
    <main className="login-shell">
      <SeedKeeper />
      <section className="login-card join-card">
        {!inApp && <img src="/characters/idle.png" alt="대장 달그락" width="85" height="85" style={{ objectFit: "contain" }} />}
        <p className="eyebrow">달그락 대장간 가입</p>
        <h1>{seed ? "내 조립 설명서 받기" : "달그락 대장간"}</h1>
        {mode === "closed"
          ? <p>지금은 가입을 받지 않아요.<br />열리면 알려 드릴게요. <a href={`mailto:${OPERATOR_CONTACT()}?subject=${encodeURIComponent("달그락 대장간 가입 문의")}`}>{OPERATOR_CONTACT()}</a>로 메일을 보내 주세요.</p>
          : <JoinForm needsCode={mode === "invite"} google={googleConfigured()} email={emailOpen} askGoogleConsent={params.google === "consent"} seedIdea={seed?.idea ?? null} serverInApp={inApp} entryParam={entry} />}
        <p className="login-links"><a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a> · 이미 계정이 있나요? <a href="/login">로그인</a>{!seed && <> · <a href="/landing">달그락이 뭔가요?</a></>}</p>
      </section>
    </main>
  );
}
