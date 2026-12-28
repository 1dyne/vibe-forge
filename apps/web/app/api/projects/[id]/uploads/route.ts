import { NextRequest, NextResponse } from "next/server";
import { ver } from "../../../../../lib/josa";
import { getProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, SESSION_COOKIE, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { UPLOAD_LIMITS } from "../../../../../lib/uploads/analyze";
import { addUpload, uploadsBrief } from "../../../../../lib/uploads/service";
import { UploadError } from "../../../../../lib/uploads/types";
import { isComplete, releaseOf } from "../../../../../lib/release";
import { helperSession, helperUnauthorized } from "../../../../../lib/helper-auth";
import { activeShape3dJob, jobFor, pushJobEvent, touchHelper } from "../../../../../lib/helper-relay";
import { hit } from "../../../../../lib/rate-limit";
import { SHAPE3D_CODE_LICENSE, SHAPE3D_TOOL, type GeneratedOrigin } from "../../../../../lib/shape3d";
import { withVault } from "../../../../../lib/vault";

export const dynamic = "force-dynamic";

// 외형 파일 올리기 (사람의 길). AI가 만든 파일은 put_project_file로 온다 (lib/uploads/hand.ts).
// 본문은 파일 그대로이고 이름은 ?name= 으로 받는다. 서버가 형식을 직접 읽어 확인하고 잰다.
// 소유자 검사는 다른 프로젝트 경로와 같다: 로그인한 사람의 프로젝트가 아니면 '찾을 수 없음'.

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  return NextResponse.json({ uploads: uploadsBrief(project) }, { headers: { "cache-control": "no-store" } });
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  if (isComplete(project)) return NextResponse.json({ error: `이 프로젝트는 ${ver(releaseOf(project).current, "으로")} 완성돼 있어요. 다음 버전을 시작한 뒤에 올려 주세요.` }, { status: 409 });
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

/**
 * 연결 앱이 그림에서 만든 외형(STL)을 올리는 길 (docs/SHAPE3D.md). 연결 앱의 로그인(Bearer)으로 오고,
 * 그 사람이 화면에서 시작한, 아직 끝나지 않은 '그림으로 외형 만들기' 일이 이 프로젝트에 있을 때만 받는다.
 * 그래서 연결 앱의 토큰만으로는 아무 때나 파일을 올릴 수 없다. 연결 앱은 ?generated=<출처 JSON>도 보내지만,
 * 출처(origin)는 서버가 그 일에서 적는다: 도구 이름과 라이선스 글은 서버가 정한 값이고, 그림 이름은 사람이 고른 그림의 이름이다.
 * (연결 앱이 보내는 값과 같은 내용이다. 받은 값을 그대로 믿어 저장하지 않으려는 것이다.)
 */
async function handleHelperPOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  touchHelper(session.user.id);
  if (!hit("mcp", `helper-upload:${session.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요." }, { status: 429 });
  const { id } = await context.params;
  return withVault(session.vault, async () => {
    const project = await getProject(id);
    if (!project || project.ownerId !== session.user.id) return notFound();
    const asked = request.nextUrl.searchParams.get("job");
    let job = activeShape3dJob(session.user.id, project.id);
    if (asked) { try { const found = jobFor(asked, session.user.id); job = !found.finished && found.shape3d && found.projectId === project.id ? found : null; } catch { job = null; } }
    if (!job?.shape3d) return NextResponse.json({ error: "이 프로젝트에 진행 중인 '그림으로 외형 만들기' 일이 없어요. 연결 앱은 사람이 화면에서 시작한 일의 결과만 올릴 수 있어요.", code: "no_job" }, { status: 409 });
    if (job.shape3d.cancel) return NextResponse.json({ error: "사람이 이 일을 취소했어요.", code: "cancelled" }, { status: 409 });
    if (job.shape3d.uploadId) return NextResponse.json({ error: "이 일의 결과는 이미 올라왔어요.", code: "already_uploaded", uploadId: job.shape3d.uploadId }, { status: 409 });
    if (isComplete(project)) return NextResponse.json({ error: `이 프로젝트는 ${ver(releaseOf(project).current, "으로")} 완성돼 있어요.` }, { status: 409 });
    const limit = UPLOAD_LIMITS.fileBytes();
    const tooBig = () => NextResponse.json({ error: `파일 하나는 ${Math.floor(limit / 1_000_000)}MB까지 올릴 수 있어요. 면 수를 줄여 다시 만들어 주세요.` }, { status: 413 });
    if (Number(request.headers.get("content-length") ?? 0) > limit) return tooBig();
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length > limit) return tooBig();
    const picture = job.shape3d.image.name;
    const name = request.nextUrl.searchParams.get("name") || `${picture.replace(/\.[^.]+$/, "") || "그림"}-3d.stl`;
    const origin: GeneratedOrigin = { kind: "generated", tool: SHAPE3D_TOOL, license: SHAPE3D_CODE_LICENSE, image: picture };
    try {
      const { upload } = await addUpload(project, name, bytes, { origin });
      // 올라왔다는 것을 일에 적고 화면에도 알린다. 뒤따르는 done 사건에 uploadId가 없어도 이어진다
      job.shape3d.uploadId = upload.id;
      pushJobEvent(job.id, session.user.id, { type: "shape3d", state: "uploading", uploadId: upload.id });
      return NextResponse.json({ uploadId: upload.id, name: upload.name, origin }, { status: 201 });
    } catch (error) {
      if (error instanceof UploadError) return NextResponse.json({ error: error.message }, { status: error.status });
      throw error;
    }
  });
}

export const GET = withViewerVault(handleGET);
const personPOST = withViewerVault(handlePOST);
// 로그인 쿠키가 없고 Bearer로 왔으면 연결 앱이다. 브라우저의 요청(쿠키)은 지금까지와 같은 길로 간다.
export const POST = (request: NextRequest, context: { params: Promise<{ id: string }> }) =>
  !request.cookies.get(SESSION_COOKIE)?.value && /^Bearer\s+\S+/i.test(request.headers.get("authorization") ?? "") ? handleHelperPOST(request, context) : personPOST(request, context);
