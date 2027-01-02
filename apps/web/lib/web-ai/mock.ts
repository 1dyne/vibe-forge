import samSeed from "../bench/sam-seed.json";
import { fakeCitedText, fakeWebFetch, scriptedModel, type ScriptStep, type WebAiModel } from "./model";
import type { TurnSituation } from "./prompt";

// APP_MODE=mock(로컬·미리보기)에서 웹 안의 AI 자리에 서는 가짜 모델. 유료 호출을 하지 않고 화면 흐름만 돌린다.
// - 보통 말: get_project를 한 번 부르고, 연습 모드라는 답을 한다.
// - 조립 설명서 버튼: 예시 시드(재고 저울)의 도구 호출을 이 프로젝트에 그대로 넣고(형태 → 설계도 → 회로 → 하우징 → 조립 가이드),
//   단계마다 report_progress로 알린다. 내 아이디어와 상관없는 예시라는 것을 답에 밝힌다.
// - 말에 "사전 조사"가 있으면: research_brief를 한 번 불러 가짜 조수(research.ts의 mockResearchModel)의 결과를 저장한다. 조수의 진행 표시와 화면의 '사전 조사' 목록을 볼 수 있다.
// - 말에 "분석"이나 "정리해"가 있으면: 예시 아이디어 분석(set_project_scope)을 넣는다. 대화 안에 비율 그래프 카드가 그려지고 '설계 받기'를 누를 수 있다.
// - 말에 링크가 있으면: 링크를 읽는 진행 표시와 답 끝의 출처가 화면에 어떻게 보이는지만 흉내 낸다(실제로 읽지는 않는다).

type SeedCall = { tool: string; args: Record<string, unknown> };
const INSTRUCTION_TOOLS = ["set_project_scope", "set_maker_profile", "set_product_form", "set_build_plan", "submit_circuit", "set_housing_plan", "set_assembly_guide"];
// 살 부품마다 상품 링크를 남긴다(준비하기의 가게별 장바구니를 눌러 볼 수 있게). 연습용 주소라 실제 상품이 아니다.
const SAMPLE_SOURCES = [
  { ref: "U1", url: "https://smartstore.naver.com/sample-maker/products/1000000001", title: "[연습용] M5Stack ATOMS3 Lite", price: "13,200원" },
  { ref: "HX1", url: "https://smartstore.naver.com/sample-sensor/products/1000000002", title: "[연습용] HX711 로드셀 앰프", price: "1,500원", options: ["핀헤더 포함"] },
  { ref: "LC1", url: "https://www.devicemart.co.kr/goods/view?no=1000003", title: "[연습용] 5kg 바형 로드셀", price: "3,300원" }
];
const STEPS = ["완성품 모양", "설계도와 어림 비용", "회로", "하우징", "조립 가이드"];
const DOING: Record<string, number> = { set_product_form: 0, set_build_plan: 1, submit_circuit: 2, set_housing_plan: 3, set_assembly_guide: 4 };

const progress = (projectId: string, doing: number) => ({
  name: "report_progress",
  input: { projectId, title: "설계를 만들고 있어요", plan: STEPS.map((label, i) => ({ label, status: i < doing ? "done" : i === doing ? "doing" : "todo" })), thinking: "[연습 모드] 예시 설계(재고 저울)를 차례로 넣고 있어요." }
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
  // 열린 프로젝트 없이 만들고 싶은 것을 말하면(또는 열린 프로젝트에서 '새 프로젝트로'라고 하면): 실제 서비스처럼 새 프로젝트를 만든다(화면이 그 프로젝트로 넘어가는 흐름을 볼 수 있게)
  if ((!id && /만들고 싶/.test(text)) || (id && !situation.instruction && /새 프로젝트로/.test(text))) {
    return scriptedModel([
      { waitMs: 600, tools: [{ name: "create_project", input: { idea: text.slice(0, 300), plan: { projectName: "연습용 새 프로젝트", oneLiner: text.slice(0, 80), reply: "[연습 모드] 새 프로젝트를 만들었어요.", slotUpdates: [], tasks: [] } } }] },
      { text: "[연습 모드] 새 프로젝트를 만들었어요. 어디에 두고 쓸지 한마디만 더 알려 주세요." }
    ], "mock");
  }
  if (id && !situation.instruction && !situation.analysisFirst && /사전\s*조사/.test(text)) {
    return scriptedModel([
      { text: "[연습 모드] 조수가 자료를 찾아보는 흐름만 보여 드려요.", tools: [{ name: "research_brief", input: { projectId: id, question: "연습용 질문: 이 분야에서 이미 쓰는 방법과 주의할 점", focus: ["무엇을 재는지", "알려진 함정과 안전 한계"], why: "화면에서 사전 조사가 어떻게 보이는지 확인해요." } }] },
      { text: "[연습 모드] 조수가 돌아왔어요. 연습용 항목 2건을 '첫 대화'의 '사전 조사'에 넣었어요.\n\n실제로 찾아본 내용이 아니에요. 실제 서비스에서는 자료에서 확인한 사실과 출처가 들어가요." }
    ], "mock");
  }
  // 말에 "스케치"나 "3D"가 있으면: 작업대에 연습용 3D 스케치를 띄운다(아이디어 단계에서도 된다). "해부"·"로봇"·"앉"·"올린"이 함께 있으면 그 에셋을 쓴다
  if (id && !situation.instruction && !situation.analysisFirst && /스케치|3D|3d/.test(text)) {
    const scene = /해부/.test(text)
      ? { title: "연습용 몸속 구조 스케치", note: "[연습 모드] 피부를 비치게 하고 뼈대에서 허리뼈를 칠했어요.", assets: [{ asset: "human/anatomy", layers: ["skin", "skeleton"], opacity: 0.3, highlight: ["first lumbar vertebra", "second lumbar vertebra", "third lumbar vertebra"] }] }
      : /올린/.test(text)
      ? { title: "연습용 올린 메시 스케치", note: "[연습 모드] 작업대의 '외형 파일'에 올린 dummy 파일을 세웠어요.", assets: [{ asset: "upload/dummy.stl", position: [0, 0, 0], heightMm: 1650 }, { asset: "human/male", pose: "arms_down", position: [800, 0, 0] }], parts: [{ name: "허리 센서", primitive: "box", size: [60, 20, 40], position: [0, -130, 1000], color: "#C2553D" }] }
      : /근육/.test(text)
      ? { title: "연습용 근육 스케치", note: "[연습 모드] 근육과 장기 층이에요.", assets: [{ asset: "human/anatomy", layers: ["muscles", "skeleton"], position: [-400, 0, 0] }, { asset: "human/anatomy", layers: ["organs", "skeleton", "vessels", "nervous"], position: [400, 0, 0] }] }
      : /로봇/.test(text)
      ? { title: "연습용 로봇 스케치", note: "[연습 모드] 로봇 팔과 차체를 사람 옆에 놓아 크기를 견줬어요.", assets: [{ asset: "human/male", pose: "arms_down", position: [-700, 0, 0] }, { asset: "robot/arm", position: [0, 0, 720] }, { asset: "reference/desk" }, { asset: "robot/chassis-2wd", position: [600, 200, 0], rotation: [0, 0, 30] }, { asset: "robot/chassis-4wd", position: [600, -250, 0] }, { asset: "actuator/servo-mg996r", position: [-300, 100, 720] }, { asset: "actuator/stepper-nema17", position: [-200, 100, 720] }, { asset: "robot/gripper", position: [-380, -100, 720] }, { asset: "robot/pan-tilt", position: [300, 100, 720] }, { asset: "part/arduino-uno-r3", position: [200, -150, 720] }] }
      : /앉/.test(text)
      ? { title: "연습용 앉은 자세 스케치", note: "[연습 모드] 의자에 앉은 사람이에요.", assets: [{ asset: "human/female", pose: "sitting", position: [0, 0, -300] }, { asset: "reference/chair", position: [0, -120, 0] }, { asset: "human/male", pose: "walking", position: [700, 0, 0] }] }
      : { title: "연습용 착용 위치 스케치", note: "[연습 모드] 남·여 몸에 손목 띠와 정강이 센서를 어림으로 놓아 봤어요.", assets: [{ asset: "human/female", heightMm: 1620, pose: "arms_down", position: [-350, 0, 0] }, { asset: "human/male", position: [450, 0, 0] }], parts: [{ name: "왼 정강이 센서(연습용 자리)", primitive: "box", size: [45, 18, 55], position: [596, 75, 230], color: "#E07A5F" }, { name: "허리 본체(연습용 자리)", primitive: "box", size: [90, 25, 60], position: [450, -135, 1000], color: "#3D7EA6" }] };
    return scriptedModel([
      { waitMs: 600, tools: [{ name: "show_concept", input: { projectId: id, ...scene } }] },
      { text: "[연습 모드] 작업대에 스케치를 띄웠어요. 돌려 보고 옮기고 싶은 곳을 말해 주세요." }
    ], "mock");
  }
  // 말에 "분석"이나 "정리해"가 있으면: 아이디어 분석만 넣는다(대화 안의 분석 그래프 카드와 '설계 받기'를 볼 수 있다)
  // 분석이 아직 없는 프로젝트에서는 무슨 말을 해도 실제 대장처럼 분석부터 낸다(처음 온 사람이 정해진 낱말을 몰라도 흐름이 이어지게)
  if ((situation.analysisFirst || (!situation.instruction && (situation.needsAnalysis || /분석|정리해/.test(text)))) && id) {
    // 분석 먼저: 설계 받기 전에 조립 설명서를 누르면 아이디어 분석만 넣는다
    const scope = (samSeed as { calls: SeedCall[] }).calls.find((call) => call.tool === "set_project_scope")!;
    return scriptedModel([
      { waitMs: 800, tools: [{ name: "get_project", input: { projectId: id } }] },
      { tools: [{ name: "set_project_scope", input: JSON.parse(JSON.stringify(scope.args).replaceAll("$PROJECT", id)) }] },
      { text: "[연습 모드] 예시 아이디어 정리(재고 저울)를 넣었어요.\n\n'설계 받기'를 눌러 주세요." }
    ], "mock");
  }
  if (situation.instruction && id) {
    const seed = (samSeed as { calls: SeedCall[] }).calls;
    const calls = INSTRUCTION_TOOLS.map((tool) => seed.find((call) => call.tool === tool)!).map((call) => ({ name: call.tool, input: JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id)) }));
    const steps: ScriptStep[] = [
      { text: "[연습 모드] 예시로 '재고 저울'의 설계를 넣어 볼게요.", tools: [progress(id, 0), { name: "get_project", input: { projectId: id } }] },
      ...calls.map((call) => ({ tools: [...(call.name in DOING ? [progress(id, DOING[call.name])] : []), call] })),
      { tools: SAMPLE_SOURCES.map((source) => ({ name: "record_part_source", input: { projectId: id, ...source } })) },
      { text: "[연습 모드] 예시 설계(재고 저울)를 넣었어요. GND와 풀업 같은 낱말은 눌러서 조에게 물어볼 수 있어요.\n\n3D를 확인하고 '빌드 시작'을 눌러 주세요." }
    ];
    return scriptedModel(steps, "mock");
  }
  const steps: ScriptStep[] = id
    ? [{ tools: [{ name: "get_project", input: { projectId: id } }] }, { text: "[연습 모드] 말씀을 기록했어요.\n\n지금은 실제 AI 없이 화면 흐름만 확인하는 모드라, 설계는 바뀌지 않아요." }]
    : [{ text: "[연습 모드] 말씀을 받았어요.\n\n지금은 실제 AI 없이 화면 흐름만 확인하는 모드예요." }];
  return scriptedModel(steps, "mock");
}
