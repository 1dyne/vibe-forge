import { NextRequest, NextResponse } from "next/server";
import { getProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin, publicUrl } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { kickDesign } from "../../../../../lib/web-ai/design-queue";

export const dynamic = "force-dynamic";
// 줄에서 자리가 나면 이 요청 안에서 설계가 시작될 수 있다(응답 뒤에도 끝까지 돈다)
export const maxDuration = 600;

// 설계 받기가 줄을 선 프로젝트를 화면이 보고 있을 때 부른다. 줄은 서버가 스스로 돌린다(lib/web-ai/design-queue.ts).
// 서버가 다시 켜져 줄이 사라졌으면 여기서 다시 세운다. 사람이 누르는 것이 아니라 화면이 조용히 부른다.
async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const project = await getProject((await context.params).id);
  if (!project || !canAccess(viewer, project)) return notFound();
  if (viewer.kind !== "user") return NextResponse.json({ state: "none" });
  const result = await kickDesign(project, { user: viewer.user, vault: viewer.vault, dashboardUrl: publicUrl(request, "/").toString() });
  return NextResponse.json({ ...result, project: await getProject(project.id) }, { headers: { "cache-control": "no-store" } });
}

export const POST = withViewerVault(handlePOST);
