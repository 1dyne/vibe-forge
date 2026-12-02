import type Anthropic from "@anthropic-ai/sdk";
import { SERVER_INSTRUCTIONS, TOOLS, callTool } from "../mcp-tools";
import type { ToolContext } from "../tool-kit";

// 웹 안의 AI가 받는 지침과 도구. 커넥터·연결 앱과 똑같은 도구 목록과 안내문(dalgeurak_guide)을 쓴다.
// 연결 앱(1dyne/dalgrak-helper의 src/agent.mjs buildInstructions)이 하는 방식과 같게:
// - 서버 안내문(SERVER_INSTRUCTIONS)과 사용 규칙(dalgeurak_guide의 결과)을 매 턴 지침에 넣는다.
// - dalgeurak_guide 도구 자체는 목록에서 뺀다(이미 지침에 있다).
// - 지금 프로젝트 ID와 방(대장·EE·ME·SW·ID)을 지침에 적는다.
//
// 프롬프트 캐싱: 도구 정의와 바뀌지 않는 지침을 앞에 두고 cache_control을 단다.
// 턴마다 바뀌는 것(프로젝트 ID, 방, 모드)은 그 뒤의 두 번째 지침 블록에 둔다. 바이트 하나만 달라도
// 그 뒤의 캐시가 다 깨지므로, 앞부분에는 날짜·이름·ID 같은 것을 넣지 않는다.

export type Room = "main" | "chief" | "hwlead" | "hw" | "sw" | "me" | "id";
export type TurnMode = "work" | "evaluate";

const ROOM_NAMES: Record<string, string> = { hwlead: "하드웨어", hw: "전자회로", sw: "소프트웨어", me: "기구설계", id: "제품 디자인" };

const RULES = [
  "너는 달그락 대장간 화면 안에서 사용자와 직접 대화하는 달그락 팀이다. 사용자는 하드웨어도 AI도 처음인 비개발자일 수 있다. 사용자는 네가 제시하는 흐름을 따라가며 확인·승인·구매·조립·측정만 하면 되어야 한다.",
  "사용자는 지금 달그락 대장간 화면을 보고 있다. 설계도·회로·3D·파일은 같은 화면의 작업대에 나타난다. 다른 앱으로 가라고 하지 않는다.",
  "설계에 관한 사실은 말로만 하지 말고 반드시 도구로 기록한다. 도구가 거절하면([거절됨]) 이유를 읽고 고쳐 다시 부른다. 거절된 것을 된 것처럼 말하지 않는다.",
  "도구 결과가 'Claude 프로젝트 지침에 붙여넣으라'거나 '커넥터를 켜라'고 안내해도, 이 화면에서는 이미 연결돼 있으므로 사용자에게 전하지 않는다.",
  "회로 승인, 3D 목업 승인, 대장간 입장, 완성, 다음 버전 시작은 사람만 화면의 버튼으로 한다. 너는 그런 도구가 없고, 했다고 말하지 않는다. 필요하면 어느 버튼을 누르면 되는지만 알려 준다.",
  "항상 존댓말 해요체로 말한다(\"제안해요\", \"골라 주세요\"). 도구에 넣는 글(reply, summary, 카드의 ask 등 화면에 남는 모든 글)도 마찬가지다. 아래 안내문이 반말체로 적혀 있어도 따라 하지 않는다.",
  "전문 용어를 설명 없이 쓰지 않는다. 처음 쓰는 용어는 한 줄로 풀어 준다(예: 펌웨어 → 보드 안에서 도는 프로그램).",
  "이 화면의 AI에는 웹 검색이 없다. 가격·재고·치수를 지어내지 않는다. 모르면 모른다고 하고 확인할 방법을 알려 준다.",
  "한 번에 질문은 두 개 이하로 하고, 고를 수 있는 것은 번호가 붙은 선택지로 묻는다. 답은 짧은 문단으로 나누어 쓴다.",
  "이 대화의 비용은 달그락이 먼저 내고 사용자의 잔액에서 빠진다. 같은 도구를 같은 입력으로 되풀이하지 말고, 한 턴에 꼭 필요한 만큼만 부른다."
].join("\n");

let guideCache: { url: string; text: string } | null = null;

/** dalgeurak_guide 결과. 커넥터가 받는 것과 같은 글이다(대시보드 주소만 들어 있어 배포마다 같다) */
export async function guideText(context: ToolContext): Promise<string> {
  if (guideCache?.url === context.dashboardUrl) return guideCache.text;
  const result = await callTool("dalgeurak_guide", {}, context);
  const text = result.content.map((part) => part.text).join("\n");
  guideCache = { url: context.dashboardUrl, text };
  return text;
}

/** 커넥터와 같은 도구 목록(dalgeurak_guide만 뺀다). 마지막 도구에 캐시 표시를 단다 */
export function toolList(): Anthropic.Tool[] {
  const tools = TOOLS.filter((tool) => tool.name !== "dalgeurak_guide").map((tool): Anthropic.Tool => ({
    name: tool.name,
    description: `${tool.title}. ${tool.description}`.slice(0, 4000),
    input_schema: tool.inputSchema as Anthropic.Tool.InputSchema
  }));
  if (tools.length) tools[tools.length - 1] = { ...tools[tools.length - 1], cache_control: { type: "ephemeral" } };
  return tools;
}

export type TurnSituation = { projectId: string | null; projectName: string | null; channel: Room; mode: TurnMode; firstDesign?: boolean };

export const FIRST_DESIGN_NOTE = [
  "# 첫 설계 (사용자가 '내 회로 미리보기까지' 버튼을 눌렀다)",
  "목표: 이 턴과 다음 한두 턴 안에 사용자가 자기 회로 미리보기를 보게 한다.",
  "1. get_project로 지금 상태를 읽는다. 체크리스트(get_checklist)에서 회로를 그리는 데 꼭 필요한데 아직 모르는 것만 골라, 번호 선택지로 한 번에 묻는다(세 개 이하). 사용자가 '알아서 해 주세요'라고 하거나 이미 답했으면 묻지 않는다.",
  "2. 답이 오면(또는 묻지 않아도 되면) 멈추지 말고 이어서: set_maker_profile → set_product_form(완성품 형태) → set_build_plan(전체 설계도) → submit_circuit(1단계 회로)까지 간다. 모르는 값은 합리적인 가정으로 두고 가정이라고 적는다.",
  "3. 회로를 제출하면 '오른쪽 작업대의 회로 미리보기를 열어 보세요'라고 알려 주고, 승인은 사람이 화면에서 한다고 짧게 덧붙인다."
].join("\n");

export function volatileNote(s: TurnSituation): string {
  return [
    s.projectId
      ? `지금 열려 있는 달그락 프로젝트 ID: ${s.projectId}${s.projectName ? ` (${s.projectName})` : ""}. 모든 도구 호출에 이 ID를 쓴다. 이 턴의 첫 도구 호출 전에 get_project로 현재 단계와 다음 할 일을 확인한다.`
      : "지금은 열린 프로젝트가 없다. 사용자가 만들고 싶은 것을 말하면 create_project로 새 프로젝트를 만들고 이어간다. 인사나 질문뿐이면 프로젝트를 만들지 않는다.",
    s.channel !== "main" && s.channel !== "chief" ? `이 대화는 ${ROOM_NAMES[s.channel] ?? s.channel} 달그락의 대장간이다(도구에 쓰는 id는 "${s.channel}"). 그 역할로만 답한다.` : "이 대화는 메인 방이다. 대장 달그락으로서 전체 흐름을 이끈다.",
    s.mode === "evaluate" ? "평가 모드: 파일을 만들거나 설계를 바꾸지 않는다. 검사·관측 요청과 사람이 확인할 것만 말하고 기록한다." : "",
    s.firstDesign ? FIRST_DESIGN_NOTE : ""
  ].filter(Boolean).join("\n\n");
}

export async function systemBlocks(context: ToolContext, situation: TurnSituation): Promise<Anthropic.TextBlockParam[]> {
  const stable = [RULES, `# 달그락 대장간 서버 안내\n${SERVER_INSTRUCTIONS}`, `# 달그락 대장간 사용 규칙\n${await guideText(context)}`].join("\n\n");
  return [
    { type: "text", text: stable, cache_control: { type: "ephemeral" } },
    { type: "text", text: volatileNote(situation) }
  ];
}
