import { NextRequest, NextResponse } from "next/server";
import { audit } from "../../../../../lib/audit";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { SuggestionPatch } from "../../../../../lib/suggestions/service";
import { updateSuggestion } from "../../../../../lib/suggestions/store";
import { SUGGESTION_LIMITS } from "../../../../../lib/suggestions/types";
import { getViewer } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 운영자가 건의의 상태를 바꾸거나 답글을 단다. 감사 기록에는 무엇을 바꿨는지만 남기고 글은 남기지 않는다.
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  if ((await getViewer(request))?.kind !== "operator") return NextResponse.json({ error: "운영자만 사용할 수 있어요." }, { status: 403 });
  const parsed = SuggestionPatch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: `상태를 고르거나 답글을 ${SUGGESTION_LIMITS.reply}자 안으로 적어 주세요.` }, { status: 400 });
  const { id } = await context.params;
  const updated = await updateSuggestion(id, parsed.data);
  if (!updated) return NextResponse.json({ error: "건의를 찾을 수 없어요." }, { status: 404 });
  await audit("suggestion_updated", { userId: updated.ownerId, note: [parsed.data.status ? `상태 ${parsed.data.status}` : "", parsed.data.reply !== undefined ? "답글" : ""].filter(Boolean).join(", ") });
  return NextResponse.json({ suggestion: updated });
}
