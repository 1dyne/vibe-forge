import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addPokes, pokeCount } from "../../../../lib/find/hi-store";
import { allow, clientKey } from "../../../../lib/find/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";

export const dynamic = "force-dynamic";

// 콕 찌르기. 누가 눌렀는지는 남기지 않고 전체 횟수만 센다. 화면이 여러 번 누른 것을 모아서 보낸다.
const Body = z.object({ n: z.number().int().min(1).max(20) }).strict();
const failed = (error: unknown) => {
  console.error("hi poke failed", error instanceof Error ? error.message : "unknown");
  return NextResponse.json({ error: "failed" }, { status: 500 });
};

export async function GET() {
  try { return NextResponse.json({ count: await pokeCount() }); } catch (error) { return failed(error); }
}

export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  // 행사장은 여럿이 한 와이파이(한 주소)를 쓴다
  if (!allow("hi-poke", clientKey(request), 240)) return NextResponse.json({ error: "slow down" }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  try { return NextResponse.json({ count: await addPokes(parsed.data.n!) }); } catch (error) { return failed(error); }
}
