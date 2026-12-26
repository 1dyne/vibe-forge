import { z } from "zod";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { NEXT_VERSION_WHERE, declareGate, releaseOf, releaseSummary, versionContext, UNKNOWN_SIZE } from "../release";
import { buildFromSubmission } from "../build-pipeline";
import { mutateProject } from "../local-project-store";
import { workflowFor } from "../workflow";
import { WIRING_HOW, unknownWiringRefs } from "../carry-over";

// 완성과 버전 도구. 완성과 다음 버전 시작은 사람이 대시보드에서 한다. 달그락은 읽기만 한다.

export const GUIDE_SECTION = `## 완성과 버전 (get_version_context)
- 사람이 대시보드에서 "완성"을 누르면 그때의 설계가 v1로 얼려진다. 완성된 동안에는 설계를 바꾸는 도구가 거절된다. 달그락은 완성을 대신 누르거나 완성된 것처럼 말하지 않는다.
- 완성된 뒤 고칠 것이 나오면 report_qa_issue로 적어 두고, 사람에게 이렇게 안내한다: "${NEXT_VERSION_WHERE}" 그 단추는 써 보기 탭에만 있다(문서나 다른 탭에서 찾게 하지 않는다). v2를 시작하면 잠금이 풀리고 QA 결과는 비워진다(고친 뒤 다시 확인하므로). 열린 문제는 그대로 이어진다.
- v2를 고칠 때는 먼저 get_version_context로 앞 버전을 읽는다: 무엇을 어떻게 만들었는지, 조립하며 사람이 무엇을 보냈는지, QA에서 무엇이 실패했는지, 어떤 문제가 나왔는지. 앞 버전에서 이미 정한 것을 다시 묻지 않고, 문제가 나온 곳만 고친다.
- 사람은 v1 실물을 가지고 있다. v2의 변경은 "새로 만들기"가 아니라 "가진 것을 어떻게 고치는지"로 안내한다: 다시 사야 하는 부품, 다시 뽑아야 하는 부위, 그대로 쓰는 것을 나눠 말한다(propose_design_change의 영향 계산을 쓴다).
- get_project의 release에 지금 버전, 완성 여부, 완성을 막고 있는 것이 있다.
- 이미 만들어 쓰고 있는 기기를 고치러 왔으면 처음부터 다시 설계하지 않는다. 지금 기기의 부품·배선·올라가 있는 코드를 듣고 register_existing_device로 한 번에 적는다. 분석·형태·설계도·조립 단계를 거치지 않는다. 모르는 것은 지어내지 않고 unknowns에 적는다. 기기의 겉 크기도 같다: 사람이 말했을 때만 blueprint.enclosure에 적고 sizeTold를 true로 한다. 말하지 않았으면 enclosure를 빼 둔다(화면에 지어낸 크기가 나오지 않게). 그 뒤 사람이 화면의 상상하기 탭에서 "이미 만든 기기예요"를 누르면 v1로 남고(사람이 알려 준 것으로 표시된다), 써 보기 탭 맨 아래의 '다음 버전'을 누른 뒤에 propose_design_change로 바꿀 곳만 고친다. 그때 사람이 가진 부품은 다시 사지 않는다(서버가 '있음'으로 적는다). 달그락은 그 단추를 대신 누르지 않는다.
- 들여올 때 꼭 필요한 것은 그 턴에 한 번에 묻는다. 고치려면 코드를 새로 올려야 하고, 그러려면 보드에 꽂힌 부품(측정 칩, 화면, 단추 등)의 선이 보드의 어느 글자 자리에 꽂혀 있는지 알아야 한다. 사람이 말하지 않았으면 들여오는 턴에 선택지와 함께 묻는다: "선이 꽂힌 자리의 글자를 아세요? / - 알아요 / - 모르겠어요". 모르겠다고 하면 확인 방법 하나만 알려 준다: "${WIRING_HOW}". "지금은 몰라도 돼요"라고 했다가 뒤에 가서 꼭 필요하다고 하지 않는다.
- 사람이 끝내 모르거나 지금 볼 수 없다고 하면 막지 않는다. 달그락이 흔히 쓰는 자리를 정해 수정안을 내고(propose_design_change의 alreadyWired는 빈 배열), "이 자리는 가정이에요. 코드를 올리기 전에 선을 이 글자 자리로 옮겨 꽂거나, 지금 자리의 글자를 알려 주세요"를 한 줄로 말한다. 수정안이 선 자리 때문에 거절된 채로 턴을 끝내지 않는다.
- 저울·센서 기기에서 로드셀, 측정 칩, 센서, 전원 전압을 바꾸면 보정값이 달라진다. 수정안의 "다시 할 일"에 "다시 보정하기"가 나오면 한 줄로 알려 준다.
`;

const ExistingInput = z.object({
  projectId: z.string().uuid(), blueprint: z.unknown(),
  working: z.string().trim().min(1).max(300), firmware: z.string().trim().max(200).default(""), unknowns: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
  sizeTold: z.boolean().default(false)
}).strict();

export const tools: ToolDefinition[] = [
  {
    name: "register_existing_device", title: "이미 만든 기기 들여오기",
    description: "사람이 이미 만들어 쓰고 있는 기기를 고치러 왔을 때만 쓴다. 지금 기기의 부품과 배선(blueprint: submit_circuit과 같은 모양, components와 nets 필수), 지금 되는 일(working), 올라가 있는 코드의 버전이나 있는 곳(firmware), 실물과 맞는지 모르는 것(unknowns)을 한 번에 적는다. 분석·형태·설계도 단계를 거치지 않는다. 새로 만들 물건에는 쓰지 않는다(그때는 set_project_scope부터). 서버는 달그락의 코드를 만들지 않고 회로 검사만 돌린다. 적어 두기만 해서는 아무것도 열리지 않는다: 사람이 화면에서 '이미 만든 기기예요'를 눌러야 v1이 되고, 그 전에는 영역별 설계 도구가 거절된다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "blueprint", "working"], properties: {
      projectId: projectIdSchema, blueprint: { type: "object", description: "submit_circuit의 blueprint와 같은 모양. board, supplyVoltage, components, nets가 꼭 있어야 한다. enclosure(겉 크기)는 사람이 크기를 말했을 때만 적고, 말하지 않았으면 빼 둔다(크기를 지어내지 않는다)" },
      working: { type: "string", description: "지금 기기가 하는 일을 한 문장으로" }, firmware: { type: "string", description: "올라가 있는 코드의 버전이나 코드가 있는 곳. 모르면 비운다" },
      unknowns: { type: "array", maxItems: 10, items: { type: "string" }, description: "실물과 맞는지 확인하지 못한 것(핀 번호, 부품 모델 등)" },
      sizeTold: { type: "boolean", description: "사람이 기기의 겉 크기를 직접 말했을 때만 true. 그때만 blueprint.enclosure에 그 값을 적는다" }
    } },
    run: async (input, context) => {
      const parsed = ExistingInput.parse(input);
      const project = await kit.ownedProject(parsed.projectId, context);
      const state = releaseOf(project);
      if (state.status === "complete" || state.history.length || state.current > 1) throw new ToolError("이미 완성한 버전이 있는 프로젝트예요. 고칠 것은 propose_design_change로 수정안을 내주세요.");
      if (project.build && !project.existingDevice) throw new ToolError("이미 설계가 진행 중인 프로젝트예요. 이미 만든 기기는 새 프로젝트에서 들여와 주세요.");
      const seed = parsed.blueprint as { components?: unknown[]; nets?: unknown[] } | null;
      if (!seed || !Array.isArray(seed.components) || !seed.components.length || !Array.isArray(seed.nets)) throw new ToolError("지금 기기의 부품(components)과 배선(nets)을 함께 적어 주세요. 모르는 선은 사람에게 물어보고, 그래도 모르면 unknowns에 적어요.");
      // 크기는 사람이 말했을 때만 적는다. 없으면 지어내지 않고 '모름'으로 둔다(회로 기록의 자리는 서버가 채우고 화면에 보이지 않는다)
      const hasSize = !!(seed as { enclosure?: unknown }).enclosure;
      const size = !hasSize ? "unknown" as const : parsed.sizeTold ? "told" as const : "assumed" as const;
      const blueprint = hasSize ? parsed.blueprint : { ...(seed as object), enclosure: { ...UNKNOWN_SIZE } };
      const built = buildFromSubmission(blueprint, { summary: "이미 만든 기기를 사람이 알려 준 대로 적었어요. 실물과 맞는지는 확인하지 않았어요.", hwVerdict: "unknown", hwFinding: "", measurement: "", swVerdict: "unknown", swFinding: "", firmwareRun: "" }, workflowFor(project).profile);
      // 올라가 있는 코드는 사람의 것이다. 달그락이 만든 코드 파일을 실물의 코드처럼 두지 않는다
      const build = { ...built, artifacts: built.artifacts.filter((a) => a.kind === "circuit") };
      const blocked = build.checks.filter((c) => c.verdict === "fail" && c.severity === "blocked").map((c) => c.message);
      // 보드의 어느 자리에 꽂혀 있는지 적히지 않은 부품: 고칠 때 꼭 필요하므로 지금 묻게 한다
      const unwired = unknownWiringRefs(build.blueprint).map((c) => c.valueOrModel.replace(/\s*\(.*$/, "").slice(0, 30));
      const updated = await mutateProject(parsed.projectId, (p) => {
        p.build = build;
        p.existingDevice = { registeredAt: new Date().toISOString(), working: parsed.working, firmware: parsed.firmware, unknowns: parsed.unknowns, size, ...(unwired.length ? { unknownWiring: unwired } : {}) };
      });
      const gate = declareGate(updated);
      return kit.stored(updated, context, [
        `이미 만든 기기를 적었어요: 부품 ${build.blueprint.components.length}개, 선 ${build.blueprint.nets.length}줄.`,
        blocked.length ? `회로 검사가 실물과 다르게 말하는 곳이 있어요. 조용히 고치지 말고 사람에게 "실물은 이렇게 돼 있나요?"를 물어보세요: ${blocked.slice(0, 4).join(" / ")}` : "",
        parsed.unknowns.length ? `확인하지 못한 것: ${parsed.unknowns.join(", ")}` : "",
        unwired.length ? `선 자리를 모르는 부품: ${unwired.join(", ")}. 고치려면 코드를 새로 올려야 해서 이 선들이 보드의 어느 글자 자리에 꽂혀 있는지가 꼭 필요해요. 이번 답에서 바로 물어보세요(뒤로 미루지 않아요). 묻는 줄 아래에 선택지 "- 알아요(글자를 적어 주세요)", "- 모르겠어요"를 붙이고, 모르겠다고 하면 "${WIRING_HOW}"라고 알려 주세요. 끝내 모르면 달그락이 자리를 정해 가정으로 진행해요.` : "",
        gate.ok ? "사람에게 화면의 상상하기 탭에서 '이미 만든 기기예요'를 눌러 달라고 한 줄로 안내하세요. 누르면 v1로 남고 써 보기 탭이 열려요. 거기 맨 아래의 '다음 버전'을 누른 뒤에 propose_design_change로 고칠 수 있어요." : gate.reasons.join(" ")
      ].filter(Boolean).join("\n"));
    }
  },
  {
    name: "get_version_context", title: "앞 버전의 설계와 기록 읽기",
    description: "완성된 버전(v1 등)의 설계, 조립하며 사람이 보낸 결과, QA 결과, 그 버전에서 나온 문제를 읽는다. 다음 버전을 고치기 전에 호출한다. version을 생략하면 가장 최근에 완성된 버전.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema, version: { type: "integer", minimum: 1 } } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId, version } = z.object({ projectId: z.string().uuid(), version: z.number().int().min(1).max(999).optional() }).strict().parse(input);
      const project = await kit.ownedProject(projectId, context);
      const history = releaseOf(project).history;
      if (!history.length) throw new ToolError("아직 완성된 버전이 없어요. 사람이 대시보드에서 완성을 누르면 그 버전의 기록이 남아요.");
      const target = version ?? history.at(-1)!.version;
      const found = versionContext(project, target);
      if (!found) throw new ToolError(`v${target}의 기록이 없어요. 완성된 버전: ${history.map((r) => `v${r.version}`).join(", ")}`);
      return { text: found.text, data: { release: releaseSummary(project), record: found.record, design: found.design, issues: found.issues } };
    }
  }
];
