import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { handOff } from "../../../../lib/handoff";
import { helperSession, helperUnauthorized } from "../../../../lib/helper-auth";
import { turnOf } from "../../../../lib/helper-relay";
import { hit } from "../../../../lib/rate-limit";
import { withVault } from "../../../../lib/vault";

export const dynamic = "force-dynamic";
const Body = z.object({ jobId: z.string().min(1).max(80), reason: z.string().max(400).default(""), title: z.string().max(80).optional(), owner: z.enum(["hw", "sw", "me", "id"]).optional().catch(undefined) });

// 연결 앱이 사람의 말에 답하다가 작업 폴더(파일·명령·컴파일)가 필요해졌을 때 묻는 자리.
// 담당에게 넘겼으면 handed: true와 AI에게 전할 말을 준다. 넘길 수 없으면 handed: false이고, 연결 앱은 그 턴에서 폴더를 연다 (lib/handoff.ts)
export async function POST(request: NextRequest) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  if (!hit("mcp", session.user.id).ok) return NextResponse.json({ handed: false }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  const { jobId, reason, title, owner } = parsed.data, projectId = turnOf(session.user.id, jobId)?.projectId;
  const handed = projectId ? await withVault(session.vault, () => handOff(session.user.id, projectId, jobId, { reason, title, owner })).catch(() => null) : null;
  return NextResponse.json(handed ? { handed: true, text: handed.text, cardId: handed.cardId, owner: handed.owner } : { handed: false });
}
