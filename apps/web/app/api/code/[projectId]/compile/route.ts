import { NextRequest, NextResponse } from "next/server";
import { compileCodeSpace, outcomeText, type CompileOutcome } from "../../../../../lib/code-space/compile";
import { CodeError } from "../../../../../lib/code-space/ops";
import { withCodeSpace } from "../../../../../lib/code-space/service";
import { compileRunning } from "../../../../../lib/firmware-flash";
import { getProject } from "../../../../../lib/local-project-store";
import { hit } from "../../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// 화면의 "컴파일". 일을 만들면 바로 jobId를 돌려주고(진행은 /api/helper/compile/<id>에서 읽는다),
// 끝난 결과(파일·줄이 붙은 오류)는 GET ?job= 으로 받는다. 결과는 이 서버의 메모리에 잠깐만 둔다.
const key = Symbol.for("dalgeurak.codeCompileOutcomes");
type Held = { userId: string; projectId: string; at: number; outcome: Promise<CompileOutcome> };
const held: Map<string, Held> = ((globalThis as Record<symbol, unknown>)[key] as Map<string, Held> | undefined) ?? new Map();
(globalThis as Record<symbol, unknown>)[key] = held;

const view = (outcome: CompileOutcome) => outcome.status === "refused"
  ? { status: "refused" as const, code: outcome.code, reason: outcome.reason, details: outcome.details ?? [], units: outcome.units ?? [], text: outcomeText(outcome) }
  : { status: "done" as const, ok: outcome.ok, jobId: outcome.jobId, board: outcome.board, version: outcome.version, problems: outcome.problems, logTail: outcome.logTail, images: outcome.images.map(({ name, size, offset }) => ({ name, size, offset })), by: outcome.by, remaining: outcome.remaining, unit: outcome.unit };

async function handlePOST(request: NextRequest, context: { params: Promise<{ projectId: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "컴파일은 참여자 계정에서 쓸 수 있어요." }, { status: 403 });
  if (!hit("mcp", `compile:${viewer.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 눌러 주세요." }, { status: 429 });
  const { projectId } = await context.params;
  const project = await getProject(projectId);
  if (!project || !canAccess(viewer, project)) return notFound();
  // 장치를 따로 적은 설계면 화면이 고른 장치의 id가 온다. 장치가 여럿인데 없으면 compileCodeSpace가 거절한다
  const body = (await request.json().catch(() => null)) as { unitId?: unknown; instance?: unknown } | null;
  const rawUnit = body?.unitId;
  if (rawUnit !== undefined && rawUnit !== null && (typeof rawUnit !== "string" || !/^[a-z][a-z0-9_]{0,23}$/.test(rawUnit))) return NextResponse.json({ error: "장치를 다시 골라 주세요." }, { status: 400 });
  const unitId = typeof rawUnit === "string" ? rawUnit : null;
  // 같은 장치 여러 대면 그 한 대의 번호를 넣어 컴파일한다. 설계에 없는 번호는 compileCodeSpace가 거절한다
  const instance = typeof body?.instance === "string" ? body.instance.slice(0, 24) : null;
  let opened;
  try { opened = await withCodeSpace(projectId, viewer.user.id, { create: false }, ({ space }) => structuredClone(space)); }
  catch (error) { if (error instanceof CodeError) return NextResponse.json({ error: error.message }, { status: 409 }); throw error; }
  for (const [id, item] of held) if (Date.now() - item.at > 30 * 60_000) held.delete(id);
  const userId = viewer.user.id;
  const source = opened;
  // 일이 만들어지면(jobId) 바로 답하고, 컴파일은 뒤에서 이어진다. 거절이면 그 이유를 바로 돌려준다.
  const first = await new Promise<{ jobId: string } | { outcome: CompileOutcome }>((resolve) => {
    const outcome: Promise<CompileOutcome> = compileCodeSpace({ userId, project: source.project, space: source.result, by: "person", unitId, instance, onJob: (jobId) => { held.set(jobId, { userId, projectId, at: Date.now(), outcome }); resolve({ jobId }); } });
    outcome.then((done) => resolve({ outcome: done }), () => resolve({ outcome: { status: "refused", code: "unavailable", reason: "컴파일을 시작하지 못했어요. 잠시 후 다시 해 주세요." } }));
  });
  if ("jobId" in first) return NextResponse.json({ jobId: first.jobId });
  return NextResponse.json(view(first.outcome), { status: first.outcome.status === "refused" ? (first.outcome.code === "rate" ? 429 : 409) : 200 });
}

async function handleGET(request: NextRequest, context: { params: Promise<{ projectId: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const { projectId } = await context.params;
  const jobId = request.nextUrl.searchParams.get("job");
  // job 없이 물으면 지금 도는 컴파일을 알려 준다(달그락이 시작한 것도). 없으면 null
  if (!jobId) {
    const project = await getProject(projectId);
    if (!project || !canAccess(viewer, project)) return notFound();
    const running = compileRunning(projectId);
    return NextResponse.json({ compiling: running ? { unitId: running.unitId, seconds: running.seconds, status: running.status, by: running.by } : null }, { headers: { "cache-control": "no-store" } });
  }
  const item = held.get(jobId);
  if (!item || item.userId !== viewer.user.id || item.projectId !== projectId) return NextResponse.json({ error: "그 컴파일 결과를 찾지 못했어요. 다시 컴파일해 주세요." }, { status: 404 });
  const outcome = await item.outcome.catch((): CompileOutcome => ({ status: "refused", code: "unavailable", reason: "컴파일이 중간에 멈췄어요. 다시 해 주세요." }));
  return NextResponse.json(view(outcome), { headers: { "cache-control": "no-store" } });
}

export const POST = withViewerVault(handlePOST);
export const GET = withViewerVault(handleGET);
