import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { answerAsk } from "../../../../../lib/helper-asks";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { getViewer, unauthorized } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

const Body = z.object({ answer: z.enum(["once", "always", "no"]) }).strict();

// 사람이 화면에서 누른 답. 브라우저의 로그인만 받는다: 연결 앱의 증표나 AI의 도구로는 답할 수 없다.
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  const { id } = await context.params;
  if (!answerAsk(viewer.user.id, id, parsed.data.answer as "once" | "always" | "no")) return NextResponse.json({ error: "이미 지나간 물음이에요." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
