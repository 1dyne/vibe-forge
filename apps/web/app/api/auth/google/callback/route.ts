import { NextRequest, NextResponse } from "next/server";
import { AccountError, googleSignIn, unlockToken } from "../../../../../lib/account-service";
import { audit } from "../../../../../lib/audit";
import { GOOGLE_HINT_COOKIE, UNLOCK_COOKIE, clearCookie, origin, setAccountCookie } from "../../../../../lib/auth-http";
import { GOOGLE_COOKIE, finishGoogle, unpackState } from "../../../../../lib/google";
import { signupMode } from "../../../../../lib/policies";
import { clientIp, hit } from "../../../../../lib/rate-limit";
import { publicUrl } from "../../../../../lib/request-security";

const back = (request: NextRequest, path: string) => clearCookie(NextResponse.redirect(publicUrl(request, path), 303), GOOGLE_COOKIE);

export async function GET(request: NextRequest) {
  const state = unpackState(request.cookies.get(GOOGLE_COOKIE)?.value);
  const params = request.nextUrl.searchParams;
  if (!state || params.get("state") !== state.state) return back(request, "/login?error=google_state");
  if (params.get("error") || !params.get("code")) return back(request, "/login?error=google_cancel");
  try {
    const profile = await finishGoogle(origin(request), params.get("code")!, state.verifier);
    const signup = state.intent === "signup" && state.agreed ? { agreed: true, name: state.name, inviteCode: signupMode() === "invite" ? state.inviteCode ?? "" : undefined } : null;
    // 가입으로 온 요청은 이메일 가입과 같은 IP당 횟수 제한을 받는다(가입·탈퇴를 되풀이하는 길)
    if (signup && !hit("signup", clientIp(request)).ok) return back(request, "/login?error=google_busy");
    const result = await googleSignIn(profile, signup);
    // '구글로 로그인'을 누른 사람만 여기로 온다(가입은 동의를 받고 온다). 다른 구글 계정을 골랐을 때가 많아서,
    // 가입 화면으로 보내지 않고 방금 고른 계정을 알려 준다.
    if (result.kind === "needs_signup") {
      const response = back(request, `/login?error=google_noaccount&next=${encodeURIComponent(state.next ?? "/")}`);
      response.cookies.set(GOOGLE_HINT_COOKIE, profile.email.slice(0, 254), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/login", maxAge: 180 });
      return response;
    }
    if (result.kind === "unlock") {
      const response = back(request, `/login?unlock=1&next=${encodeURIComponent(state.next ?? "/")}`);
      response.cookies.set(UNLOCK_COOKIE, await unlockToken(result.userId), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/auth/unlock", maxAge: 600 });
      return response;
    }
    await audit("login", { userId: result.user.id, note: "google" });
    return setAccountCookie(back(request, state.next ?? "/"), result.secret, result.maxAgeMs);
  } catch (error) {
    if (error instanceof AccountError) return back(request, `/login?error=${error.status === 409 ? "google_taken" : error.status === 403 ? "google_signup" : "google"}`);
    console.error("google sign-in failed", error instanceof Error ? error.message : "unknown error");
    return back(request, "/login?error=google");
  }
}
