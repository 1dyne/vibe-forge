import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getProject, mutateProject } from "../../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../../lib/viewer";
import { deleteUpload, linkUpload, previewStl, readUpload, uploadsBrief, useUploadAsForm } from "../../../../../../lib/uploads/service";
import type { LocalProject } from "../../../../../../lib/project-types";
import { UploadError } from "../../../../../../lib/uploads/types";

export const dynamic = "force-dynamic";

// 올린 외형 파일 하나: 내려받기(GET), 3D 미리보기용 메시(GET ?preview=1), 부위에 잇기(PATCH), 지우기(DELETE).
// 모두 프로젝트 소유자만 한다.

type Ctx = { params: Promise<{ id: string; uploadId: string }> };
const MIME = { stl: "model/stl", "3mf": "model/3mf", step: "model/step" } as const;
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
    if (request.nextUrl.searchParams.get("preview")) {
      const stl = await previewStl(found.project, found.uploadId);
      return new Response(stl as unknown as BodyInit, { headers: { "content-type": "model/stl", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
    }
    const { upload, bytes } = await readUpload(found.project, found.uploadId);
    const fallback = upload.name.replace(/[^A-Za-z0-9._-]/g, "_");
    return new Response(bytes as unknown as BodyInit, { headers: {
      "content-type": MIME[upload.format],
      "content-disposition": `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(upload.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "cache-control": "private, no-store", "x-content-type-options": "nosniff"
    } });
  } catch (error) { return fail(error); }
}

const Patch = z.object({ regionId: z.string().max(24).nullable().optional(), originFileId: z.string().max(12).nullable().optional(), asOuterForm: z.boolean().optional() }).strict();

async function handlePATCH(request: NextRequest, context: Ctx) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  const parsed = Patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  try {
    const updated = await mutateProject(found.project.id, (p) => {
      if (parsed.data.asOuterForm) useUploadAsForm(p, found.uploadId);
      linkUpload(p, found.uploadId, parsed.data.regionId, parsed.data.originFileId);
    });
    return NextResponse.json({ project: updated, uploads: uploadsBrief(updated) });
  } catch (error) { return fail(error); }
}

async function handleDELETE(request: NextRequest, context: Ctx) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const found = await owned(request, context);
  if ("error" in found) return found.error;
  try {
    const updated = await deleteUpload(found.project.id, found.uploadId);
    return NextResponse.json({ project: updated, uploads: uploadsBrief(updated) });
  } catch (error) { return fail(error); }
}

export const GET = withViewerVault(handleGET);
export const PATCH = withViewerVault(handlePATCH);
export const DELETE = withViewerVault(handleDELETE);
