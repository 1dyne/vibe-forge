import { randomUUID } from "node:crypto";
import { z } from "zod";
import { editSteps, effectiveSteps, ensureBuildGuide, GuideError, guideBrief, recordStep, reportStuck, resolveStuck, serverSteps, StuckError, symptomsFor, viewBuildGuide, type EditInput } from "../build-guide";
import { closeLinked } from "../build-guide/step-cards";
import { MAX_NETS } from "../limits";
import { getProject, mutateProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";

// 만들기(Build) 가이드 도구. 가이드 자체(자리·단계·중간 테스트·그림)는 서버가 회로 기록과 하우징 계획에서
// 만든다. 달그락은 읽고, 단계의 글을 다듬고, 사람이 말해 준 결과와 막힘을 적고, 막힘을 푼다.
// 세 길(커넥터·연결 앱·웹 안의 AI)이 같은 도구를 쓴다.

export const GUIDE_SECTION = `## 만들기 가이드 (get_build_guide · refine_build_step · edit_build_steps · record_build_step · report_stuck · resolve_stuck · plan_build_sessions)
만들기 화면은 '자리(하루)' 단위다. 자리마다 작업 목표(끝나면 손에 남는 것), 나란히 도는 줄(출력이 도는 동안 납땜), 한 번에 하나인 단계가 있다. 가이드는 서버가 회로 기록·하우징 계획에서 바로 만든다. 네가 만들기를 기다리지 않는다.
- 사람이 만들기에 들어왔거나 조립·출력·납땜을 말하면 get_build_guide부터 읽는다. '지금 단계' 한 가지만 말한다. 다음 단계들을 늘어놓지 않는다.
- 결과에 "가이드를 보일 수 없어요 [코드]"가 오면 화면이 비어 있다는 뜻이다. 적힌 '다음에 할 일'을 바로 한다. 사람에게 넘기지 않는다.
- 날(1일차, 2일차)은 권장이다. 사람이 이어서 하면 다음 날의 일로 바로 간다. 내일 하라고 하거나 날에 맞춰 멈추게 하지 않는다.
- 단계의 글은 사람이 한눈에 읽게 짧은 편이 좋다. 설명이 더 필요하면 lines에 한 줄씩 나눠 길게 써도 된다(refine_build_step).
- 가이드를 네 뜻대로 고칠 수 있다(edit_build_steps): 단계를 더하고(add) 옮기고(move) 빼고(remove) 고쳐 쓰고(rewrite) 그대로 두기(keep)로 못 박는다. 단계의 종류는 자유롭게 적는다("윤활하기", "바느질"). 설계가 바뀌어 가이드를 새로 만들어도 남는다. 서버가 만든 순서가 이 물건에 맞지 않으면 참지 말고 고친다.
- 고친 결과는 거절하지 않고 저장한 뒤 순서·안전 검사에 돌린다. "꼭 볼 것"은 사람 화면에도 보인다. 고치거나, 맞다면 왜 그런지 사람에게 말한다. 전원 넣기 전 확인과 '전원을 빼요'는 빼지 않는 것이 좋고, 빼면 사람에게 빠졌다고 보인다.
- doneLook·mistake에는 눈에 보이거나 들리는 것만 적는다("초록 불이 세 번 깜빡여요"). 명령어·기록 줄(log=…, dump, 0x68)이 든 문장은 화면의 '자세히'로 접힌다. '펌웨어'는 '코드'라고 쓴다.
- 같은 일을 작업 카드와 단계 둘로 시키지 않는다. 카드로도 넘겨야 하면 update_work_card의 step에 단계 id를 적는다(단계를 끝내면 카드도 끝난다).
- 몸체 단계(kind housing·close)는 동작 확인 뒤에 온다. 닫은 뒤에 또 켜 볼 일은 네 단계로 더한다.
- "너만 볼 것"은 사람에게 안 보인다. 네가 단계를 더하거나, 이미 된 것이면 둔다.
- 사람이 "했어요"라고 하면 record_build_step으로 적는다. 사람이 말하지 않은 단계를 끝난 것으로 적지 않는다.
- 사람이 대화에서 막혔다고 하면 report_stuck으로 적는다(증상은 그 단계의 선택지에서 고른다). 화면의 '막혔어요'로 온 말에는 단계 맥락이 이미 붙어 있으니 다시 묻지 않는다.
- 열린 막힘에는 resolve_stuck으로 답한다: 한두 문장의 답, 필요하면 앞에 끼울 고치기 단계 하나(fix)나 다시 할 단계(redo). "뜨겁거나 냄새"는 전원을 뽑은 것을 확인하기 전에는 풀지 않는다.
- 사람이 예약한 시간이 있으면 plan_build_sessions로 한 자리의 시간(분)을 맞춘다. 자리는 서버가 다시 나눈다.
`;

const ensured = async (projectId: string): Promise<LocalProject> => mutateProject(projectId, (p) => { ensureBuildGuide(p); });
const line = (max: number) => z.string().trim().min(1).max(max);
// 글의 한도는 넉넉하다: 화면은 줄마다 넘기며 보인다
const TEXT = { title: line(80), action: line(1000), lines: z.array(line(500)).max(30), doneLook: line(400), mistake: line(400) };
const PIN = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}\.[^\s.][^\s]{0,39}$/, "선의 끝은 \"부품.핀\"으로 적어요 (예: U1.D21)");
const STEP = {
  ...TEXT, kind: line(30), parts: z.array(line(40)).max(60), wires: z.array(z.object({ from: PIN, to: PIN }).strict()).max(MAX_NETS), tools: z.array(line(60)).max(20),
  minutes: z.number().int().min(1).max(1440), waitMinutes: z.number().int().min(0).max(43200), where: z.enum(["makerspace", "home", "any"]), phase: z.enum(["bench", "body", "try"]), needsCode: z.boolean()
};
const { title: _t, action: _a, ...EXTRA } = STEP;
const AddStep = z.object({ title: STEP.title, action: STEP.action }).extend(z.object(EXTRA).partial().shape).strict();
const EditStep = z.object(STEP).partial().strict();
const STEP_ID = z.string().min(1).max(120);
const Edit = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), key: z.string().regex(/^[a-z0-9-]{1,30}$/).optional(), after: STEP_ID.optional(), before: STEP_ID.optional(), step: AddStep }).strict(),
  z.object({ op: z.literal("move"), id: STEP_ID, after: STEP_ID.optional(), before: STEP_ID.optional() }).strict(),
  z.object({ op: z.literal("remove"), id: STEP_ID, why: z.string().max(300).optional() }).strict(),
  z.object({ op: z.literal("rewrite"), id: STEP_ID, step: EditStep }).strict(),
  z.object({ op: z.literal("keep"), id: STEP_ID }).strict(),
  z.object({ op: z.literal("restore"), id: STEP_ID }).strict()
]);
/** 한 프로젝트에 쌓아 두는 고친 일의 수. 기록이 끝없이 커지지 않게 하는 한도다 */
const MAX_EDITS = 400;
const guarded = async <T>(run: () => Promise<T>): Promise<T> => { try { return await run(); } catch (error) { if (error instanceof GuideError || error instanceof StuckError) throw new ToolError(error.message); throw error; } };

/** 가이드를 고치고 바로 다시 얹는다 */
async function edited(projectId: string, edits: EditInput[]) {
  let report: ReturnType<typeof editSteps> | null = null;
  const project = await mutateProject(projectId, (p) => {
    ensureBuildGuide(p);
    const record = p.buildGuide!;
    report = editSteps(p, serverSteps(p), record.state, edits, () => randomUUID().slice(0, 6));
    if ((report.state.edits?.length ?? 0) > MAX_EDITS) throw new ToolError(`고친 단계가 너무 많이 쌓였어요(${MAX_EDITS}개까지). restore로 쓰지 않는 것을 되돌려 주세요.`);
    record.state = report.state;
    ensureBuildGuide(p);
  });
  return { project, ...(report as unknown as ReturnType<typeof editSteps>) };
}

export const tools: ToolDefinition[] = [
  {
    name: "get_build_guide", title: "만들기 가이드 읽기",
    description: "만들기 화면의 가이드를 읽는다: 자리(하루)마다의 작업 목표·시간·장소, 지금 단계 한 가지(할 일, 핀, 된 모습, 흔한 실수, 중간 테스트), 열린 막힘. 가이드가 없거나 설계가 바뀌었으면 서버가 회로 기록·하우징 계획에서 바로 다시 만든다. 화면을 비워 둘 수밖에 없으면 그 이유와 네가 다음에 할 일을 돌려준다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      await kit.ownedProject(projectId, context);
      const project = await ensured(projectId);
      const view = viewBuildGuide(project);
      const current = view.state === "ready" && view.current ? { ...view.current, picture: undefined, symptoms: view.current.symptoms.map((s) => ({ id: s.id, label: s.label })) } : null;
      return { text: guideBrief(project), data: view.state === "ready" ? { state: "ready", finished: view.finished, sessions: view.sessions.map((s) => ({ id: s.id, title: s.title, ...(s.work ? { work: s.work } : {}), where: s.where, minutes: s.minutes, left: s.left, outcome: s.outcome.map((o) => o.text), done: s.done, total: s.total, tracks: s.tracks.map((t) => ({ id: t.id, minutes: t.minutes, finishesHere: t.finishesHere })), steps: s.steps.map((x) => ({ id: x.id, title: x.title, kind: x.kind, status: x.status, ...(x.keep ? { keep: true } : {}) })) })), current, openStuck: view.openStuck, ...(view.findings ? { findings: view.findings } : {}) } : view };
    }
  },
  {
    name: "refine_build_step", title: "만들기 단계의 글 다듬기",
    description: "한 단계의 글을 다듬는다: 제목(title), 할 일(action), 한 줄씩 넘겨 보는 자세한 순서(lines, 30줄까지), 된 모습(doneLook), 흔한 실수(mistake). action만 주면 예전 줄은 빠지고 그 글 한 장이 된다. 핀·부품·순서는 그대로다(그것까지 바꾸려면 edit_build_steps). 가이드를 다시 만들어도 같은 단계에 남는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "stepId"], properties: { projectId: projectIdSchema, stepId: { type: "string", description: "get_build_guide의 단계 id" }, title: { type: "string" }, action: { type: "string" }, lines: { type: "array", items: { type: "string" } }, doneLook: { type: "string" }, mistake: { type: "string" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), stepId: STEP_ID }).extend(z.object(TEXT).partial().shape).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const { projectId, stepId, ...text } = parsed;
      if (!Object.keys(text).length) throw new ToolError("다듬을 글을 하나 이상 넣어 주세요.");
      const updated = await edited(projectId, [{ op: "rewrite", id: stepId, step: text }]);
      if (updated.missed.length) throw new ToolError(updated.missed[0]);
      return { text: `단계 ${stepId}의 글을 다듬었어요.\n\n${guideBrief(updated.project)}` };
    }
  },
  {
    name: "edit_build_steps", title: "만들기 단계 더하기·옮기기·빼기",
    description: "만들기 화면의 단계를 네 뜻대로 고친다. edits를 차례대로 한다: add(더하기: step과 after 또는 before) · move(옮기기) · remove(빼기, why에 까닭) · rewrite(고쳐 쓰기: 바꿀 것만) · keep(그대로 두기: 지금 글과 선을 못 박아 서버가 새로 만들지 않는다) · restore(서버가 만든 대로 되돌리기, id \"all\"이면 모두). step.kind는 자유롭게 적는다(아는 말: prepare, place, wire, solder, check, wait, flash, housing, close, tryout. 그 밖의 말은 그 말 그대로 보인다). wires는 [{from:\"U1.D21\", to:\"DISP1.SDA\"}]. 저장한 뒤 순서·안전 검사에 돌려 '꼭 볼 것'을 돌려주고 사람 화면에도 보인다. 설계가 바뀌어 가이드를 새로 만들어도 남는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "edits"], properties: { projectId: projectIdSchema, edits: { type: "array", minItems: 1, maxItems: 60, items: { type: "object", additionalProperties: false, required: ["op"], properties: {
      op: { type: "string", enum: ["add", "move", "remove", "rewrite", "keep", "restore"] }, id: { type: "string", description: "단계 id (add에는 쓰지 않는다)" }, key: { type: "string", description: "add: 새 단계의 이름표. id는 own:<key>가 된다. 같은 호출의 뒤 항목이 가리킬 수 있다" }, after: { type: "string" }, before: { type: "string" }, why: { type: "string" },
      step: { type: "object", additionalProperties: false, description: "add는 title·action이 꼭 있어야 한다", properties: { title: { type: "string" }, action: { type: "string" }, lines: { type: "array", items: { type: "string" } }, doneLook: { type: "string" }, mistake: { type: "string" }, kind: { type: "string" }, parts: { type: "array", items: { type: "string" }, description: "부품 ref" }, wires: { type: "array", items: { type: "object", additionalProperties: false, required: ["from", "to"], properties: { from: { type: "string" }, to: { type: "string" } } } }, tools: { type: "array", items: { type: "string" } }, minutes: { type: "integer" }, waitMinutes: { type: "integer", description: "손을 놓고 기다리는 시간(분)" }, where: { type: "string", enum: ["makerspace", "home", "any"] }, phase: { type: "string", enum: ["bench", "body", "try"] }, needsCode: { type: "boolean" } } }
    } } } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), edits: z.array(Edit).min(1).max(60) }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const r = await edited(parsed.projectId, parsed.edits as EditInput[]);
      if (!r.done.length) throw new ToolError(`고친 것이 없어요. ${r.missed.join(" / ")}`);
      const found = r.project.buildGuide!.guide.findings ?? [];
      return { text: [`단계를 고쳤어요: ${r.done.join(", ")}.`, r.missed.length ? `하지 못한 것: ${r.missed.join(" / ")}` : "", "", guideBrief(r.project)].filter((x, i) => x || i === 2).join("\n"), data: { added: r.added, missed: r.missed, findings: found, steps: effectiveSteps(r.project.buildGuide!.guide, r.project.buildGuide!.state).map((s) => ({ id: s.id, title: s.title, kind: s.kind, ...(s.keep ? { keep: true } : {}) })) } };
    }
  },
  {
    name: "record_build_step", title: "만들기 단계 결과 적기",
    description: "사람이 말해 준 단계의 결과를 적는다: done(했어요) / skipped(건너뜀, note에 까닭) / redo(다시). 사람이 말하지 않은 단계는 적지 않는다. 전원 넣기 전 확인은 까닭 없이 건너뛸 수 없다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "stepId", "status"], properties: { projectId: projectIdSchema, stepId: { type: "string" }, status: { type: "string", enum: ["done", "skipped", "redo"] }, note: { type: "string" } } },
    run: async (input, context) => guarded(async () => {
      const parsed = z.object({ projectId: z.string().uuid(), stepId: z.string().min(1).max(120), status: z.enum(["done", "skipped", "redo"]), note: z.string().max(300).optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const updated = await mutateProject(parsed.projectId, (p) => { ensureBuildGuide(p); const before = viewBuildGuide(p); p.buildGuide!.state = recordStep(p.buildGuide!, parsed.stepId, parsed.status, "agent", parsed.note); if (parsed.status === "done" && before.state === "ready") { const step = before.steps.find((s) => s.id === parsed.stepId); if (step) closeLinked(p, before.cards ?? {}, step); } });
      return { text: guideBrief(updated) };
    })
  },
  {
    name: "report_stuck", title: "막힘 적기 (사람이 대화에서 말했을 때)",
    description: "사람이 대화에서 어느 단계에서 막혔다고 했을 때 적는다. symptomId는 그 단계의 선택지(get_build_guide의 current.symptoms)에서 고르고, 사람의 말은 text에 그대로 둔다. 서버가 바로 해 볼 것을 돌려주고 가이드를 고친다(고치기 단계를 끼우거나, 다시 하기로 표시하거나, 멈춘다).",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "stepId", "symptomId"], properties: { projectId: projectIdSchema, stepId: { type: "string" }, symptomId: { type: "string" }, text: { type: "string" } } },
    run: async (input, context) => guarded(async () => {
      const parsed = z.object({ projectId: z.string().uuid(), stepId: z.string().min(1).max(120), symptomId: z.string().min(1).max(40), text: z.string().max(600).optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      let firstAid = "";
      const project = await getProject(parsed.projectId);
      const step = project?.buildGuide ? effectiveSteps(project.buildGuide.guide, project.buildGuide.state).find((s) => s.id === parsed.stepId) : null;
      if (step && !symptomsFor(step).some((s) => s.id === parsed.symptomId)) throw new ToolError(`이 단계에서 고를 수 있는 증상: ${symptomsFor(step).map((s) => `${s.id}(${s.label})`).join(", ")}`);
      const updated = await mutateProject(parsed.projectId, (p) => { ensureBuildGuide(p); const r = reportStuck(p.buildGuide!.guide, p.buildGuide!.state, parsed, randomUUID().slice(0, 8)); p.buildGuide!.state = r.state; firstAid = r.report.firstAid; });
      return { text: `막힘을 적었어요. 사람에게 바로 전할 것: ${firstAid}\n\n${guideBrief(updated)}` };
    })
  },
  {
    name: "resolve_stuck", title: "막힘 풀기",
    description: "열린 막힘에 답한다. resolution은 사람이 읽을 한두 문장. 필요하면 fix(앞에 끼울 고치기 단계 하나. 길면 lines에 한 줄씩)나 redo(다시 할 단계 id들)를 함께 준다. 답하면 멈춰 둔 단계가 다시 열린다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "stuckId", "resolution"], properties: { projectId: projectIdSchema, stuckId: { type: "string" }, resolution: { type: "string" }, redo: { type: "array", items: { type: "string" } }, fix: { type: "object", additionalProperties: false, required: ["title", "action", "doneLook"], properties: { title: { type: "string" }, action: { type: "string" }, lines: { type: "array", items: { type: "string" } }, doneLook: { type: "string" }, mistake: { type: "string" }, tools: { type: "array", items: { type: "string" } }, minutes: { type: "number" } } } } },
    run: async (input, context) => guarded(async () => {
      const parsed = z.object({ projectId: z.string().uuid(), stuckId: z.string().min(1).max(40), resolution: z.string().trim().min(1).max(600), redo: z.array(z.string().max(120)).max(10).optional(), fix: z.object({ title: TEXT.title, action: TEXT.action, lines: TEXT.lines.optional(), doneLook: TEXT.doneLook, mistake: TEXT.mistake.optional(), tools: STEP.tools.optional(), minutes: z.number().int().min(1).max(120).optional() }).strict().optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const updated = await mutateProject(parsed.projectId, (p) => { ensureBuildGuide(p); p.buildGuide!.state = resolveStuck(p.buildGuide!.guide, p.buildGuide!.state, parsed, "agent"); });
      return { text: `막힘을 풀었어요.\n\n${guideBrief(updated)}` };
    })
  },
  {
    name: "plan_build_sessions", title: "한 자리의 시간 맞추기",
    description: "사람이 메이커스페이스를 예약한 시간(분)에 맞춰 자리를 다시 나눈다. 서버가 출력 시간·납땜 자리 수·기다림을 보고 나눈다. 순서나 단계는 바뀌지 않는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "sessionMinutes"], properties: { projectId: projectIdSchema, sessionMinutes: { type: "integer", description: "한 자리에 쓸 수 있는 시간(분). 30~600" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), sessionMinutes: z.number().int().min(30).max(600) }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const updated = await mutateProject(parsed.projectId, (p) => { ensureBuildGuide(p); p.buildGuide!.options = { sessionMinutes: parsed.sessionMinutes }; ensureBuildGuide(p); });
      return { text: `한 자리를 ${parsed.sessionMinutes}분으로 맞췄어요.\n\n${guideBrief(updated)}` };
    }
  }
];
