import { NextRequest, NextResponse } from "next/server";
import { getProject } from "../../../../../lib/local-project-store";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { fabricationBlockers, fabricationNext } from "../../../../../lib/housing-fit";
import { housingMakeSummary } from "../../../../../lib/housing-solid";

export const dynamic = "force-dynamic";

// 주형 틀과 속 빈 껍데기를 만들어 본 요약: 조각마다 크기·부피·메시 검사 결과, 부을 양(서버가 잰 값).
// 파일 자체는 작업대 내려받기 경로(/workbench/[itemId])로 받는다. 프로젝트 소유자만 본다.
async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const blockers = fabricationBlockers(project);
  if (blockers.length) return NextResponse.json({ error: `제작 파일은 아직 받을 수 없어요. ${blockers.join(" ")} ${fabricationNext(project)}` }, { status: 409 });
  return NextResponse.json({ regions: await housingMakeSummary(project) });
}

export const GET = withViewerVault(handleGET);
