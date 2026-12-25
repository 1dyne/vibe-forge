import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { signUpWithEmail } from "../../../../lib/account-service";
import { audit } from "../../../../lib/audit";
import { failure, origin, setAccountCookie } from "../../../../lib/auth-http";
import { emailSignupOpen, signupMode } from "../../../../lib/policies";
import { clientIp, hit, tooMany } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";

const Signup = z.object({
  name: z.string().trim().min(1).max(30),
  email: z.string().trim().max(254),
  password: z.string().max(200),
  inviteCode: z.string().trim().max(40).optional(),
  // 온보딩에서 들고 온 아이디어 쪽지(서버가 서명한 글자). 읽지 못하는 쪽지는 그냥 넘어간다.
  seed: z.string().max(4000).optional(),
  agreeTerms: z.literal(true), agreePrivacy: z.literal(true), age14: z.literal(true)
}).strict();

export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const mode = signupMode();
  if (mode === "closed") return NextResponse.json({ error: "지금은 가입을 받지 않아요." }, { status: 403 });
  if (!emailSignupOpen()) return NextResponse.json({ error: "이메일 가입은 아직 준비 중이에요. 지금은 구글로 가입할 수 있어요." }, { status: 403 });
  const limited = hit("signup", clientIp(request));
  if (!limited.ok) return tooMany(limited.retryAfterSec);
  const parsed = Signup.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "별명, 이메일, 비밀번호를 채우고 만 14세 이상 확인과 약관·개인정보 동의에 체크해주세요." }, { status: 400 });
  if (mode === "invite" && !parsed.data.inviteCode) return NextResponse.json({ error: "초대 코드를 입력해주세요." }, { status: 400 });
  try {
    const { name, email, password, inviteCode, seed } = parsed.data;
    const { user, recoveryCode, verified, project, session } = await signUpWithEmail({ name: name!, email: email!, password: password!, inviteCode: mode === "invite" ? inviteCode : undefined, origin: origin(request), seed });
    // verified: 인증 메일이 필요 없는 계정. 이때는 바로 로그인된 채로 돌려준다(메일함 안내를 보여 주지 않는다).
    const response = NextResponse.json({ name: user.name, email: user.email, recoveryCode, verified, signedIn: Boolean(session), projectId: project?.projectId ?? null, kind: project?.kind ?? null }, { status: 201, headers: { "cache-control": "no-store" } });
    if (session) await audit("login", { userId: user.id, note: "signup" });
    return session ? setAccountCookie(response, session.secret, session.maxAgeMs) : response;
  } catch (error) {
    return failure(error, "가입하지 못했어요. 잠시 후 다시 시도해주세요.");
  }
}
