import { NextRequest, NextResponse } from "next/server";
import { getProject } from "../../../../../lib/local-project-store";
import { projectShape } from "../../../../../lib/shape/print-service";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 목업 화면이 읽는 것: 외형 기록(없으면 옛 자리에서 읽어 온 어림), 맞음새, 조각마다의 출력 정보.
// 출력 정보는 제작 파일을 실제로 깎아 잰 값이라 서버에서만 낼 수 있다. 프로젝트 소유자만 본다.
async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  return NextResponse.json(await projectShape(project));
}

export const GET = withViewerVault(handleGET);
