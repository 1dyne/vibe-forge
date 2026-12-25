import { randomUUID } from "node:crypto";
import { z } from "zod";
import { applyKnown, ASK_FIELDS_MAX, forgetKnown, knownOf, OPEN_ASK_MAX, TEXT_MAX, TOPIC_MAX } from "../known";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, type ToolDefinition } from "../tool-kit";

// 되묻지 않기의 도구. 계산과 규칙은 lib/known.ts에 있다.

export const GUIDE_SECTION = `## 되묻지 않기 (get_project의 known · record_known)
- get_project의 맨 앞 known이 사람이 이미 알려 준 것(told), 정한 것(decided), 맡긴 것(assume)이다. 묻기 전에 여기와 board의 답, references부터 본다. 여기 있는 것은 다시 묻지 않는다.
- 사람이 사실이나 결정을 말하면 그 턴에 record_known으로 적는다(주제는 짧은 명사 2~4개, 내용은 값 그대로). 설계 도구로 저장되는 값(부품·치수·핀)은 그 도구로 저장하면 되고, 여기에는 설계 도구에 자리가 없는 것을 적는다: 준 링크, 선호, 하지 않기로 한 것, 맡긴 것.
- 사람이 "어림으로", "대충", "알아서 정해 주세요", "그냥 진행"이라고 하면 kind=assume으로 적는다(scope: measure=치수·값 / choice=고르는 것 / all=묻지 않고 진행). 그 뒤로는 그 범위를 묻지 않고 어림·추천으로 진행하고, 가정한 것을 답에 한 줄로만 말한 뒤 decided로 적는다. 화면에서 대화하는 길에서는 서버가 사람의 말에서 이것과 링크를 스스로 읽어 적는다.
- 맡긴 것은 치수와 고르는 것까지다. 사람이 이미 정한 구조·재료·여는 방식은 맡겼다고 바꾸지 않는다. 회로 승인·3D 승인·설계 받기·완성은 맡겨도 사람만 누른다. 안전 확인(set_safety_review의 risk)도 사람이 한다.
- 서버가 막는 것: 기록과 겹치는 질문 카드, 맡긴 범위의 질문 카드, 같은 카드에서 답 받은 것을 다시 묻기, 열린 질문 ${OPEN_ASK_MAX}개 초과, 요청 한 번에 칸 ${ASK_FIELDS_MAX}개 초과. 거절되면 기록의 값으로 진행한다. 기록과 정말 다른 것을 물어야 할 때만 update_work_card의 reaskReason에 무엇이 다른지 적는다.
- 새 기록으로 답이 된 열린 질문 카드는 서버가 닫아 달그락 차례로 돌려놓는다(결과의 closedCards). 그 카드를 이어서 작업한다.
- 사람이 생각하지 못했을 결정(예: 하늘 사진을 LED로 그대로 보여 주면 기대한 분위기가 안 날 수 있다)은 질문으로 막지 않는다. 기본값으로 진행하면서 "○○로 했어요. △△가 걱정되면 말해 주세요"처럼 추천 하나를 한 줄로 말한다.
`;

const Item = z.object({
  kind: z.enum(["told", "decided", "assume"]),
  topic: z.string().trim().min(1).max(TOPIC_MAX),
  text: z.string().trim().min(1).max(TEXT_MAX),
  scope: z.enum(["measure", "choice", "all"]).optional()
}).strict();

export const tools: ToolDefinition[] = [
  {
    name: "record_known", title: "사람이 알려 준 것·정한 것·맡긴 것 적기",
    description: "사람이 말한 사실(told), 정한 것(decided), 맡긴 것(assume: \"어림으로\", \"알아서 정해 주세요\", \"그냥 진행\")을 적는다. get_project의 맨 앞 known에 나와 모든 달그락이 다시 묻지 않게 된다. 이 기록으로 답이 되는 열린 질문 카드는 서버가 닫는다. 대화 원문·이름·연락처는 넣지 않는다. 틀린 기록은 forget에 id를 넣어 지운다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema,
      items: { type: "array", maxItems: 6, items: { type: "object", additionalProperties: false, required: ["kind", "topic", "text"], properties: {
        kind: { type: "string", enum: ["told", "decided", "assume"], description: "told=알려 준 사실 / decided=정한 것(맡겨서 달그락이 정하고 알린 것 포함) / assume=맡긴 것" },
        topic: { type: "string", description: `무엇에 대한 것인지 짧은 명사 2~4개 (${TOPIC_MAX}자 이내. 예: LED 색 표현, 로드셀 핀 배치 링크). 통째로 맡겼으면 치수·선택·진행 가운데 하나` },
        text: { type: "string", description: `값이나 결정 그대로 한 줄 (${TEXT_MAX}자 이내)` },
        scope: { type: "string", enum: ["measure", "choice", "all"], description: "assume일 때: measure=치수·값은 어림으로 / choice=고르는 것은 알아서 / all=묻지 않고 진행" } } } },
      forget: { type: "array", maxItems: 10, items: { type: "string" }, description: "지울 기록의 id (get_project의 known.ids · known.assume[].id)" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), items: z.array(Item).max(6).default([]), forget: z.array(z.string().max(60)).max(10).default([]) }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      let closed: string[] = [];
      const updated = await mutateProject(parsed.projectId, (p) => {
        if (parsed.forget.length) p.known = forgetKnown(knownOf(p), parsed.forget);
        if (parsed.items.length) closed = applyKnown(p, parsed.items.map((i) => ({ ...i, via: "tool" as const })), randomUUID, new Date().toISOString()).closed;
      });
      const result = kit.stored(updated, context, `기록했어요.${closed.length ? ` 이 기록으로 답이 된 질문 ${closed.length}개를 닫았어요: ${closed.map((t) => `「${t}」`).join(", ")}. 그 카드를 이어서 작업하세요.` : ""}`);
      return closed.length ? { ...result, data: result.data } : result;
    }
  }
];
