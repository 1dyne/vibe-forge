import { NextRequest, NextResponse } from "next/server";
import { ver } from "../../../../../../lib/josa";
import { z } from "zod";
import { getProject, mutateProject } from "../../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../../lib/viewer";
import { deleteUpload, ensureHollow, linkUpload, previewStl, readUpload, reshapeUpload, uploadsBrief, useUploadAsForm } from "../../../../../../lib/uploads/service";
import { buildTray, SolidError } from "../../../../../../lib/housing-solid";
import type { LocalProject } from "../../../../../../lib/project-types";
import { UploadError } from "../../../../../../lib/uploads/types";
import { hollowProgress, hollowUpload, readHollowed, removeHollowed } from "../../../../../../lib/uploads/hollow-service";
import { isComplete, releaseOf } from "../../../../../../lib/release";

export const dynamic = "force-dynamic";

// 올린 외형 파일 하나: 내려받기(GET), 3D 미리보기용 메시(GET ?preview=1), 부품 받침대 STL(GET ?kit=tray), 부위에 잇기·속 분석(PATCH), 지우기(DELETE).
// 속 비우기(POST, 사람만): 서버가 속 빈 파일을 만들어 검증하고 저장한다. 두 쪽으로 가르면 맞춤 턱과 핀을 넣는다(joint: "none"이면 평평하게). 진행은 GET ?hollowStatus=1, 받기는 GET ?hollow=whole|a|b, 지우기는 DELETE ?hollow=1.
// 모두 프로젝트 소유자만 한다.

type Ctx = { params: Promise<{ id: string; uploadId: string }> };
const MIME = { stl: "model/stl", "3mf": "model/3mf", step: "model/step", file: "application/octet-stream" } as const;
function fail(error: unknown): Response { if (error instanceof UploadError) return NextResponse.json({ error: error.message }, { status: error.status }); throw error; }

async function owned(request: NextRequest, context: Ctx): Promise<{ error: Response } | { project: LocalProject; uploadId: string }> {
  const viewer = await getViewer(request);
  if (!viewer) return { error: unauthorized() };
  const { id, uploadId } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return { error: notFound() };
  return { project, uploadId };
}

async function handleGET(request: NextRequest, context: Ctx) {
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  try {
    const q = request.nextUrl.searchParams;
    if (q.get("hollowStatus")) return NextResponse.json({ progress: hollowProgress(found.uploadId) }, { headers: { "cache-control": "private, no-store" } });
    const piece = q.get("hollow");
    if (piece) {
      if (piece !== "whole" && piece !== "a" && piece !== "b") return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
      const { bytes, fileName } = await readHollowed(found.project, found.uploadId, piece);
      return new Response(bytes as unknown as BodyInit, { headers: {
        "content-type": "model/stl",
        "content-disposition": `attachment; filename="hollow-${piece}.stl"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
        "cache-control": "private, no-store", "x-content-type-options": "nosniff"
      } });
    }
    if (request.nextUrl.searchParams.get("preview")) {
      const stl = await previewStl(found.project, found.uploadId);
      return new Response(stl as unknown as BodyInit, { headers: { "content-type": "model/stl", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
    }
    if (request.nextUrl.searchParams.get("kit") === "tray") {
      // 달그락이 만들어 주는 것: 안 부품을 앉히는 받침대. 올린 파일 자체는 건드리지 않는다
      const upload = (found.project.uploads ?? []).find((u) => u.id === found.uploadId);
      if (!upload) throw new UploadError("올린 파일을 찾을 수 없어요.", 404);
      try {
        const tray = await buildTray(found.project, upload.regionId);
        const name = `${upload.name.replace(/\.[^.]+$/, "")}-부품받침대.stl`;
        return new Response(tray.piece.stl as unknown as BodyInit, { headers: {
          "content-type": "model/stl",
          "content-disposition": `attachment; filename="tray.stl"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
          "cache-control": "private, no-store", "x-content-type-options": "nosniff"
        } });
      } catch (error) { if (error instanceof SolidError) return NextResponse.json({ error: error.message }, { status: 422 }); throw error; }
    }
    const { upload, bytes } = await readUpload(found.project, found.uploadId);
    const fallback = upload.name.replace(/[^A-Za-z0-9._-]/g, "_");
    // SVG·HTML·PDF도 이 출처에서 열리지 않게, 늘 첨부로 내보내고 내용의 종류를 짐작하지 못하게 한다
    return new Response(bytes as unknown as BodyInit, { headers: {
      "content-type": MIME[upload.format],
      "content-disposition": `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(upload.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'"
    } });
  } catch (error) { return fail(error); }
}

const Patch = z.object({ regionId: z.string().max(24).nullable().optional(), originFileId: z.string().max(12).nullable().optional(), asOuterForm: z.boolean().optional(), analyzeInside: z.boolean().optional(), longestMm: z.number().positive().max(100000).optional(), turn: z.enum(["x", "y", "z"]).optional() }).strict();

async function handlePATCH(request: NextRequest, context: Ctx) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  const parsed = Patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  try {
    if (parsed.data.analyzeInside) {
      const updated = await ensureHollow(found.project, found.uploadId);
      return NextResponse.json({ project: updated, uploads: uploadsBrief(updated) });
    }
    // 크기 맞추기: 가장 긴 변을 몇 mm로 할지 (그림에서 만든 외형, 단위가 틀린 파일)
    // 돌리기(turn): 축 하나를 중심으로 90도. 그림에서 만든 외형은 누워 있을 수 있다
    if (parsed.data.longestMm != null || parsed.data.turn) {
      const updated = await reshapeUpload(found.project, found.uploadId, { ...(parsed.data.longestMm != null ? { longestMm: parsed.data.longestMm } : {}), ...(parsed.data.turn ? { turn: parsed.data.turn } : {}) });
      return NextResponse.json({ project: updated, uploads: uploadsBrief(updated) });
    }
    const updated = await mutateProject(found.project.id, (p) => {
      if (parsed.data.asOuterForm) useUploadAsForm(p, found.uploadId);
      linkUpload(p, found.uploadId, parsed.data.regionId, parsed.data.originFileId);
    });
    return NextResponse.json({ project: updated, uploads: uploadsBrief(updated) });
  } catch (error) { return fail(error); }
}

const Axis = z.enum(["x", "y", "z"]);
const Hollow = z.object({
  wallMm: z.number().min(0.1).max(50).nullable().optional(),
  mode: z.enum(["split", "whole"]),
  split: z.object({ axis: Axis, atMm: z.number().min(-5000).max(5000).nullable().optional() }).strict().nullable().optional(),
  // 맞춤 턱과 핀: auto 넣기(기본) · none 턱 없이. 끼움 여유는 부위나 프린터에 값이 없을 때만 쓴다 (범위는 부위의 toleranceMm과 같다)
  joint: z.enum(["auto", "none"]).optional(),
  clearanceMm: z.number().min(0).max(3).nullable().optional(),
  drain: z.object({ diameterMm: z.number().min(0.75).max(20), count: z.union([z.literal(1), z.literal(2)]) }).strict().nullable().optional()
}).strict();

/** 속 비우기. 사람이 화면에서 누른다(AI가 부르는 도구에는 없다) */
async function handlePOST(request: NextRequest, context: Ctx) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  if (isComplete(found.project)) return NextResponse.json({ error: `이 프로젝트는 ${ver(releaseOf(found.project).current, "으로")} 완성돼 있어요. 다음 버전을 시작한 뒤에 해 주세요.` }, { status: 409 });
  const parsed = Hollow.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요. 벽 두께는 숫자(mm), 물 빼는 구멍의 지름은 0.75mm 이상이어야 해요." }, { status: 400 });
  try {
    const { project } = await hollowUpload(found.project, found.uploadId, parsed.data);
    return NextResponse.json({ project, uploads: uploadsBrief(project) });
  } catch (error) { return fail(error); }
}

async function handleDELETE(request: NextRequest, context: Ctx) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  try {
    if (request.nextUrl.searchParams.get("hollow")) {
      const updated = await removeHollowed(found.project.id, found.uploadId);
      return NextResponse.json({ project: updated, uploads: uploadsBrief(updated) });
    }
    const updated = await deleteUpload(found.project.id, found.uploadId);
    return NextResponse.json({ project: updated, uploads: uploadsBrief(updated) });
  } catch (error) { return fail(error); }
}

export const GET = withViewerVault(handleGET);
export const PATCH = withViewerVault(handlePATCH);
export const POST = withViewerVault(handlePOST);
export const DELETE = withViewerVault(handleDELETE);
