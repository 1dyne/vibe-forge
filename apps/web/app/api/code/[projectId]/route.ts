import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CodeError, deleteFile, revertBatch, revertChange, writeFile } from "../../../../lib/code-space/ops";
import { codeScreen } from "../../../../lib/code-space/screen";
import { updateCodeMeta, withCodeSpace } from "../../../../lib/code-space/service";
import { getProject } from "../../../../lib/local-project-store";
import { hit } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { canAccess, getViewer, notFound, ownerIdOf, unauthorized, withViewerVault, type Viewer } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 코드 화면이 읽고 쓰는 자리. 로그인한 본인의 프로젝트만 열린다(소유자 확인은 여기와 withCodeSpace에서 두 번).
// 사람이 고친 것도 AI가 고친 것과 같은 기록에 남아 되돌릴 수 있다.

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create") }).strict(),
  z.object({ action: z.literal("write"), path: z.string().max(200), content: z.string().max(2_000_000) }).strict(),
  z.object({ action: z.literal("delete"), path: z.string().max(200) }).strict(),
  z.object({ action: z.literal("revert"), changeId: z.string().regex(/^c\d+$/).optional(), batch: z.number().int().min(1).optional() }).strict(),
  z.object({ action: z.literal("ack") }).strict()
]);

const key = (viewer: Viewer) => (viewer.kind === "user" ? viewer.user.id : "operator");
const refused = (error: unknown) => { if (error instanceof CodeError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.code === "not_found" ? 404 : 409 }); throw error; };

async function handleGET(request: NextRequest, context: { params: Promise<{ projectId: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { projectId } = await context.params;
  const project = await getProject(projectId);
  if (!project || !canAccess(viewer, project)) return notFound();
  if (!project.codeSpace) return NextResponse.json({ exists: false }, { headers: { "cache-control": "no-store" } });
  try {
    const opened = await withCodeSpace(projectId, ownerIdOf(viewer), { create: true, touchOpened: true }, (o) => o);
    return NextResponse.json({ ...(await codeScreen(opened, opened.project, viewer.kind === "user" ? viewer.user.id : null, viewer.kind === "operator")), project: opened.project }, { headers: { "cache-control": "no-store" } });
  } catch (error) { return refused(error); }
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ projectId: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (!hit("mcp", `code:${key(viewer)}`).ok) return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 해 주세요." }, { status: 429 });
  const { projectId } = await context.params;
  const project = await getProject(projectId);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  const input = parsed.data;
  if (input.action === "revert" && !input.changeId === !input.batch) return NextResponse.json({ error: "되돌릴 것을 하나만 골라 주세요." }, { status: 400 });
  try {
    if (input.action === "ack") await updateCodeMeta(projectId, ownerIdOf(viewer), (meta) => { if (meta.review) meta.review.files = meta.review.files.map((f) => ({ ...f, touched: true })); });
    const opened = await withCodeSpace(projectId, ownerIdOf(viewer), { create: true, touchOpened: true }, (o) => {
      if (input.action === "write") writeFile(o.space, input.path, input.content, "person", { overwrite: true });
      else if (input.action === "delete") deleteFile(o.space, input.path, "person");
      else if (input.action === "revert") { if (input.changeId) revertChange(o.space, input.changeId, "person"); else revertBatch(o.space, input.batch!, "person"); }
      return o;
    });
    return NextResponse.json({ ...(await codeScreen(opened, opened.project, viewer.kind === "user" ? viewer.user.id : null, viewer.kind === "operator")), project: opened.project });
  } catch (error) { return refused(error); }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
