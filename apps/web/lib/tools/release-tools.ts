import { z } from "zod";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { releaseOf, releaseSummary, versionContext } from "../release";

// 완성과 버전 도구. 완성과 다음 버전 시작은 사람이 대시보드에서 한다. 달그락은 읽기만 한다.

export const GUIDE_SECTION = `## 완성과 버전 (get_version_context)
- 사람이 대시보드에서 "완성"을 누르면 그때의 설계가 v1으로 얼려진다. 완성된 동안에는 설계를 바꾸는 도구가 거절된다. 달그락은 완성을 대신 누르거나 완성된 것처럼 말하지 않는다.
- 완성된 뒤 고칠 것이 나오면 report_qa_issue로 적어 두고, 사람에게 "v2 시작"을 눌러 달라고 안내한다. v2를 시작하면 잠금이 풀리고 QA 결과는 비워진다(고친 뒤 다시 확인하므로). 열린 문제는 그대로 이어진다.
- v2를 고칠 때는 먼저 get_version_context로 앞 버전을 읽는다: 무엇을 어떻게 만들었는지, 조립하며 사람이 무엇을 보냈는지, QA에서 무엇이 실패했는지, 어떤 문제가 나왔는지. 앞 버전에서 이미 정한 것을 다시 묻지 않고, 문제가 나온 곳만 고친다.
- 사람은 v1 실물을 가지고 있다. v2의 변경은 "새로 만들기"가 아니라 "가진 것을 어떻게 고치는지"로 안내한다: 다시 사야 하는 부품, 다시 뽑아야 하는 부위, 그대로 쓰는 것을 나눠 말한다(propose_design_change의 영향 계산을 쓴다).
- get_project의 release에 지금 버전, 완성 여부, 완성을 막고 있는 것이 있다.
`;

export const tools: ToolDefinition[] = [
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
