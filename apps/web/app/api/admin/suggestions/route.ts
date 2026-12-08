import { NextRequest, NextResponse } from "next/server";
import { adminSuggestions } from "../../../../lib/suggestions/service";
import { listUsers } from "../../../../lib/users";
import { getViewer } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 운영자가 건의를 읽는 자리: 주제별 묶음(몇 명이 같은 것을 원했는지)과 전체 목록. 운영자 로그인만 연다.
export async function GET(request: NextRequest) {
  if ((await getViewer(request))?.kind !== "operator") return NextResponse.json({ error: "운영자만 사용할 수 있어요." }, { status: 403 });
  const names = new Map((await listUsers()).map((u) => [u.id, u.name]));
  return NextResponse.json(await adminSuggestions((id) => names.get(id) ?? "(지워진 계정)"), { headers: { "cache-control": "no-store" } });
}
