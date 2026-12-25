import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, hit, tooMany } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { changeAccount } from "../../../../lib/users";
import { getViewer, unauthorized } from "../../../../lib/viewer";
import { webAiAllowed } from "../../../../lib/web-ai/path";
import { PlanError, cancelPlan, planView, saveLimit, wish } from "../../../../lib/web-ai/plan";

// 내 계정 → 요금. 지금 요금제, 이번 달에 쓴 금액, 스스로 정한 한도, 네 가지 길.
// 사람이 여기서 바꿀 수 있는 것: 한도, 쓰는 길(무료 ↔ 내 AI), 해지와 해지 취소, 관심 표시.
// 월정액으로 올리기와 충전은 결제를 거친다(lib/web-ai/payment.ts). 결제가 붙기 전에는 이 경로로 열리지 않는다.
const noStore = { "cache-control": "private, no-store" };
const krw = z.number().int().min(0).max(10_000_000).nullable();
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("limit"), monthKrw: krw, projectKrw: krw }).strict(),
  z.object({ action: z.literal("path"), path: z.enum(["web", "own"]) }).strict(),
  z.object({ action: z.literal("cancel"), undo: z.boolean().default(false) }).strict(),
  z.object({ action: z.literal("wish"), id: z.string().min(1).max(24) }).strict()
]);

export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "참여자 계정에서만 쓸 수 있어요." }, { status: 403 });
  return NextResponse.json(await planView(viewer.user.id), { headers: noStore });
}

export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "참여자 계정에서만 쓸 수 있어요." }, { status: 403 });
  const limited = hit("account", clientIp(request));
  if (!limited.ok) return tooMany(limited.retryAfterSec);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력값을 확인해 주세요." }, { status: 400 });
  const input = parsed.data;
  const id = viewer.user.id;
  try {
    if (input.action === "limit") await saveLimit(id, { monthKrw: input.monthKrw, projectKrw: input.projectKrw });
    else if (input.action === "path") {
      if (input.path === "web" && !webAiAllowed(viewer.user)) return NextResponse.json({ error: "이 계정은 운영자가 달그락 AI를 꺼 두었어요. 내 AI로 이어 가 주세요." }, { status: 403 });
      await changeAccount(id, (record) => { record.aiPath = input.path; });
    }
    else if (input.action === "cancel") await cancelPlan(id, input.undo);
    else await wish(id, input.id);
  } catch (error) {
    if (error instanceof PlanError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
  return NextResponse.json(await planView(id), { headers: noStore });
}
