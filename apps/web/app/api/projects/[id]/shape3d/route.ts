import { NextRequest, NextResponse } from "next/server";
import { ver } from "../../../../../lib/josa";
import { z } from "zod";
import { RelayError, activeShape3dJob, cancelShape3dJob, enqueueShape3dJob, helperStatus } from "../../../../../lib/helper-relay";
import { getProject } from "../../../../../lib/local-project-store";
import { hit } from "../../../../../lib/rate-limit";
import { isComplete, releaseOf } from "../../../../../lib/release";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { SHAPE3D_DEFAULT_FACES, SHAPE3D_IMAGE, shape3dAdvice, sniffImage } from "../../../../../lib/shape3d";
import { UPLOAD_LIMITS, cleanName } from "../../../../../lib/uploads/analyze";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault, type Viewer } from "../../../../../lib/viewer";
import type { LocalProject } from "../../../../../lib/project-types";

export const dynamic = "force-dynamic";

// 그림으로 외형 만들기 (docs/SHAPE3D.md).
//   GET  : 연결 앱의 상태와 사람에게 보일 안내, 돌고 있는 일
//   DELETE : 취소
//   POST : 시작. 사람이 화면의 단추로만 부른다(브라우저 로그인 + 같은 사이트). AI가 부르는 도구에는 이 길이 없다.
// 그림은 서버에 저장하지 않는다. 이 요청의 본문 → 서버 메모리 → 연결 앱이 일을 가져갈 때 한 번 건네고 지운다.

const Body = z.object({ image: z.object({ name: z.string().min(1).max(300), mime: z.enum(SHAPE3D_IMAGE.mimes), base64: z.string().min(8).max(SHAPE3D_IMAGE.maxBodyChars) }).strict() }).strict();

async function owned(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<{ error: Response } | { viewer: Viewer; project: LocalProject }> {
  const viewer = await getViewer(request);
  if (!viewer) return { error: unauthorized() };
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return { error: notFound() };
  return { viewer, project };
}

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  const userId = found.viewer.kind === "user" ? found.viewer.user.id : null;
  const helper = userId ? helperStatus(userId) : null;
  const job = userId ? activeShape3dJob(userId, found.project.id) : null;
  return NextResponse.json({
    online: !!helper?.online, shape3d: helper?.shape3d ?? null, advice: shape3dAdvice(!!helper?.online, helper?.shape3d),
    job: job ? { id: job.id, step: job.shape3d?.step ?? null, cancelling: !!job.shape3d?.cancel } : null,
    limits: { imageBytes: SHAPE3D_IMAGE.maxBytes, mimes: SHAPE3D_IMAGE.mimes },
    // ?project=1: 연결 앱이 결과를 올린 뒤 화면이 목록을 새로 그릴 때만 달라고 한다(올리기·고치기 응답과 같은 것이 소유자에게만 간다)
    ...(new URL(request.url).searchParams.get("project") === "1" ? { project: found.project } : {})
  }, { headers: { "cache-control": "no-store" } });
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  if (found.viewer.kind !== "user") return NextResponse.json({ error: "그림으로 외형 만들기는 참여자 계정에서 쓸 수 있어요." }, { status: 403 });
  const { viewer, project } = found;
  if (!hit("shape3d", viewer.user.id).ok) return NextResponse.json({ error: "너무 자주 시작했어요. 잠시 뒤에 다시 해 주세요." }, { status: 429 });
  if (isComplete(project)) return NextResponse.json({ error: `이 프로젝트는 ${ver(releaseOf(project).current, "으로")} 완성돼 있어요. 다음 버전을 시작한 뒤에 해 주세요.` }, { status: 409 });
  const tooBig = () => NextResponse.json({ error: `그림은 ${Math.floor(SHAPE3D_IMAGE.maxBytes / 1_000_000)}MB까지 보낼 수 있어요. 그림을 줄여서 다시 골라 주세요.`, code: "image_too_big" }, { status: 413 });
  if (Number(request.headers.get("content-length") ?? 0) > SHAPE3D_IMAGE.maxBodyChars + 2000) return tooBig();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return parsed.error.issues.some((i) => i.code === "too_big") ? tooBig() : NextResponse.json({ error: "그림은 PNG나 JPEG 한 장만 보낼 수 있어요.", code: "image_rejected" }, { status: 400 });
  const { image } = parsed.data;
  const bytes = Buffer.from(image.base64!, "base64");
  if (bytes.length > SHAPE3D_IMAGE.maxBytes) return tooBig();
  // 이름과 mime만 믿지 않고 첫 바이트로 PNG·JPEG인지 본다
  const real = sniffImage(bytes);
  if (!real || real !== image.mime) return NextResponse.json({ error: "PNG나 JPEG 그림으로 읽히지 않아요. 다른 그림을 골라 주세요.", code: "image_rejected" }, { status: 400 });
  if ((project.uploads ?? []).length >= UPLOAD_LIMITS.perProject()) return NextResponse.json({ error: `외형 파일은 프로젝트마다 ${UPLOAD_LIMITS.perProject()}개까지예요. 만든 외형을 올릴 자리가 없으니 안 쓰는 파일을 지운 뒤 다시 해 주세요.` }, { status: 409 });
  const name = cleanName(image.name!) || "그림";
  try {
    const job = enqueueShape3dJob({ userId: viewer.user.id, projectId: project.id, image: { name, mime: real, base64: bytes.toString("base64") }, options: { faces: SHAPE3D_DEFAULT_FACES } });
    return NextResponse.json({ jobId: job.id }, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof RelayError) {
      const helper = helperStatus(viewer.user.id);
      return NextResponse.json({ error: error.message, code: error.code, advice: shape3dAdvice(helper.online, helper.shape3d) }, { status: 409 });
    }
    throw error;
  }
}

// 취소: 사람이 화면에서 누른다. 연결 앱이 다음 소식을 올릴 때 알게 되어 멈춘다(길면 1분쯤 걸린다).
async function handleDELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  if (found.viewer.kind !== "user") return NextResponse.json({ error: "참여자 계정에서 쓸 수 있어요." }, { status: 403 });
  const job = activeShape3dJob(found.viewer.user.id, found.project.id);
  if (!job) return NextResponse.json({ error: "취소할 일이 없어요. 이미 끝났을 수 있어요." }, { status: 404 });
  const after = cancelShape3dJob(job.id, found.viewer.user.id);
  return NextResponse.json({ jobId: job.id, finished: after.finished, cancelling: !after.finished });
}

export const GET = withViewerVault(handleGET);
export const DELETE = withViewerVault(handleDELETE);
export const POST = withViewerVault(handlePOST);
