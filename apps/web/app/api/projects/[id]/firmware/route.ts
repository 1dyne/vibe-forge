import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { boardCatalogId, boardFlashFor } from "../../../../../lib/firmware-flash";
import { addFlash } from "../../../../../lib/firmware-notes";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 사람이 화면에서 펌웨어를 올린 기록. 브라우저로 올렸으면 화면이 끝날 때 보내고,
// Arduino IDE로 올렸으면 사람이 "IDE로 올렸어요"를 눌러 보낸다.
const Body = z.object({
  action: z.literal("flash"),
  method: z.enum(["web", "ide"]),
  ok: z.boolean(),
  version: z.string().trim().min(1).max(32).nullable().optional(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  note: z.string().max(300).optional(),
  // 원작 펌웨어를 원작의 방법으로 올렸을 때 (그대로 만들기)
  source: z.enum(["original", "generated"]).optional(),
  commit: z.string().trim().min(1).max(80).optional()
}).strict();

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  const input = parsed.data;
  const now = new Date().toISOString();
  const board = boardFlashFor(boardCatalogId(project))?.boardName ?? project.build?.blueprint.board ?? "보드 미정";
  const updated = await mutateProject(id, (p) => {
    addFlash(p, { id: randomUUID(), version: input.version ?? null, at: now, board, method: input.method, by: "person", ok: input.ok, ...(input.sha256 ? { sha256: input.sha256 } : {}), ...(input.note ? { note: input.note } : {}), ...(input.source ? { source: input.source } : {}), ...(input.source === "original" && (input.commit ?? p.firmware?.original?.commit) ? { commit: (input.commit ?? p.firmware?.original?.commit)! } : {}) });
    const how = input.source === "original" ? "원작의 방법으로" : input.method === "web" ? "이 화면에서" : "Arduino IDE로";
    p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: input.ok ? `${input.source === "original" ? "원작 " : ""}펌웨어${input.version ? ` ${input.version}` : ""}를 ${how} ${board}에 올렸어요.` : `펌웨어를 ${how} 올리다가 실패했어요.${input.note ? `\n${input.note}` : ""}`, createdAt: now, shared: true });
  });
  return NextResponse.json({ project: updated });
}

export const POST = withViewerVault(handlePOST);
