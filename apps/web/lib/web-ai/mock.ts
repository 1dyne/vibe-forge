import samSeed from "../bench/sam-seed.json";
import { scriptedModel, type ScriptStep, type WebAiModel } from "./model";
import type { TurnSituation } from "./prompt";

// APP_MODE=mock(로컬·미리보기)에서 웹 안의 AI 자리에 서는 가짜 모델. 유료 호출을 하지 않고 화면 흐름만 돌린다.
// - 보통 말: get_project를 한 번 부르고, 연습 모드라는 답을 한다.
// - 첫 설계 버튼: 사만다 시드(재고 저울)의 도구 호출을 이 프로젝트에 그대로 넣어, "내 회로 미리보기"까지 가는 화면을 보여 준다.
//   내 아이디어와 상관없는 예시 회로라는 것을 답에 밝힌다.

type SeedCall = { tool: string; args: Record<string, unknown> };
const FIRST_DESIGN_TOOLS = new Set(["set_maker_profile", "set_product_form", "set_build_plan", "submit_circuit"]);

export function mockModelFor(situation: TurnSituation): WebAiModel {
  const id = situation.projectId;
  if (situation.firstDesign && id) {
    const calls = (samSeed as { calls: SeedCall[] }).calls.filter((call) => FIRST_DESIGN_TOOLS.has(call.tool)).map((call) => ({ name: call.tool, input: JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id)) }));
    const steps: ScriptStep[] = [
      { text: "[연습 모드] 지금은 실제 AI 없이 화면 흐름만 보여 드려요. 예시로 '재고 저울' 설계를 이 프로젝트에 넣어 볼게요.", tools: [{ name: "get_project", input: { projectId: id } }] },
      ...calls.map((call) => ({ tools: [call] })),
      { text: "예시 회로를 올렸어요.\n\n오른쪽 작업대에서 **회로 미리보기**를 열어 보세요. 실제 서비스에서는 내 아이디어에 맞춘 회로가 여기에 그려져요.\n\n회로 승인은 화면의 버튼으로 직접 해 주세요." }
    ];
    return scriptedModel(steps, "mock");
  }
  const steps: ScriptStep[] = id
    ? [{ tools: [{ name: "get_project", input: { projectId: id } }] }, { text: "[연습 모드] 말씀을 기록했어요.\n\n지금은 실제 AI 없이 화면 흐름만 확인하는 모드라, 설계는 바뀌지 않아요." }]
    : [{ text: "[연습 모드] 말씀을 받았어요.\n\n지금은 실제 AI 없이 화면 흐름만 확인하는 모드예요." }];
  return scriptedModel(steps, "mock");
}
