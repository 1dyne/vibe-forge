import { NextRequest, NextResponse } from "next/server";
import { colorFile } from "../../../../../../lib/filament/files";
import { fabricationBlockers, fabricationNext } from "../../../../../../lib/housing-fit";
import { getProject } from "../../../../../../lib/local-project-store";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../../lib/viewer";

// 색별 제작 파일: ?color=필라멘트id&plate=1 → 늘어놓은 판(3MF), ?piece=조각 → STL 하나.
export const dynamic = "force-dynamic";
async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const project = await getProject((await context.params).id);
  if (!project || !canAccess(viewer, project)) return notFound();
  // 다른 제작 파일과 같은 문: 형태가 임시이거나 다시 확인할 것이 있으면 내놓지 않는다
  if (fabricationBlockers(project).length) return NextResponse.json({ error: `제작 파일은 아직 받을 수 없어요. ${fabricationBlockers(project).join(" ")} ${fabricationNext(project)}` }, { status: 409 });
  const q = request.nextUrl.searchParams, piece = q.get("piece"), color = q.get("color"), plate = Number(q.get("plate") ?? 1);
  if (!piece && !color) return notFound();
  try {
    const made = await colorFile(project, piece ? { piece } : { color: color!, plate });
    if (!made) return NextResponse.json({ error: "받을 파일을 찾지 못했어요. 화면을 새로 고쳐 주세요." }, { status: 404 });
    return new Response(made.body as unknown as BodyInit, { headers: {
      "content-type": made.mimeType,
      "content-disposition": `attachment; filename="${made.filename.replace(/[^A-Za-z0-9._-]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(made.filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      "cache-control": "private, no-store", "x-content-type-options": "nosniff"
    } });
  } catch (error) { console.error("color file failed", error); return NextResponse.json({ error: "파일을 만들지 못했어요. 달그락에게 모양을 다시 봐 달라고 해 주세요." }, { status: 422 }); }
}
export const GET = withViewerVault(handleGET);
