import type { NextRequest } from "next/server";
import { deviceGate, deviceJson, intParam } from "../../../../../../lib/device/http";
import { markRead } from "../../../../../../lib/device/registry";

// 읽음 처리: 여기까지 읽었다(upTo)고 알린다. 읽은 위치는 앞으로만 간다.
export async function POST(request: NextRequest) {
  const session = await deviceGate(request, "deviceRead");
  if (session instanceof Response) return session;
  const text = (await request.text()).slice(0, 200);
  let upTo = intParam(request.nextUrl.searchParams.get("upTo"));
  if (upTo === undefined) { try { const body = JSON.parse(text) as { upTo?: unknown }; if (Number.isSafeInteger(body.upTo) && (body.upTo as number) >= 0) upTo = body.upTo as number; } catch { /* 아래에서 거절 */ } }
  if (upTo === undefined) return deviceJson({ error: "upTo_required" }, 400);
  return deviceJson({ read: await markRead(session, upTo) });
}
