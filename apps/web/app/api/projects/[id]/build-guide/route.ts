import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { askText, chooseWay, connectWay, editSteps, ensureBuildGuide, GuideError, guideStale, planRepeat, recordStep, reportStuck, resolveStuck, serverSteps, StuckError, tickStep, tickSteps, viewBuildGuide } from "../../../../../lib/build-guide";
import { closeLinked } from "../../../../../lib/build-guide/step-cards";
import { dispatchForUser } from "../../../../../lib/dispatcher";
import { withCodeSpace } from "../../../../../lib/code-space/service";
import { snapshot } from "../../../../../lib/history";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { namePlaces, PlaceError } from "../../../../../lib/unit-places";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// 만들기 화면이 읽고 쓰는 자리. 사람은 여기로, 달그락은 MCP 도구(lib/tools/build-guide-tools.ts)로 온다.
//
// GET은 가이드가 없거나 설계가 바뀌었으면 그 자리에서 다시 만든다. AI(커넥터·연결 앱·웹 안의 AI)를
// 기다리지 않으므로 만들기 화면이 비어 있는 일이 없다. 그래도 보일 것이 없으면(설계 자체가 없음, 회로가 막힘)
// state: "blocked"와 사람에게 보일 한 줄만 준다. 빈 목록을 ready로 내보내지 않는다.
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("done"), stepId: z.string().min(1).max(120), note: z.string().max(300).optional() }).strict(),
  z.object({ action: z.literal("skip"), stepId: z.string().min(1).max(120), note: z.string().max(300).optional() }).strict(),
  z.object({ action: z.literal("redo"), stepId: z.string().min(1).max(120) }).strict(),
  z.object({ action: z.literal("stuck"), stepId: z.string().min(1).max(120), symptomId: z.string().min(1).max(40), text: z.string().max(600).optional(), hasPhoto: z.boolean().optional() }).strict(),
  // 묶음 안의 한 자리(구멍, 자른 선, 한 대)를 끝냈다. 단계는 그대로다
  z.object({ action: z.literal("tick"), stepId: z.string().min(1).max(120), key: z.string().min(1).max(200), on: z.boolean() }).strict(),
  // 체크한 여러 대를 한 번에 확인한다. finish: 다 했으면 단계도 끝낸다
  z.object({ action: z.literal("ticks"), stepId: z.string().min(1).max(120), items: z.array(z.object({ key: z.string().min(1).max(200), on: z.boolean() }).strict()).min(1).max(200), finish: z.boolean().optional() }).strict(),
  // 같은 작업 되풀이에서 오늘 만들 개수. 나머지는 끝난 것으로 적지 않는다
  z.object({ action: z.literal("plan"), stepId: z.string().min(1).max(120), today: z.number().int().min(1).max(200) }).strict(),
  // 그냥 물어보기: 아무것도 적지 않고, 단계의 맥락을 붙인 글만 돌려준다
  z.object({ action: z.literal("ask"), stepId: z.string().min(1).max(120), text: z.string().max(600).optional(), hasPhoto: z.boolean().optional() }).strict(),
  z.object({ action: z.literal("unstuck"), stuckId: z.string().min(1).max(40) }).strict(),
  // 달그락이 뺀 단계를 사람이 되돌린다
  z.object({ action: z.literal("restore"), stepId: z.string().min(1).max(120) }).strict(),
  // 번호마다 어디에 쓰는 것인지: 사람이 확인한 이름을 이름표(set_unit_setup의 instances와 같은 자리)에 적는다. 번호와 설정값은 그대로다
  z.object({ action: z.literal("places"), unitId: z.string().min(1).max(24), names: z.record(z.string().max(24), z.string().max(60)) }).strict(),
  z.object({ action: z.literal("places_keep"), unitId: z.string().min(1).max(24) }).strict(),
  // 잇는 방식 고르기: 설계도의 connection을 바꾼다(대장의 set_build_plan과 같은 값)
  z.object({ action: z.literal("connect_way"), way: z.enum(["solder", "breadboard"]) }).strict(),
  z.object({ action: z.literal("session_minutes"), minutes: z.number().int().min(30).max(600) }).strict()
]);

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  let project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  let rebuilt = false;
  if (guideStale(project)) {
    // 예전에 만든 코드에는 '무엇을 하는 프로그램인가'가 적혀 있지 않다: 가이드를 다시 만들 때 코드의 설명을 한 번 읽어 채운다
    if (project.codeSpace?.firmware.main && project.codeSpace.firmware.about === undefined) await withCodeSpace(id, project.ownerId ?? null, { create: false }, () => null).catch(() => null);
    project = await mutateProject(id, (p) => { ensureBuildGuide(p); });
    // 다시 만들었으면 화면이 쥔 프로젝트도 옛 단계 수를 갖고 있다: 함께 돌려준다(머리글과 작업 목표의 단계 수가 갈리지 않게). 만들지 못한 때에는 돌려주지 않는다(다시 읽기가 되풀이되지 않게)
    rebuilt = !guideStale(project);
  }
  return NextResponse.json({ view: viewBuildGuide(project), ...(rebuilt ? { project } : {}) }, { headers: { "cache-control": "private, no-store" } });
}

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
  try {
    if (input.action === "ask") {
      const { readiness } = ensureBuildGuide(project);
      if (!readiness.ok) throw new GuideError(readiness.personLine);
      const askId = randomUUID().slice(0, 8);
      return NextResponse.json({ ask: { id: askId, chief: askText(project.buildGuide!.guide, project.buildGuide!.state, input, askId) } });
    }
    // 막혔어요: 바로 해 볼 것(firstAid)과 대장에게 보낼 글(chief)을 함께 돌려준다. 화면이 chief를 대화로 보낸다.
    let stuck: { firstAid: string; chief: string; stuckId: string; urgent: boolean } | null = null;
    let handed = false;
    const updated = await mutateProject(id, (p) => {
      const { readiness } = ensureBuildGuide(p);
      if (!readiness.ok) throw new GuideError(readiness.personLine);
      const record = p.buildGuide!, before = viewBuildGuide(p), links = before.state === "ready" ? before.cards ?? {} : {};
      if (input.action === "done" || input.action === "redo") record.state = recordStep(record, input.stepId, input.action, "person", input.action === "done" ? input.note : undefined);
      else if (input.action === "tick") record.state = tickStep(record, input.stepId, input.key, input.on);
      else if (input.action === "ticks") record.state = tickSteps(record, input.stepId, input.items, input.finish);
      else if (input.action === "plan") record.state = planRepeat(record, input.stepId, input.today);
      else if (input.action === "skip") record.state = recordStep(record, input.stepId, "skipped", "person", input.note);
      else if (input.action === "stuck") {
        const result = reportStuck(record.guide, record.state, input, randomUUID().slice(0, 8));
        record.state = result.state;
        stuck = { firstAid: result.report.firstAid, chief: result.chief, stuckId: result.report.id, urgent: result.report.adapted === "stopped" };
      } else if (input.action === "unstuck") record.state = resolveStuck(record.guide, record.state, { stuckId: input.stuckId, resolution: "직접 풀었어요." }, "person");
      else if (input.action === "restore") { const r = editSteps(p, serverSteps(p), record.state, [{ op: "restore", id: input.stepId }], () => ""); if (!r.done.length) throw new GuideError("되돌릴 단계를 찾지 못했어요."); record.state = r.state; ensureBuildGuide(p); }
      else if (input.action === "places") { namePlaces(p, input.unitId, input.names, new Date().toISOString()); ensureBuildGuide(p); }
      else if (input.action === "places_keep") record.state = { ...record.state, placesKept: { ...record.state.placesKept, [input.unitId]: true } };
      else if (input.action === "connect_way") {
        const now = connectWay(p);
        if (!now) throw new GuideError("이 설계는 방식을 바꾸려면 회로를 고쳐야 해요. 대장에게 말해 주세요.");
        if (now !== input.way) { snapshot(p, "buildPlan", "build_screen", "잇는 방식 바꾸기 전"); chooseWay(p, input.way); ensureBuildGuide(p); }
      }
      else { record.options = { sessionMinutes: input.minutes }; ensureBuildGuide(p); }
      // 달그락이 맡긴 카드와 같은 일이면 단계를 끝낼 때 카드도 함께 끝난다: 같은 일에 단추를 두 번 누르지 않는다
      if ("stepId" in input && before.state === "ready" && record.state.results[input.stepId]?.status === "done") handed = closeLinked(p, links, before.steps.find((s) => s.id === input.stepId) ?? { id: input.stepId, title: input.stepId }).length > 0;
    });
    if (handed && viewer.kind === "user") await dispatchForUser(viewer.user.id).catch(() => null);
    return NextResponse.json({ project: updated, view: viewBuildGuide(updated), stuck });
  } catch (error) {
    if (error instanceof GuideError || error instanceof PlaceError || error instanceof StuckError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
