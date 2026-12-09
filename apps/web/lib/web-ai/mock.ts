import samSeed from "../bench/sam-seed.json";
import { fakeCitedText, fakeWebFetch, scriptedModel, type ScriptStep, type WebAiModel } from "./model";
import type { TurnSituation } from "./prompt";

// APP_MODE=mock(로컬·미리보기)에서 웹 안의 AI 자리에 서는 가짜 모델. 유료 호출을 하지 않고 화면 흐름만 돌린다.
// - 보통 말: get_project를 한 번 부르고, 연습 모드라는 답을 한다.
// - 조립 설명서 버튼: 사만다 시드(재고 저울)의 도구 호출을 이 프로젝트에 그대로 넣고(형태 → 설계도 → 회로 → 하우징 → 조립 가이드),
//   단계마다 report_progress로 알린다. 내 아이디어와 상관없는 예시라는 것을 답에 밝힌다.
// - 말에 "사전 조사"가 있으면: research_brief를 한 번 불러 가짜 조수(research.ts의 mockResearchModel)의 결과를 저장한다. 조수의 진행 표시와 화면의 '사전 조사' 목록을 볼 수 있다.
// - 말에 "분석"이나 "정리해"가 있으면: 예시 아이디어 분석(set_project_scope)을 넣는다. 대화 안에 비율 그래프 카드가 그려지고 '빌드 시작'을 누를 수 있다.
// - 말에 링크가 있으면: 링크를 읽는 진행 표시와 답 끝의 출처가 화면에 어떻게 보이는지만 흉내 낸다(실제로 읽지는 않는다).

type SeedCall = { tool: string; args: Record<string, unknown> };
const INSTRUCTION_TOOLS = ["set_project_scope", "set_maker_profile", "set_product_form", "set_build_plan", "submit_circuit", "set_housing_plan", "set_assembly_guide"];
const STEPS = ["완성품 모양", "설계도와 어림 비용", "회로", "하우징", "조립 가이드"];
const DOING: Record<string, number> = { set_product_form: 0, set_build_plan: 1, submit_circuit: 2, set_housing_plan: 3, set_assembly_guide: 4 };

const progress = (projectId: string, doing: number) => ({
  name: "report_progress",
  input: { projectId, title: "조립 설명서를 만들고 있어요", plan: STEPS.map((label, i) => ({ label, status: i < doing ? "done" : i === doing ? "doing" : "todo" })), thinking: "[연습 모드] 예시 설계(재고 저울)를 차례로 넣고 있어요." }
});

export function mockModelFor(situation: TurnSituation, text = ""): WebAiModel {
  const id = situation.projectId;
  const link = text.match(/https?:\/\/[^\s<>"'`)\]]+/)?.[0];
  if (link && !situation.instruction) {
    return scriptedModel([{
      waitMs: 1200,
      content: [
        ...fakeWebFetch(link, "연습용 문서", "연습 모드에서는 실제로 읽지 않아요."),
        fakeCitedText("[연습 모드] 링크를 읽는 흐름만 보여 드려요. 지금은 실제 AI 없이 화면만 확인하는 모드라, 링크의 내용은 읽지 않았어요.", link, "보내 주신 링크")
      ]
    }], "mock");
  }
  if (id && !situation.instruction && !situation.analysisFirst && /사전\s*조사/.test(text)) {
    return scriptedModel([
      { text: "[연습 모드] 조수가 자료를 찾아보는 흐름만 보여 드려요.", tools: [{ name: "research_brief", input: { projectId: id, question: "연습용 질문: 이 분야에서 이미 쓰는 방법과 주의할 점", focus: ["무엇을 재는지", "알려진 함정과 안전 한계"], why: "화면에서 사전 조사가 어떻게 보이는지 확인해요." } }] },
      { text: "[연습 모드] 조수가 돌아왔어요. 연습용 항목 2건을 '첫 대화'의 '사전 조사'에 넣었어요.\n\n실제로 찾아본 내용이 아니에요. 실제 서비스에서는 자료에서 확인한 사실과 출처가 들어가요." }
    ], "mock");
  }
  // 말에 "스케치"나 "3D"가 있으면: 작업대에 연습용 3D 스케치를 띄운다(아이디어 단계에서도 된다)
  if (id && !situation.instruction && !situation.analysisFirst && /스케치|3D|3d/.test(text)) {
    return scriptedModel([
      { waitMs: 600, tools: [{ name: "show_concept", input: { projectId: id, title: "연습용 부착 위치 스케치", note: "[연습 모드] 다리에 차는 센서 자리를 어림으로 놓아 봤어요.", mannequin: { heightMm: 1700 }, parts: [
        { name: "왼 정강이 센서", primitive: "box", size: [45, 18, 55], anchor: "left_shin", color: "#E07A5F" },
        { name: "오른 정강이 센서", primitive: "box", size: [45, 18, 55], anchor: "right_shin", color: "#E07A5F" },
        { name: "허리 본체", primitive: "box", size: [90, 25, 60], anchor: "pelvis_back", color: "#3D7EA6" },
        { name: "가운데 등 센서", primitive: "box", size: [40, 15, 40], anchor: "mid_back", color: "#E8B93B" },
        { name: "왼 손목 센서", primitive: "box", size: [40, 40, 15], anchor: "left_wrist", color: "#9B6BD6" },
        { name: "왼 허벅지 센서", primitive: "box", size: [18, 45, 55], anchor: "left_thigh", color: "#5DBB63" }
      ] } }] },
      { text: "[연습 모드] 작업대에 스케치를 띄웠어요. 돌려 보고 옮기고 싶은 곳을 말해 주세요." }
    ], "mock");
  }
  // 말에 "분석"이나 "정리해"가 있으면: 아이디어 분석만 넣는다(대화 안의 분석 그래프 카드와 '빌드 시작'을 볼 수 있다)
  if ((situation.analysisFirst || (!situation.instruction && /분석|정리해/.test(text))) && id) {
    // 분석 먼저: 빌드 시작 전에 조립 설명서를 누르면 아이디어 분석만 넣는다
    const scope = (samSeed as { calls: SeedCall[] }).calls.find((call) => call.tool === "set_project_scope")!;
    return scriptedModel([
      { waitMs: 800, tools: [{ name: "get_project", input: { projectId: id } }] },
      { tools: [{ name: "set_project_scope", input: JSON.parse(JSON.stringify(scope.args).replaceAll("$PROJECT", id)) }] },
      { text: "[연습 모드] 예시 아이디어 정리를 넣었어요.\n\n화면의 아이디어 정리를 보고 '빌드 시작'을 누르면, 다시 '조립 설명서 받기'로 이어서 만들어 드려요." }
    ], "mock");
  }
  if (situation.instruction && id) {
    const seed = (samSeed as { calls: SeedCall[] }).calls;
    const calls = INSTRUCTION_TOOLS.map((tool) => seed.find((call) => call.tool === tool)!).map((call) => ({ name: call.tool, input: JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id)) }));
    const steps: ScriptStep[] = [
      { text: "[연습 모드] 지금은 실제 AI 없이 화면 흐름만 보여 드려요. 예시로 '재고 저울'의 조립 설명서를 이 프로젝트에 넣어 볼게요.", tools: [progress(id, 0), { name: "get_project", input: { projectId: id } }] },
      ...calls.map((call) => ({ tools: [...(call.name in DOING ? [progress(id, DOING[call.name])] : []), call] })),
      { text: "예시 조립 설명서를 채웠어요.\n\n- 완성품 모양, 설계도와 어림 비용, 회로, 하우징, 조립 가이드가 들어갔어요.\n- 실제 서비스에서는 내 아이디어에 맞춰 만들어져요.\n\n승인은 화면의 버튼으로 직접 해 주세요." }
    ];
    return scriptedModel(steps, "mock");
  }
  const steps: ScriptStep[] = id
    ? [{ tools: [{ name: "get_project", input: { projectId: id } }] }, { text: "[연습 모드] 말씀을 기록했어요.\n\n지금은 실제 AI 없이 화면 흐름만 확인하는 모드라, 설계는 바뀌지 않아요." }]
    : [{ text: "[연습 모드] 말씀을 받았어요.\n\n지금은 실제 AI 없이 화면 흐름만 확인하는 모드예요." }];
  return scriptedModel(steps, "mock");
}
