import { randomUUID } from "node:crypto";
import { z } from "zod";
import { effectiveSteps, ensureBuildGuide, GuideError, guideBrief, recordStep, reportStuck, resolveStuck, StuckError, symptomsFor, viewBuildGuide } from "../build-guide";
import { getProject, mutateProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";

// 만들기(Build) 가이드 도구. 가이드 자체(자리·단계·중간 테스트·그림)는 서버가 회로 기록과 하우징 계획에서
// 만든다. 달그락은 읽고, 단계의 글을 다듬고, 사람이 말해 준 결과와 막힘을 적고, 막힘을 푼다.
// 세 길(커넥터·연결 앱·웹 안의 AI)이 같은 도구를 쓴다.

export const GUIDE_SECTION = `## 만들기 가이드 (get_build_guide · refine_build_step · record_build_step · report_stuck · resolve_stuck · plan_build_sessions)
만들기 화면은 '자리(하루)' 단위다. 자리마다 작업 목표(끝나면 손에 남는 것), 나란히 도는 줄(출력이 도는 동안 납땜), 한 번에 하나인 단계가 있다. 가이드는 서버가 회로 기록·하우징 계획에서 바로 만든다. 네가 만들기를 기다리지 않는다.
- 사람이 만들기에 들어왔거나 조립·출력·납땜을 말하면 get_build_guide부터 읽는다. '지금 단계' 한 가지만 말한다. 다음 단계들을 늘어놓지 않는다.
- 결과에 "가이드를 보일 수 없어요 [코드]"가 오면 화면이 비어 있다는 뜻이다. 적힌 '다음에 할 일'을 바로 한다. 사람에게 넘기지 않는다.
- 단계의 글은 짧게 둔다. 제목은 두세 낱말, 할 일은 한 문장. refine_build_step은 글만 다듬는다(핀·부품·순서는 회로 기록을 따른다. 바꾸려면 회로나 조립 가이드를 고친다).
- 사람이 "했어요"라고 하면 record_build_step으로 적는다. 사람이 말하지 않은 단계를 끝난 것으로 적지 않는다.
- 사람이 대화에서 막혔다고 하면 report_stuck으로 적는다(증상은 그 단계의 선택지에서 고른다). 화면의 '막혔어요'로 온 말에는 단계 맥락이 이미 붙어 있으니 다시 묻지 않는다.
- 열린 막힘에는 resolve_stuck으로 답한다: 한두 문장의 답, 필요하면 앞에 끼울 고치기 단계 하나(fix)나 다시 할 단계(redo). "뜨겁거나 냄새"는 전원을 뽑은 것을 확인하기 전에는 풀지 않는다.
- 사람이 예약한 시간이 있으면 plan_build_sessions로 한 자리의 시간(분)을 맞춘다. 자리는 서버가 다시 나눈다.
`;

const ensured = async (projectId: string): Promise<LocalProject> => mutateProject(projectId, (p) => { ensureBuildGuide(p); });
const short = (max: number, what: string) => z.string().trim().min(1).max(max, `${what}은(는) ${max}자 안쪽으로 짧게 써 주세요.`);
const oneSentence = (text: string) => text.split(/(?<=[.!?요])\s+(?=\S)/).length <= 1;
const guarded = async <T>(run: () => Promise<T>): Promise<T> => { try { return await run(); } catch (error) { if (error instanceof GuideError || error instanceof StuckError) throw new ToolError(error.message); throw error; } };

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
      return { text: guideBrief(project), data: view.state === "ready" ? { state: "ready", finished: view.finished, sessions: view.sessions.map((s) => ({ id: s.id, title: s.title, where: s.where, minutes: s.minutes, outcome: s.outcome.map((o) => o.text), done: s.done, total: s.total, tracks: s.tracks.map((t) => ({ id: t.id, minutes: t.minutes, finishesHere: t.finishesHere })), steps: s.steps.map((x) => ({ id: x.id, title: x.title, kind: x.kind, status: x.status })) })), current, openStuck: view.openStuck } : view };
    }
  },
  {
    name: "refine_build_step", title: "만들기 단계의 글 다듬기",
    description: "한 단계의 글만 다듬는다: 제목(title, 12자 안쪽), 할 일(action, 한 문장 60자 안쪽), 된 모습(doneLook), 흔한 실수(mistake). 핀·부품·순서·중간 테스트는 바뀌지 않는다. 가이드를 다시 만들어도 같은 단계에 남는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "stepId"], properties: { projectId: projectIdSchema, stepId: { type: "string", description: "get_build_guide의 단계 id" }, title: { type: "string" }, action: { type: "string" }, doneLook: { type: "string" }, mistake: { type: "string" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), stepId: z.string().min(1).max(120), title: short(12, "제목").optional(), action: short(60, "할 일").optional(), doneLook: short(60, "된 모습").optional(), mistake: short(60, "흔한 실수").optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      if (parsed.action && !oneSentence(parsed.action)) throw new ToolError("할 일은 한 문장으로 써 주세요. 한 단계에 동작 하나예요.");
      const { projectId, stepId, ...text } = parsed;
      if (!Object.keys(text).length) throw new ToolError("다듬을 글을 하나 이상 넣어 주세요.");
      const updated = await mutateProject(projectId, (p) => {
        ensureBuildGuide(p);
        const record = p.buildGuide!;
        if (!record.guide.steps.some((s) => s.id === stepId)) throw new ToolError(`단계 ${stepId}가 가이드에 없어요. get_build_guide로 id를 확인해 주세요.`);
        record.state.overrides = { ...record.state.overrides, [stepId]: { ...record.state.overrides?.[stepId], ...text } };
        record.state.updatedAt = new Date().toISOString();
      });
      return { text: `단계 ${stepId}의 글을 다듬었어요.\n\n${guideBrief(updated)}` };
    }
  },
  {
    name: "record_build_step", title: "만들기 단계 결과 적기",
    description: "사람이 말해 준 단계의 결과를 적는다: done(했어요) / skipped(건너뜀, note에 까닭) / redo(다시). 사람이 말하지 않은 단계는 적지 않는다. 전원 넣기 전 확인은 까닭 없이 건너뛸 수 없다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "stepId", "status"], properties: { projectId: projectIdSchema, stepId: { type: "string" }, status: { type: "string", enum: ["done", "skipped", "redo"] }, note: { type: "string" } } },
    run: async (input, context) => guarded(async () => {
      const parsed = z.object({ projectId: z.string().uuid(), stepId: z.string().min(1).max(120), status: z.enum(["done", "skipped", "redo"]), note: z.string().max(300).optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const updated = await mutateProject(parsed.projectId, (p) => { ensureBuildGuide(p); p.buildGuide!.state = recordStep(p.buildGuide!, parsed.stepId, parsed.status, "agent", parsed.note); });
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
    description: "열린 막힘에 답한다. resolution은 사람이 읽을 한두 문장. 필요하면 fix(앞에 끼울 고치기 단계 하나: 제목 12자, 할 일 한 문장)나 redo(다시 할 단계 id들)를 함께 준다. 답하면 멈춰 둔 단계가 다시 열린다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "stuckId", "resolution"], properties: { projectId: projectIdSchema, stuckId: { type: "string" }, resolution: { type: "string" }, redo: { type: "array", items: { type: "string" } }, fix: { type: "object", additionalProperties: false, required: ["title", "action", "doneLook"], properties: { title: { type: "string" }, action: { type: "string" }, doneLook: { type: "string" }, mistake: { type: "string" }, tools: { type: "array", items: { type: "string" } }, minutes: { type: "number" } } } } },
    run: async (input, context) => guarded(async () => {
      const parsed = z.object({ projectId: z.string().uuid(), stuckId: z.string().min(1).max(40), resolution: z.string().trim().min(1).max(300), redo: z.array(z.string().max(120)).max(10).optional(), fix: z.object({ title: short(12, "제목"), action: short(60, "할 일"), doneLook: short(60, "된 모습"), mistake: short(60, "흔한 실수").optional(), tools: z.array(z.string().max(30)).max(6).optional(), minutes: z.number().int().min(1).max(120).optional() }).strict().optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      if (parsed.fix && !oneSentence(parsed.fix.action)) throw new ToolError("고치기 단계의 할 일은 한 문장으로 써 주세요.");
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
