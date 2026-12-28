import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CompileError, boardCatalogId, boardFlashFor, enqueueCompile, joinableCompile, pushCompileStatus, sketchFor } from "../../../../lib/firmware-flash";
import { MASKED_COMPILE_NOTE } from "../../../../lib/device/secret-slots";
import { outcomeText, startFlashCompile } from "../../../../lib/code-space/compile";
import { probeCompiler } from "../../../../lib/code-space/compiler";
import { notesOf } from "../../../../lib/firmware-notes";
import { hasUnits, unitById } from "../../../../lib/units";
import { helperStatus } from "../../../../lib/helper-relay";
import { getProject } from "../../../../lib/local-project-store";
import { hit } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 서버 컴파일이 거절한 이유를 이 주소가 예전부터 쓰던 이름으로 맞춘다
const SERVER_CODE: Record<string, string> = { no_firmware: "no_sketch", not_arduino: "no_sketch", linux: "no_sketch", pick_unit: "no_unit" };

const Body = z.object({ projectId: z.string().uuid(), unitId: z.string().regex(/^[a-z][a-z0-9_]{0,23}$/).optional() }).strict();

// 화면의 "펌웨어 만들기".
// 그 사람 컴퓨터의 연결 앱이 켜져 있으면 연결 앱에게 맡긴다(소스와 보드 설정만 건넨다).
// 연결 앱이 없으면 서버가 컴파일한다(CODE_COMPILE이 꺼져 있지 않고 그 보드의 지원 파일이 있을 때).
// 어느 쪽이든 화면은 같은 주소(/api/helper/compile/<id>, /binary)로 진행과 결과를 받는다.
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
  if (!helperStatus(viewer.user.id).online) {
    const compiler = await probeCompiler();
    if (!compiler.available) return NextResponse.json({ error: "컴퓨터의 달그락 연결 앱이 꺼져 있어요. 연결 앱을 켜면 여기서 펌웨어를 만들 수 있어요.", code: "offline" }, { status: 409 });
    const started = await startFlashCompile({ userId: viewer.user.id, project, unitId: parsed.data.unitId ?? null });
    if (started.status === "refused") return NextResponse.json({ error: outcomeText(started), code: SERVER_CODE[started.code] ?? started.code }, { status: started.code === "rate" ? 429 : started.code === "pick_unit" || started.code === "no_unit" ? 400 : 409 });
    return NextResponse.json({ jobId: started.jobId, version: started.version, board: started.board, files: started.files, by: "server" });
  }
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
    const request = { fqbn: board.fqbn, core: board.core, coreUrl: board.coreUrl, coreVersion: board.coreVersion ?? null, chip: board.chip, layout: board.layout, sketchName: sketch.sketchName, files: sketch.files };
    // 달그락이 같은 코드를 이미 컴파일하고 있으면 새로 만들지 않고 그 일을 이어서 본다
    const joined = joinableCompile({ userId: viewer.user.id, projectId: project.id, unitId: unit?.id, request });
    if (joined) return NextResponse.json({ jobId: joined.id, version, board: board.boardName, files: sketch.files.map((f) => f.name), by: joined.by });
    const job = enqueueCompile({ userId: viewer.user.id, projectId: project.id, unitId: unit?.id, version, request });
    if (sketch.masked?.length) pushCompileStatus(job.id, viewer.user.id, MASKED_COMPILE_NOTE(sketch.masked));
    return NextResponse.json({ jobId: job.id, version, board: board.boardName, files: sketch.files.map((f) => f.name), by: "helper" });
  } catch (error) {
    if (error instanceof CompileError) return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
    throw error;
  }
}

export const POST = withViewerVault(handlePOST);
