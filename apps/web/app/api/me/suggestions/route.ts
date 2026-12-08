import { NextRequest, NextResponse } from "next/server";
import { hit, tooMany } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { SuggestionInput, mine, submitSuggestion, villageOpen } from "../../../../lib/suggestions/service";
import { SuggestionLimitError, listOwnerSuggestions } from "../../../../lib/suggestions/store";
import { SUGGESTION_LIMITS, VILLAGE_CLOSED_NOTE } from "../../../../lib/suggestions/types";
import { getViewer, unauthorized } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 건의하기: 내 건의 목록(GET)과 보내기(POST). 로그인한 참여자가 화면에서 직접 한다.
// AI가 부르는 도구에는 이 길이 없다. 브라우저 로그인(쿠키)과 같은 사이트 검사를 거친 요청만 받는다.
const noStore = { "cache-control": "no-store" };

export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  return NextResponse.json({ suggestions: (await listOwnerSuggestions(viewer.user.id)).map(mine), village: { open: villageOpen(), note: villageOpen() ? null : VILLAGE_CLOSED_NOTE }, limits: SUGGESTION_LIMITS }, { headers: noStore });
}

export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const parsed = SuggestionInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: `제목은 ${SUGGESTION_LIMITS.title}자, 내용은 ${SUGGESTION_LIMITS.body}자 안으로 적어 주세요.` }, { status: 400 });
  const input = parsed.data;
  if (input.audience === "village" && !villageOpen()) return NextResponse.json({ error: `아직 마을 안건으로는 올릴 수 없어요. ${VILLAGE_CLOSED_NOTE} 지금은 개발자에게 보내 주세요.`, code: "village_closed" }, { status: 409 });
  // 같은 주제로 이미 건의했으면 새로 만들지 않는다. 이 확인은 횟수 제한에 세지 않는다(다시 눌러 상태를 보는 것이므로)
  if (input.topic) {
    const same = (await listOwnerSuggestions(viewer.user.id)).find((s) => s.topic === input.topic);
    if (same) return NextResponse.json({ existing: true, suggestion: mine(same), message: "이미 건의했어요." }, { headers: noStore });
  }
  const limited = hit("suggest", viewer.user.id);
  if (!limited.ok) return tooMany(limited.retryAfterSec, "건의를 너무 자주 보냈어요. 잠시 뒤에 다시 보내 주세요.");
  try {
    const out = await submitSuggestion({ ownerId: viewer.user.id, kind: input.kind!, topic: input.topic ?? "", title: input.title!, body: input.body!, context: (input.context ?? {}) as Record<string, string>, audience: input.audience ?? "developer" });
    return NextResponse.json({ existing: out.existing, suggestion: mine(out.suggestion), ...(out.existing ? { message: "이미 건의했어요." } : {}) }, { status: out.existing ? 200 : 201, headers: noStore });
  } catch (error) {
    if (error instanceof SuggestionLimitError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}
