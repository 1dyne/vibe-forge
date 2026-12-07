import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { decideReference } from "../../../../../lib/tools/reference-tools";
import { ToolError } from "../../../../../lib/tool-kit";

export const dynamic = "force-dynamic";

// 그대로 만들기에서 사람이 하는 일: 검사가 원작과 다르게 말한 곳에서 "원작대로 / 고치기"를 고른다.
const Body = z.object({ action: z.literal("decide"), decisionId: z.string().min(1).max(40), choice: z.enum(["keep_original", "fix"]), note: z.string().trim().max(400).default("") }).strict();

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  try {
    const updated = await mutateProject(id, (p) => { decideReference(p, parsed.data.decisionId, parsed.data.choice, parsed.data.note ?? "", "person"); });
    return NextResponse.json({ project: updated });
  } catch (error) {
    if (error instanceof ToolError) return NextResponse.json({ error: error.message }, { status: 404 });
    throw error;
  }
}

export const POST = withViewerVault(handlePOST);
