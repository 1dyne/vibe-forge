import { NextRequest, NextResponse } from "next/server";
import { getProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { UPLOAD_LIMITS } from "../../../../../lib/uploads/analyze";
import { addUpload, uploadsBrief } from "../../../../../lib/uploads/service";
import { UploadError } from "../../../../../lib/uploads/types";
import { isComplete, releaseOf } from "../../../../../lib/release";

export const dynamic = "force-dynamic";

// 외형 파일 올리기. 올리는 것은 사람뿐이다(AI가 부르는 도구에는 올리기가 없다).
// 본문은 파일 그대로이고 이름은 ?name= 으로 받는다. 서버가 형식을 직접 읽어 확인하고 잰다.
// 소유자 검사는 다른 프로젝트 경로와 같다: 로그인한 사람의 프로젝트가 아니면 '찾을 수 없음'.

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  return NextResponse.json({ uploads: uploadsBrief(project) });
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  if (isComplete(project)) return NextResponse.json({ error: `이 프로젝트는 v${releaseOf(project).current}로 완성돼 있어요. 다음 버전을 시작한 뒤에 올려 주세요.` }, { status: 409 });
  const limit = UPLOAD_LIMITS.fileBytes();
  const tooBig = NextResponse.json({ error: `파일 하나는 ${Math.floor(limit / 1_000_000)}MB까지 올릴 수 있어요. 슬라이서나 CAD에서 삼각형 수를 줄여(단순화) 다시 올려 주세요.` }, { status: 413 });
  if (Number(request.headers.get("content-length") ?? 0) > limit) return tooBig;
  const name = request.nextUrl.searchParams.get("name") ?? "";
  const originFileId = request.nextUrl.searchParams.get("origin") ?? undefined;
  if (originFileId && !(project.referenceBuild?.shapeFiles ?? []).some((f) => f.id === originFileId)) return NextResponse.json({ error: "원작의 외형 파일 목록에 없는 항목이에요." }, { status: 400 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > limit) return tooBig;
  try {
    const { project: updated, upload } = await addUpload(project, name, bytes, originFileId ? { originFileId } : {});
    return NextResponse.json({ project: updated, uploadId: upload.id, uploads: uploadsBrief(updated) });
  } catch (error) {
    if (error instanceof UploadError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
