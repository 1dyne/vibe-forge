import { NextRequest, NextResponse } from "next/server";
import { getProject } from "../../../../../lib/local-project-store";
import { pcbBriefHtml, pcbPackage, pcbZip } from "../../../../../lib/pcb-package";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 기판 설계자에게 넘길 자료. ?view=brief면 의뢰서를 화면에 열고, 아니면 묶음(zip)을 내려받는다. 저장된 설계를 읽기만 한다.
async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const project = await getProject((await context.params).id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const pack = pcbPackage(project);
  if (!pack) return NextResponse.json({ error: "회로가 정해지면 의뢰서를 받을 수 있어요." }, { status: 409 });
  if (request.nextUrl.searchParams.get("view") === "brief") return new NextResponse(pcbBriefHtml(pack), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
  const name = encodeURIComponent(`${project.name.replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 60) || "project"}-기판-자료.zip`);
  return new NextResponse(new Uint8Array(pcbZip(pack)), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="pcb.zip"; filename*=UTF-8''${name}`, "cache-control": "private, no-store" } });
}

export const GET = withViewerVault(handleGET);
