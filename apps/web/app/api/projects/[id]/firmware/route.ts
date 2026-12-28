import { placeOf, placeText } from "../../../../../lib/unit-places";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { boardCatalogId, boardFlashFor } from "../../../../../lib/firmware-flash";
import { addFlash } from "../../../../../lib/firmware-notes";
import { hasUnits, unitById } from "../../../../../lib/units";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 사람이 화면에서 펌웨어를 올린 기록. 브라우저로 올렸으면 화면이 끝날 때 보내고,
// Arduino IDE로 올렸으면 사람이 "IDE로 올렸어요"를 눌러 보낸다.
const Body = z.object({
  action: z.literal("flash"),
  method: z.enum(["web", "ide", "copy"]),
  /** 장치가 여럿인 설계에서 어느 장치인지, 같은 장치 여러 대면 어느 한 대인지 (lib/units.ts) */
  unitId: z.string().regex(/^[a-z][a-z0-9_]{0,23}$/).optional(),
  instance: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,23}$/).optional(),
  ok: z.boolean(),
  version: z.string().trim().min(1).max(32).nullable().optional(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  note: z.string().max(300).optional(),
  // 화면이 알아본 실패의 종류(lib/upload-trouble.ts). 사람이 그 자리에서 풀 수 있는 것은 대화에 적지 않는다
  trouble: z.enum(["port_busy", "port_gone", "no_boot", "wrong_board", "unknown"]).optional(),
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
  const blueprint = project.build?.blueprint;
  const unit = hasUnits(blueprint) && input.unitId ? unitById(blueprint, input.unitId) : null;
  if (hasUnits(blueprint) && !unit) return NextResponse.json({ error: "어느 장치에 올렸는지 골라 주세요." }, { status: 400 });
  if (!hasUnits(blueprint) && (input.unitId || input.instance)) return NextResponse.json({ error: "이 설계는 장치를 따로 나누지 않았어요." }, { status: 400 });
  if (unit && unit.count > 1 && !unit.instances.some((i) => i.id === input.instance)) return NextResponse.json({ error: `${unit.name}는 ${unit.count}대예요. 어느 한 대에 올렸는지 골라 주세요.` }, { status: 400 });
  if (unit && unit.count <= 1 && input.instance) return NextResponse.json({ error: "이 장치는 한 대뿐이에요." }, { status: 400 });
  const one = unit?.instances.find((i) => i.id === input.instance);
  const board = unit ? (boardFlashFor(boardCatalogId(project, unit.id))?.boardName ?? unit.board) : boardFlashFor(boardCatalogId(project))?.boardName ?? project.build?.blueprint.board ?? "보드 미정";
  const updated = await mutateProject(id, (p) => {
    const commit = input.source === "original" ? (input.commit ?? p.firmware?.original?.commit) : undefined;
    addFlash(p, { id: randomUUID(), version: input.version ?? null, at: now, board, method: input.method, by: "person", ok: input.ok, ...(input.sha256 ? { sha256: input.sha256 } : {}), ...(input.note ? { note: input.note } : {}), ...(unit ? { unitId: unit.id } : {}), ...(one ? { instance: one.id } : {}), ...(input.source ? { source: input.source } : {}), ...(commit ? { commit } : {}) });
    const how = input.source === "original" ? "원작의 방법으로" : input.method === "web" ? "이 화면에서" : input.method === "copy" ? "파일을 옮겨서" : "Arduino IDE로";
    const where = unit ? `${placeText(placeOf(project, unit.id, one?.id) ?? { name: unit.name })}(${board})` : board;
    // 다른 탭이 보드를 잡고 있던 것처럼 그 자리에서 다시 누르면 되는 실패는 올린 기록에만 남긴다.
    // 영어 오류 글도 사람의 말로 적지 않는다. 대장은 올린 기록의 note로 읽는다
    if (!input.ok && input.trouble && input.trouble !== "unknown") return;
    p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: input.ok ? `${input.source === "original" ? "원작 " : ""}${input.method === "copy" ? "프로그램" : "펌웨어"}${input.version ? ` ${input.version}` : ""}를 ${how} ${where}에 올렸어요.` : `펌웨어를 ${how} 올리다가 실패했어요.${input.note && !input.trouble ? `\n${input.note}` : ""}`, createdAt: now, shared: true });
  });
  return NextResponse.json({ project: updated });
}

export const POST = withViewerVault(handlePOST);
