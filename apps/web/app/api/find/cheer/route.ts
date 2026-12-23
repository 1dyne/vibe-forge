import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { allow, clientKey } from "../../../../lib/find/rate-limit";
import { eventCounts, recordEvent } from "../../../../lib/find/store";
import { hasValidOrigin } from "../../../../lib/request-security";

const Body = z.object({ kind: z.enum(["cheer", "nag"]) }).strict();
const EVENT = { cheer: "cheer_up", nag: "cheer_nag" } as const;

// 기다리기 화면의 '응원하기'·'일해라' 단추. 누가 눌렀는지는 남기지 않고 몇 번째인지만 센다.
export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  if (!allow("find-cheer", clientKey(request), 60)) return NextResponse.json({ error: "slow down" }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const name = EVENT[parsed.data.kind!];
  try {
    await recordEvent({ name, session: null, props: {}, createdAt: new Date().toISOString() });
    return NextResponse.json({ count: (await eventCounts())[name] ?? 1 });
  } catch (error) {
    console.error("cheer failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
