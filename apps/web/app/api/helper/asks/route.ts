import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { APPROVAL_KINDS } from "../../../../lib/helper-activity";
import { closeAsk, listAsks, openAsk, waitAsk, type HelperAsk } from "../../../../lib/helper-asks";
import { helperSession, helperUnauthorized } from "../../../../lib/helper-auth";
import { touchHelper } from "../../../../lib/helper-relay";
import { hit } from "../../../../lib/rate-limit";
import { getViewer, unauthorized } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.union([
  z.object({ open: z.object({ kind: z.enum(APPROVAL_KINDS).catch("other"), label: z.string().min(1).max(4100), detail: z.string().max(4100).default(""), always: z.boolean().default(false), projectId: z.string().max(64).nullable().default(null), projectName: z.string().max(200).default("") }).strict() }).strict(),
  z.object({ wait: z.string().uuid() }).strict(),
  z.object({ close: z.string().uuid() }).strict()
]);

// 연결 앱이 물음을 올리고(open), 답을 기다리고(wait), 거두는(close) 자리. 답을 적는 길은 여기에 없다.
export async function POST(request: NextRequest) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  const userId = session.user.id;
  touchHelper(userId);
  if ("open" in parsed.data) return NextResponse.json({ id: openAsk(userId, parsed.data.open as Omit<HelperAsk, "id" | "at">).id });
  if ("close" in parsed.data) { closeAsk(userId, parsed.data.close); return NextResponse.json({ ok: true }); }
  const answer = await waitAsk(userId, parsed.data.wait);
  if (answer === undefined) return NextResponse.json({ error: "gone" }, { status: 404 });
  return NextResponse.json({ answer });
}

// 화면이 띄울 물음을 읽는 자리(로그인한 본인만). ?known=<지금 떠 있는 번호들>이면 바뀔 때까지 기다린다.
export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  if (!hit("mcp", `asks:${viewer.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요." }, { status: 429 });
  return NextResponse.json({ asks: await listAsks(viewer.user.id, request.nextUrl.searchParams.get("known")) }, { headers: { "cache-control": "no-store" } });
}
