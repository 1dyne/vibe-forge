import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { joinBeta } from "../../../../lib/find/hi-store";
import { allow, clientKey } from "../../../../lib/find/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";

const Body = z.object({
  email: z.string().trim().email().max(254),
  idea: z.string().trim().max(300),
  privacyConsent: z.literal(true),
  website: z.string().max(0).optional() // 봇 함정 칸
}).strict();

// 베타테스트 신청. 이미 신청한 메일이어도 똑같이 답한다(남의 메일이 명단에 있는지 알 수 없게).
export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  // 행사장은 여럿이 한 와이파이(한 주소)를 쓴다
  if (!allow("hi-beta", clientKey(request), 40)) return NextResponse.json({ error: "신청이 몰리고 있어요. 1분 뒤에 다시 눌러 주세요." }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const consent = parsed.error.issues.some((i) => i.path[0] === "privacyConsent");
    return NextResponse.json({ error: consent ? "개인정보 수집·이용에 동의해야 신청할 수 있어요." : "이메일 주소를 확인해 주세요." }, { status: 400 });
  }
  try {
    await joinBeta(parsed.data.email!, parsed.data.idea || null);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("hi beta failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "지금은 신청을 받지 못했어요. 잠시 후 다시 눌러 주세요." }, { status: 500 });
  }
}
