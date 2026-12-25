import { NextRequest, NextResponse } from "next/server";
import { hasValidOrigin } from "../../../../lib/request-security";
import { changeAccount } from "../../../../lib/users";
import { getViewer, unauthorized } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 둘러보기를 한 번 봤다고 계정에 적는다. 다른 기기나 브라우저에서 들어와도 다시 뜨지 않는다.
export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ ok: true });
  await changeAccount(viewer.user.id, (user) => { user.tourSeenAt ??= new Date().toISOString(); });
  return NextResponse.json({ ok: true });
}
