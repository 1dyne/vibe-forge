import { NextRequest, NextResponse } from "next/server";
import { validUnsubscribe } from "../../../../lib/find/broadcast";
import { unsubscribe } from "../../../../lib/find/store";

// 메일 그만 받기. 메일마다 든 서명으로 본인을 확인한다. 메일 앱의 '수신거부' 단추(One-Click)도 이 자리로 온다.
export async function POST(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const id = q.get("id");
  if (!validUnsubscribe(id, q.get("t"))) return NextResponse.json({ error: "링크가 올바르지 않아요." }, { status: 400 });
  await unsubscribe(id!);
  return NextResponse.json({ ok: true });
}
