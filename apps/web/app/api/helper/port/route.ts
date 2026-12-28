import { NextRequest, NextResponse } from "next/server";
import { wantPort } from "../../../../lib/firmware-flash";
import { helperStatus } from "../../../../lib/helper-relay";
import { hasValidOrigin } from "../../../../lib/request-security";
import { getViewer, unauthorized } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 화면이 보드를 열기 바로 전에 부른다. 같은 컴퓨터의 연결 앱이 시리얼을 읽느라 포트를 쥐고 있으면 놓게 한다:
// 포트는 한 번에 한 곳만 열 수 있어서, 놓지 않으면 화면의 올리기가 "Failed to open serial port"로 끝난다.
export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ helper: false });
  const helper = helperStatus(viewer.user.id).online;
  if (helper) wantPort(viewer.user.id);
  return NextResponse.json({ helper });
}
