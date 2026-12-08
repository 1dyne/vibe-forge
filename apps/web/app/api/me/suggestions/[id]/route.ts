import { NextRequest, NextResponse } from "next/server";
import { audit } from "../../../../../lib/audit";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { deleteSuggestion } from "../../../../../lib/suggestions/store";
import { getViewer, unauthorized } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 내 건의 지우기(거두기). 본인 것만 지운다. 남의 것과 없는 것은 똑같이 404.
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const { id } = await context.params;
  if (!(await deleteSuggestion(id, viewer.user.id))) return NextResponse.json({ error: "건의를 찾을 수 없어요." }, { status: 404 });
  await audit("suggestion_withdrawn", { userId: viewer.user.id });
  return NextResponse.json({ ok: true });
}
