import { NextRequest, NextResponse } from "next/server";
import { CodeError } from "../../../../../lib/code-space/ops";
import { runUnits } from "../../../../../lib/code-space/design-link";
import { codeZip } from "../../../../../lib/code-space/screen";
import { withCodeSpace } from "../../../../../lib/code-space/service";
import { getProject } from "../../../../../lib/local-project-store";
import { canAccess, getViewer, notFound, ownerIdOf, unauthorized, withViewerVault } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 작업 공간의 파일을 zip 하나로 내려받는다(실행 안내와 기기 연결 스크립트를 함께 넣는다).
async function handleGET(request: NextRequest, context: { params: Promise<{ projectId: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { projectId } = await context.params;
  const project = await getProject(projectId);
  if (!project || !canAccess(viewer, project) || !project.codeSpace) return notFound();
  try {
    const opened = await withCodeSpace(projectId, ownerIdOf(viewer), { create: false }, ({ space }) => codeZip(space, project.name, runUnits(project)));
    const name = encodeURIComponent(`${project.name.replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 60) || "project"}-code.zip`);
    return new NextResponse(new Uint8Array(opened.result), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="code.zip"; filename*=UTF-8''${name}`, "cache-control": "no-store" } });
  } catch (error) { if (error instanceof CodeError) return notFound(); throw error; }
}

export const GET = withViewerVault(handleGET);
