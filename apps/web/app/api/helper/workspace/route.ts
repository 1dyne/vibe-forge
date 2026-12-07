import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { helperSession, helperUnauthorized } from "../../../../lib/helper-auth";
import { touchHelper } from "../../../../lib/helper-relay";
import { workspaceFor } from "../../../../lib/helper-workspace";
import { getProject } from "../../../../lib/local-project-store";
import { hit } from "../../../../lib/rate-limit";
import { withVault } from "../../../../lib/vault";

export const dynamic = "force-dynamic";

const Body = z.object({ projectId: z.string().uuid() }).strict();

// 연결 앱이 코드 작업 턴을 열 때 묻는 자리: 이 프로젝트의 SW 작업 파일(SPEC.md·CLAUDE.md·AGENTS.md,
// 데이터 약속 파일)과 보드 목록을 내려 준다. 연결 앱은 이것을 내 컴퓨터의 프로젝트 작업 폴더에 놓는다.
// 다른 /api/helper/* 와 같은 로그인(연결 앱의 OAuth 토큰)이고, 자기 프로젝트만 받을 수 있다.
export async function POST(request: NextRequest) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  if (!hit("mcp", `helper-workspace:${session.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 시도해주세요." }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  touchHelper(session.user.id);
  const project = await withVault(session.vault, () => getProject(parsed.data.projectId));
  // 없는 프로젝트와 남의 프로젝트를 구분해 알려 주지 않는다.
  if (!project || project.ownerId !== session.user.id) return NextResponse.json({ error: "프로젝트를 찾을 수 없어요." }, { status: 404 });
  return NextResponse.json(workspaceFor(project), { headers: { "cache-control": "no-store" } });
}
