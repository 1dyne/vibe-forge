import { NextRequest, NextResponse } from "next/server";
import { audit } from "../../../../lib/audit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { AdminAct, adminAct, adminOverview } from "../../../../lib/village/service";
import { getViewer, unauthorized } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 운영자의 마을 화면: 숫자, 신고된 글, 가리기·되살리기·지우기, 글쓰기 막기, 부품사 표시.
export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "operator") return unauthorized();
  return NextResponse.json(await adminOverview(), { headers: { "cache-control": "no-store" } });
}
export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "operator") return unauthorized();
  const parsed = AdminAct.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "요청을 확인해 주세요." }, { status: 400 });
  const ok = await adminAct(parsed.data);
  if (ok) await audit("village_moderated", { note: parsed.data.act });
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}
