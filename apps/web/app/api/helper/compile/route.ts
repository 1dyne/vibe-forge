import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CompileError, boardCatalogId, boardFlashFor, enqueueCompile, sketchFor } from "../../../../lib/firmware-flash";
import { notesOf } from "../../../../lib/firmware-notes";
import { hasUnits, unitById } from "../../../../lib/units";
import { helperStatus } from "../../../../lib/helper-relay";
import { getProject } from "../../../../lib/local-project-store";
import { hit } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

const Body = z.object({ projectId: z.string().uuid(), unitId: z.string().regex(/^[a-z][a-z0-9_]{0,23}$/).optional() }).strict();

// 화면의 "펌웨어 만들기". 그 사람 컴퓨터의 연결 앱에게 컴파일을 맡긴다.
// 서버는 컴파일하지 않는다. 소스와 보드 설정만 건넨다.
async function handlePOST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "펌웨어 만들기는 참여자 계정에서 쓸 수 있어요." }, { status: 403 });
  if (!hit("mcp", `compile:${viewer.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 눌러 주세요." }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  const project = await getProject(parsed.data.projectId);
  if (!project || !canAccess(viewer, project)) return notFound();
  if (!helperStatus(viewer.user.id).online) return NextResponse.json({ error: "컴퓨터의 달그락 연결 앱이 꺼져 있어요. 연결 앱을 켜면 여기서 펌웨어를 만들 수 있어요.", code: "offline" }, { status: 409 });
  // 장치가 여럿이면 고른 장치의 보드와 그 장치 폴더의 코드만 건넨다
  const blueprint = project.build?.blueprint;
  const unit = hasUnits(blueprint) && parsed.data.unitId ? unitById(blueprint, parsed.data.unitId) : null;
  if (hasUnits(blueprint) && !unit) return NextResponse.json({ error: "어느 장치의 펌웨어를 만들지 골라 주세요.", code: "no_unit" }, { status: 400 });
  if (unit && unit.platform !== "arduino") return NextResponse.json({ error: `${unit.name}는 Arduino로 만드는 장치가 아니에요. 화면의 순서대로 파일을 옮겨 주세요.`, code: "no_sketch" }, { status: 409 });
  const board = boardFlashFor(boardCatalogId(project, unit?.id));
  if (!board) return NextResponse.json({ error: "이 프로젝트의 보드를 아직 몰라요. 회로에 보드를 넣어 주세요.", code: "no_board" }, { status: 409 });
  const sketch = sketchFor(project, unit?.id);
  if (!sketch) return NextResponse.json({ error: "올릴 Arduino 펌웨어(.ino)가 아직 없어요. 달그락에게 펌웨어를 만들어 달라고 말해 주세요.", code: "no_sketch" }, { status: 409 });
  try {
    const version = sketch.version ?? notesOf(project, unit?.id)?.version ?? null;
    const job = enqueueCompile({ userId: viewer.user.id, projectId: project.id, version, request: { fqbn: board.fqbn, core: board.core, coreUrl: board.coreUrl, coreVersion: board.coreVersion ?? null, chip: board.chip, layout: board.layout, sketchName: sketch.sketchName, files: sketch.files } });
    return NextResponse.json({ jobId: job.id, version, board: board.boardName, files: sketch.files.map((f) => f.name) });
  } catch (error) {
    if (error instanceof CompileError) return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
    throw error;
  }
}

export const POST = withViewerVault(handlePOST);
