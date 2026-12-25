import { z } from "zod";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { BALANCE_ASSUMPTIONS, JOINT_ASSUMPTIONS, ROBOT_LIMIT, balance, jointTorque, type BalanceResult, type JointResult } from "../robot-statics";

// 로봇의 관절 힘과 무게중심 계산. lib/robot-statics.ts

export const GUIDE_SECTION = `## 로봇: 관절 힘과 무게중심 (check_robot_statics)
- 팔·목·집게처럼 무게를 드는 관절이 있으면 서보를 고르기 전에 check_robot_statics의 joints로 계산한다. 관절마다 축에서 짐까지의 거리(mm), 짐 무게(g), 팔 무게(g), 서보 정지 토크(kg·cm, 부품 카드나 판매 페이지의 값. 모르면 null)를 넣는다. 지어낸 토크를 넣지 않는다.
- 바퀴로 다니거나 세워 두는 몸이면 balance로 무게중심을 계산한다. 전지·보드·모터·팔 끝의 무게와 자리, 바닥에 닿는 점을 감싼 네모를 넣는다. 팔을 가장 멀리 뻗은 자세로도 한 번 더 계산한다.
- 결과는 한 줄로 말한다(예: "어깨 서보가 빠듯해요. 팔을 2cm 줄이거나 한 단계 큰 서보로 갈게요"). 가정은 사람이 물으면 보여 준다.
- 한계를 솔직히 말한다: ${ROBOT_LIMIT} 걷는 로봇을 만들고 싶다고 하면 막지 않는다. 한 줄로 알리고(예: "걷는 균형은 달그락이 확인해 주지 못해요. 상체와 바퀴 받침부터 만들면 여기서 확인하면서 갈 수 있어요"), 사람이 고른 대로 진행한다.
- 이 계산은 가만히 있을 때만 본다. 빨리 움직이는 팔, 사람 가까이에서 도는 것은 안전 검토(set_safety_review)를 그대로 거친다.
`;

const Joint = z.object({ name: z.string().trim().min(1).max(40), armMm: z.number().min(0).max(2000), payloadG: z.number().min(0).max(50000), linkG: z.number().min(0).max(50000).optional(), stallKgCm: z.number().positive().max(2000).nullable(), servos: z.number().int().min(1).max(4).optional() }).strict();
const Mass = z.object({ name: z.string().trim().min(1).max(40), g: z.number().min(0).max(100000), xMm: z.number().min(-3000).max(3000), yMm: z.number().min(-3000).max(3000), zMm: z.number().min(0).max(3000).optional() }).strict();
const Input = z.object({
  projectId: z.string().uuid(),
  joints: z.array(Joint).max(32).optional(),
  balance: z.object({ masses: z.array(Mass).min(1).max(48), support: z.object({ xMinMm: z.number(), xMaxMm: z.number(), yMinMm: z.number(), yMaxMm: z.number() }).strict() }).strict().optional()
}).strict();

export type RobotStatics = { at: string; joints: JointResult[]; balance: BalanceResult | null; assumptions: string[] };

export const tools: ToolDefinition[] = [
  {
    name: "check_robot_statics", title: "로봇 관절 힘·무게중심 계산",
    description: "로봇의 관절이 짐을 버티는지(joints)와 몸이 넘어지지 않는지(balance)를 가만히 있는 상태로 계산한다. 서보를 고르기 전, 형태를 정한 뒤에 부른다. 가정과 함께 결과를 돌려주고 프로젝트에 남긴다. 걷는 로봇의 균형은 계산하지 않는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: {
      projectId: projectIdSchema,
      joints: { type: "array", maxItems: 32, description: "무게를 드는 관절마다 하나", items: { type: "object", additionalProperties: false, required: ["name", "armMm", "payloadG", "stallKgCm"], properties: {
        name: { type: "string" }, armMm: { type: "number", description: "관절 축에서 짐의 무게중심까지 수평 거리(mm). 가장 멀리 뻗은 자세" }, payloadG: { type: "number", description: "끝에 달린 것의 무게(g): 손, 든 물건, 그 뒤의 관절과 서보" },
        linkG: { type: "number", description: "팔 자체의 무게(g)" }, stallKgCm: { type: ["number", "null"], description: "서보의 정지 토크(kg·cm, 쓰는 전압에서). 부품 카드나 판매 페이지의 값. 모르면 null" }, servos: { type: "integer", minimum: 1, maximum: 4 }
      } } },
      balance: { type: "object", additionalProperties: false, required: ["masses", "support"], properties: {
        masses: { type: "array", maxItems: 48, items: { type: "object", additionalProperties: false, required: ["name", "g", "xMm", "yMm"], properties: { name: { type: "string" }, g: { type: "number" }, xMm: { type: "number" }, yMm: { type: "number" }, zMm: { type: "number", description: "바닥에서의 높이. 모두 넣으면 넘어지는 각도도 계산한다" } } } },
        support: { type: "object", additionalProperties: false, required: ["xMinMm", "xMaxMm", "yMinMm", "yMaxMm"], description: "바닥에 닿는 점(바퀴·발·받침 모서리)을 감싼 네모", properties: { xMinMm: { type: "number" }, xMaxMm: { type: "number" }, yMinMm: { type: "number" }, yMaxMm: { type: "number" } } }
      } }
    } },
    run: async (input, context) => {
      const parsed = Input.parse(input);
      if (!parsed.joints?.length && !parsed.balance) throw new ToolError("관절(joints)이나 무게중심(balance) 가운데 하나는 넣어 주세요.");
      const s = parsed.balance?.support;
      if (s && (s.xMaxMm <= s.xMinMm || s.yMaxMm <= s.yMinMm)) throw new ToolError("받침 네모의 최대값이 최소값보다 커야 해요.");
      await kit.ownedProject(parsed.projectId, context);
      const joints = (parsed.joints ?? []).map(jointTorque);
      const bal = parsed.balance ? balance(parsed.balance.masses, parsed.balance.support) : null;
      const assumptions = [...(joints.length ? JOINT_ASSUMPTIONS : []), ...(bal ? BALANCE_ASSUMPTIONS : [])];
      const result: RobotStatics = { at: new Date().toISOString(), joints, balance: bal, assumptions };
      const updated = await mutateProject(parsed.projectId, (p) => { p.robotStatics = result; });
      const bad = [...joints.filter((j) => j.verdict === "fail" || j.verdict === "warn").map((j) => j.name), ...(bal && bal.verdict !== "pass" ? ["무게중심"] : [])];
      return kit.stored(updated, context, [
        ...joints.map((j) => `- ${j.message}`), ...(bal ? [`- ${bal.message}`] : []),
        `가정: ${assumptions.join(" ")}`,
        bad.length ? `사람에게는 걸린 곳(${bad.join(", ")})과 추천 하나를 한 줄로 말하세요. 막지 않고, 고른 대로 진행해요.` : "사람에게는 '관절 힘과 무게중심은 넉넉해요'처럼 한 줄로만 말하세요.",
        ROBOT_LIMIT
      ].join("\n"));
    }
  }
];
