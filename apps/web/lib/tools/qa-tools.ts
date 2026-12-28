import { randomUUID } from "node:crypto";
import { z } from "zod";
import { MAX_ASSEMBLY_STEPS } from "../limits";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { QA_AREAS, QaError, qaBrief, qaOf, recordQaResult, reportIssue, resolveIssue, setAgentItems, type AgentItemInput, type IssueInput } from "../qa";
import { releaseOf } from "../release";

// 제작 후 QA 도구. 체크리스트를 켜는 것은 사람이고, 달그락은 이 물건에 맞는 항목을 더하고
// 사람이 말해준 결과와 문제를 그대로 적는다.

export const GUIDE_SECTION = `## 제작 후 QA (get_qa · set_qa_checklist · record_qa_result · report_qa_issue · resolve_qa_issue)
조립과 테스트가 끝났다고 완성이 아니다. "책상에서 한 번 켜졌다"와 "써도 된다" 사이를 확인한다. 처음 만드는 사람은 무엇을 확인해야 하는지 모르므로 체크리스트로 준다.
- 체크리스트는 사람이 대시보드에서 켠다. 켜면 서버가 프로젝트에 있는 것(전지, 센서, 하우징, 앱)을 보고 기본 항목(id가 base:로 시작)을 만든다. 꺼져 있으면 켜 달라고 안내한다.
- 달그락은 set_qa_checklist로 이 물건에만 해당하는 항목을 더한다. 항목 하나는 "사람이 할 동작 하나(how) + 정상이면 무엇이 보이는지(expect)"다. 하드웨어를 모르는 사람이 읽는다: 낱말을 풀어 쓰고, 한 문장에 동작 하나만 넣는다.
- 숫자로 판단할 수 있는 항목은 measure에 무엇을·어떤 단위로·어느 범위(min, max)·몇 초 동안(holdSec)인지 적는다. 범위는 데이터시트나 설계 목표에서 온 값만 쓰고, 근거가 없으면 범위 없이 "값을 적어 주세요"로 둔다. 기본 항목 base:stable-30s처럼 범위가 비어 있는 항목은 같은 id로 다시 보내 이 물건에 맞는 범위를 채운다.
- 영역: power(전원) function(핵심 동작) stability(값이 안정적인지) calibration(보정) fault(고장 났을 때) firmware(펌웨어) fit(맞춤과 조립) durability(튼튼함) usability(처음 쓰는 사람) app(앱) safety(안전). 빠진 영역이 없는지 본다.
- 보정 계수·영점 값처럼 다음 버전에서 다시 볼 숫자는 calibration 영역의 항목으로 만들고(measure에 무엇을·단위만, 범위 없이) record_qa_result의 value에 사람이 읽어 준 값을 적는다. 그 값은 완성 기록에 남아 다음 버전에서 get_version_context로 읽힌다. 사람이 읽어 주지 않은 값은 적지 않는다.
- 값 없이 통과로 적히는 항목은 없다. 잴 것(measure)이 있는 항목은 범위가 없어도 잰 값(value)이 있어야 통과로 적힌다. 잴 것이 없는 항목은 사람이 본 것을 한 줄(note)로 적어야 한다. 사진으로 남겨야 하는 항목은 set_qa_checklist에서 proof="photo"로 정하고, 통과로 적을 때 사진에 무엇이 보이는지와 어디에 뒀는지를 note에 적는다(달그락은 QA 사진을 보관하지 않는다). 빠져 있으면 서버가 거절하고 무엇이 필요한지 알려 준다. 그 말을 사람에게 그대로 전하고, 사람이 말하지 않은 값이나 메모를 지어내 채우지 않는다.
- 한 번에 한 항목만 묻는다. 사람이 결과를 말해주면 record_qa_result로 그대로 적는다. 범위가 있는 항목은 값이 필요하고 판정은 서버가 한다. 사람이 말하지 않은 결과를 적지 않는다.
- 실패하면 문제가 자동으로 열린다. "되긴 하는데 불편해요", "값이 조금 흔들려요"처럼 통과·실패로 적기 어려운 것은 report_qa_issue로 적는다: 종류(design 설계가 틀림 · guide 안내가 틀림 · part 부품 차이 · firmware · software · usability 쓰기 불편함), 심각도(must 고치지 않으면 못 쓴다 · should · nice), 맡을 달그락.
- 문제를 바로 고치지 않는다. 문제는 다음 버전의 할 일이다. 지금 버전에서 고쳐서 다시 확인했으면 resolve_qa_issue로 어떻게 고쳤는지 적는다.
- 사람이 모든 항목에 답하면 대시보드에서 "완성"을 누를 수 있다. 완성은 사람만 한다.
`;

const Area = z.enum(QA_AREAS as [string, ...string[]]);
const Measure = z.object({ what: z.string().min(1).max(80), unit: z.string().min(1).max(12), min: z.number().finite().nullable().optional(), max: z.number().finite().nullable().optional(), holdSec: z.number().int().min(1).max(3600).nullable().optional() }).strict();
const Item = z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9:_-]{1,40}$/), area: Area, title: z.string().min(1).max(60), how: z.string().min(1).max(300), expect: z.string().min(1).max(300), measure: Measure.optional(), proof: z.enum(["note", "photo"]).optional() }).strict();
const areaSchema = { type: "string", enum: QA_AREAS };
const guard = async <T>(run: () => Promise<T>): Promise<T> => { try { return await run(); } catch (error) { if (error instanceof QaError) throw new ToolError(error.message); throw error; } };

export const tools: ToolDefinition[] = [
  {
    name: "get_qa", title: "QA 체크리스트와 문제 읽기",
    description: "제작 후 QA 체크리스트(항목마다 할 동작·기대·결과)와 열린 문제를 읽는다. 사람이 다 만들었다고 하거나, 써 보다가 이상한 점을 말할 때 먼저 호출한다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      const project = await kit.ownedProject(projectId, context);
      return { text: qaBrief(qaOf(project)), data: { qa: qaOf(project), version: releaseOf(project).current } };
    }
  },
  {
    name: "set_qa_checklist", title: "QA 항목 정하기 (이 물건에 맞는 확인)",
    description: "사람이 QA 체크리스트를 켠 뒤, 이 물건에만 해당하는 확인 항목을 더하거나 기본 항목(base:…)의 방법·범위를 이 물건에 맞게 고친다. 다시 호출하면 달그락이 만든 항목 전체가 이 목록으로 바뀐다(결과가 적힌 항목과 사람이 더한 항목은 남는다). 방법이나 기준을 바꾼 항목의 예전 결과는 지워진다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "items"], properties: { projectId: projectIdSchema, items: { type: "array", maxItems: 40, items: { type: "object", additionalProperties: false, required: ["id", "area", "title", "how", "expect"], properties: {
      id: { type: "string", description: "영문 소문자·숫자·-. 기본 항목을 고칠 때만 base:… 를 쓴다" }, area: areaSchema, title: { type: "string" },
      how: { type: "string", description: "사람이 할 동작. 한 문장에 동작 하나, 쉬운 말로" }, expect: { type: "string", description: "정상이면 무엇이 보이는지" },
      measure: { type: "object", additionalProperties: false, required: ["what", "unit"], properties: { what: { type: "string", description: "무엇을 재는지 (예: 가만히 둔 무게의 최대−최소)" }, unit: { type: "string" }, min: { type: ["number", "null"] }, max: { type: ["number", "null"] }, holdSec: { type: ["integer", "null"], description: "이 시간 동안 범위 안에 머물러야 하면" } } },
      proof: { type: "string", enum: ["note", "photo"], description: "잴 것이 없는 항목을 통과로 적을 때 남길 것. note(기본)=본 것 한 줄, photo=사진을 찍고 무엇이 찍혔는지·어디에 뒀는지" }
    } } } } },
    run: async (input, context) => guard(async () => {
      const { projectId, items } = z.object({ projectId: z.string().uuid(), items: z.array(Item).max(40) }).strict().parse(input);
      await kit.ownedProject(projectId, context);
      const updated = await mutateProject(projectId, (p) => { p.qa = setAgentItems(qaOf(p), items as AgentItemInput[], new Date().toISOString()); });
      return kit.stored(updated, context, `QA 항목을 정했어요.\n${qaBrief(qaOf(updated))}`);
    })
  },
  {
    name: "record_qa_result", title: "QA 결과 적기 (사람이 말해준 것)",
    description: "QA 한 항목에 대해 사람이 말해준 결과를 적는다. 범위가 있는 항목은 잰 값(value)이 필요하고 서버가 판정한다. 범위가 없는 항목은 status(pass·fail)를 적는데, 통과도 그 항목이 요구하는 것이 있어야 적힌다: 잴 것이 있으면 잰 값(value), 없으면 사람이 본 것 한 줄(note), 사진 항목이면 사진에 무엇이 보이는지와 어디에 뒀는지(note). 없으면 서버가 거절하고 무엇이 필요한지 알려 준다. 실패면 무엇이 달랐는지(note). 사람이 확인하지 않고 넘어가기로 했으면 status=skipped와 이유. 실패하면 문제가 자동으로 열린다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "itemId"], properties: { projectId: projectIdSchema, itemId: { type: "string" }, status: { type: "string", enum: ["pass", "fail", "skipped"] }, value: { type: ["number", "null"] }, note: { type: ["string", "null"], description: "사람이 본 것 그대로" } } },
    run: async (input, context) => guard(async () => {
      const parsed = z.object({ projectId: z.string().uuid(), itemId: z.string().min(1).max(60), status: z.enum(["pass", "fail", "skipped"]).optional(), value: z.number().finite().nullable().optional(), note: z.string().max(600).nullable().optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      let line = "";
      const updated = await mutateProject(parsed.projectId, (p) => {
        const r = recordQaResult(qaOf(p), parsed.itemId, parsed, "agent", releaseOf(p).current, { issue: randomUUID().slice(0, 8) }, new Date().toISOString());
        p.qa = r.state;
        line = `'${r.item.title}': ${r.item.result!.status === "pass" ? "통과" : r.item.result!.status === "fail" ? "실패" : "건너뜀(통과 아님)"}로 적었어요.${r.opened ? ` 문제 [${r.opened.id}]를 열었어요.` : ""}`;
      });
      return kit.stored(updated, context, `${line}\n${qaBrief(qaOf(updated))}`);
    })
  },
  {
    name: "report_qa_issue", title: "문제 적기 (불편함·흔들림·틀린 안내 등)",
    description: "만들거나 써 보다가 나온 문제를 적는다. 통과·실패로 적기 어려운 것(쓰기 불편함, 값이 조금 흔들림, 안내가 실제와 다름)도 여기에 적는다. 문제는 다음 버전의 할 일이 된다. 완성된 뒤에도 적을 수 있다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "kind", "severity", "title", "detail"], properties: { projectId: projectIdSchema, itemId: { type: ["string", "null"], description: "어느 QA 항목을 확인하다 나왔는지 (없으면 생략)" }, step: { type: ["integer", "null"], description: "조립 가이드의 어느 단계에서 나왔는지 (1부터, 없으면 생략)" },
      kind: { type: "string", enum: ["design", "guide", "part", "firmware", "software", "usability"] }, severity: { type: "string", enum: ["must", "should", "nice"] }, owner: { type: "string", enum: ["chief", "hwlead", "hw", "sw", "me", "id"], description: "맡을 달그락. 생략하면 종류에 따라 정한다" },
      title: { type: "string" }, detail: { type: "string", description: "언제, 무엇을 했을 때, 무엇이 보였는지. 사람이 말한 그대로" } } },
    run: async (input, context) => guard(async () => {
      const parsed = z.object({ projectId: z.string().uuid(), itemId: z.string().max(60).nullable().optional(), step: z.number().int().min(1).max(MAX_ASSEMBLY_STEPS).nullable().optional(), kind: z.enum(["design", "guide", "part", "firmware", "software", "usability"]), severity: z.enum(["must", "should", "nice"]), owner: z.enum(["chief", "hwlead", "hw", "sw", "me", "id"]).optional(), title: z.string().min(1).max(100), detail: z.string().min(1).max(800) }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const updated = await mutateProject(parsed.projectId, (p) => { p.qa = reportIssue(qaOf(p), parsed as IssueInput, "agent", releaseOf(p).current, randomUUID().slice(0, 8), new Date().toISOString()); });
      return kit.stored(updated, context, `문제를 적었어요.\n${qaBrief(qaOf(updated))}`);
    })
  },
  {
    name: "resolve_qa_issue", title: "문제 닫기 (고쳤거나, 고치지 않기로 했거나)",
    description: "문제를 어떻게 고쳤는지(fixed) 또는 왜 고치지 않는지(wontfix)를 적어 닫는다. 고쳤다고 적으려면 사람이 실물로 다시 확인한 뒤여야 한다. 다시 열려면 status=open.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "issueId", "status"], properties: { projectId: projectIdSchema, issueId: { type: "string" }, status: { type: "string", enum: ["fixed", "wontfix", "open"] }, resolution: { type: "string" } } },
    run: async (input, context) => guard(async () => {
      const parsed = z.object({ projectId: z.string().uuid(), issueId: z.string().min(1).max(40), status: z.enum(["fixed", "wontfix", "open"]), resolution: z.string().max(600).optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const updated = await mutateProject(parsed.projectId, (p) => { p.qa = resolveIssue(qaOf(p), parsed.issueId, parsed, releaseOf(p).current, new Date().toISOString()); });
      return kit.stored(updated, context, `문제 상태를 바꿨어요.\n${qaBrief(qaOf(updated))}`);
    })
  }
];
