import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkPage, PEN_LIMITS, type PenStroke } from "../../../../../lib/device/data";
import { annotateProject, getProject, QuotaError } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// 필기 쪽 저장·지우기. 쪽은 프로젝트 기록 안에(그 사람의 열쇠로 잠겨) 들어간다.
const Point = z.union([z.tuple([z.number().finite(), z.number().finite()]), z.tuple([z.number().finite(), z.number().finite(), z.number().min(0).max(1)])]);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), name: z.string().trim().max(40).optional(), w: z.number().positive().max(100_000), h: z.number().positive().max(100_000), strokes: z.array(z.array(Point).min(1)).min(1).max(PEN_LIMITS.strokesPerPage) }).strict(),
  z.object({ action: z.literal("delete"), pageId: z.string().min(1).max(40) }).strict()
]);

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "필기 쪽을 읽지 못했어요. 한 쪽이 너무 크면 나눠서 저장해 주세요." }, { status: 400 });
  const input = parsed.data;
  if (input.action === "save") {
    const problem = checkPage(input.strokes as PenStroke[]);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    if ((project.penPages?.length ?? 0) >= PEN_LIMITS.pages) return NextResponse.json({ error: `필기 쪽은 ${PEN_LIMITS.pages}쪽까지 저장할 수 있어요. 안 쓰는 쪽을 지운 뒤 다시 저장해 주세요.` }, { status: 409 });
  }
  try {
    const updated = await annotateProject(id, (p) => {
      if (input.action === "delete") { p.penPages = (p.penPages ?? []).filter((page) => page.id !== input.pageId); return; }
      const pages = p.penPages ?? [];
      p.penPages = [...pages, { id: randomUUID().slice(0, 8), name: input.name || `${pages.length + 1}쪽`, savedAt: new Date().toISOString(), w: input.w, h: input.h, strokes: input.strokes as PenStroke[] }];
    });
    return updated ? NextResponse.json({ project: updated, pages: updated.penPages ?? [] }) : notFound();
  } catch (error) {
    if (error instanceof QuotaError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}

export const POST = withViewerVault(handlePOST);
