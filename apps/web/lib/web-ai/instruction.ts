import type { LiveStatus, LocalProject } from "../project-types";
import { RESUME_LABEL } from "./design-text";

// 조립 설명서(Instruction): 가입 직후 사람이 처음 받는 한 장. 3D 목업 + 조립 미리보기 + 대략의 부품 목록과 어림 비용.
// 화면은 P2가 그리고, 여기서는 "그릴 데이터가 다 찼는가"와 "무엇을 가정했고 무엇이 막혔는가"만 계산한다.
// 데이터는 모두 기존 프로젝트 필드에 있다(새 필드를 만들지 않는다):
//   완성품 형태 productForm · 설계도와 비용 buildPlan · 회로 build · 하우징 housing · 조립 가이드 assembly

export type InstructionPiece = { key: "form" | "plan" | "circuit" | "housing" | "assembly"; label: string; done: boolean };
export type InstructionState = {
  pieces: InstructionPiece[];
  /** 데이터가 다 찼다 */
  complete: boolean;
  /** "이대로 만들게요"를 막는 것: 회로의 꼭 고칠 문제, 끝내 저장되지 않은 도구 거절 */
  blockers: string[];
  /** 확인하지 않고 가정한 것 (설계도에 "가정했어요"로 보인다) */
  assumptions: string[];
  /** 다 찼고 막는 것이 없다 */
  ready: boolean;
};

const PIECES: Array<Omit<InstructionPiece, "done"> & { has: (p: LocalProject) => boolean }> = [
  { key: "form", label: "완성품 모양", has: (p) => !!p.productForm },
  { key: "plan", label: "설계도와 어림 비용", has: (p) => !!p.buildPlan },
  { key: "circuit", label: "회로", has: (p) => !!p.build?.blueprint },
  { key: "housing", label: "하우징", has: (p) => !!p.housing },
  { key: "assembly", label: "조립 가이드", has: (p) => !!p.assembly?.steps?.length }
];

/** 이 조각을 채우는 도구. 끝내 거절된 도구를 조각에 붙여 보여 준다 */
export const PIECE_TOOL: Record<InstructionPiece["key"], string> = { form: "set_product_form", plan: "set_build_plan", circuit: "submit_circuit", housing: "set_housing_plan", assembly: "set_assembly_guide" };

export function instructionState(project: LocalProject, rejected: Array<{ name: string; error: string }> = []): InstructionState {
  const pieces = PIECES.map(({ has, ...piece }) => ({ ...piece, done: has(project) }));
  const blockers: string[] = [];
  for (const check of project.build?.checks ?? []) if (check.severity === "blocked" && check.verdict !== "pass") blockers.push(`회로: ${check.message}`);
  // 끝내 저장되지 않은 조각만: 같은 도구가 나중에 통과했으면 이미 고친 것이다
  for (const piece of pieces) {
    if (piece.done) continue;
    const last = [...rejected].reverse().find((r) => r.name === PIECE_TOOL[piece.key]);
    if (last) blockers.push(`${piece.label}: 고쳐야 저장돼요 — ${last.error.replace(/^\[거절됨\]\s*/, "").split("\n")[0].slice(0, 200)}`);
  }
  const assumptions = [
    ...project.slots.filter((s) => s.status === "assumed" && s.assumption).map((s) => `${s.label}: ${s.assumption}`),
    ...(project.build?.blueprint.assumptions ?? []),
    ...(project.buildPlan?.preBuyChecks ?? []).filter((c) => c.status === "unknown").map((c) => `사기 전에 확인: ${c.item}`)
  ].slice(0, 12);
  const complete = pieces.every((p) => p.done);
  return { pieces, complete, blockers, assumptions, ready: complete && blockers.length === 0 };
}

/** 진행 표시(liveStatus)로 남길 모양. P2의 기다림 화면과 조립 설명서 화면이 같은 것을 읽는다 */
export function instructionLiveStatus(state: InstructionState, now = new Date()): LiveStatus {
  return {
    title: state.ready ? "조립 설명서가 준비됐어요" : state.complete ? "조립 설명서: 고칠 것이 있어요" : "조립 설명서를 다 만들지 못했어요",
    plan: state.pieces.map((p) => ({ label: p.label, status: p.done ? "done" as const : "todo" as const })),
    thinking: [
      state.blockers.length ? `막힌 것: ${state.blockers.join(" / ")}` : "",
      state.assumptions.length ? `가정한 것: ${state.assumptions.slice(0, 4).join(" / ")}` : ""
    ].filter(Boolean).join("\n").slice(0, 400) || "모든 조각이 채워졌어요.",
    updatedAt: now.toISOString()
  };
}


// ── 설계 받기 턴의 끝: 사람에게 하는 말과 이어서 하기 ─────────────────────────
// 턴이 어떻게 끝났든 사람이 받는 마지막 말은 서버가 짧은 한국어로 쓴다: 무엇이 됐고 무엇이 남았는지.
// 모델이 도구 사이사이에 적은 작업 메모("Now resubmit the circuit.")는 사람에게 가지 않는다.

/** running = 지금 만드는 중, cut = 비용·시간·횟수가 다해 중간에 멈춤(이어서 할 수 있다), blocked = 고쳐도 저장되지 않아 멈춤, done = 다 됨 */
/** queued = 눌렀는데 자리가 없어 줄을 섰다. 자리가 나면 서버가 스스로 시작한다(lib/web-ai/design-queue.ts) */
export type DesignRun = { state: "queued" | "running" | "cut" | "blocked" | "done"; /** 남은 조각의 이름 */ left: string[]; at: string; /** 눌렀지만 시작하지 못했다. 단추는 다시 '설계 받기'로 보인다 */ unstarted?: boolean;
  /** queued: 줄을 선 때, 앞에 도는 턴 수, 자리가 날 때까지의 어림(초), 자리가 나면 보낼 말(단추가 보낸 정해진 문장) */ since?: string; ahead?: number; waitSec?: number; text?: string;
  /** 이 설계에 지금까지 든 금액과 시간, 누른 횟수(설계 받기 + 이어서 설계). 끝나면 '설계 한 번 전체'의 표본이 된다 */ spentUsd?: number; spentSec?: number; presses?: number };

export { DESIGN_RESUME_TEXT, RESUME_LABEL } from "./design-text";

const names = (pieces: InstructionPiece[]) => pieces.map((p) => p.label).join(", ");

/** 설계 받기 턴이 끝났을 때 프로젝트에 남길 상태 */
export function designRunOf(state: InstructionState, limited: boolean, now = new Date()): DesignRun {
  const left = state.pieces.filter((p) => !p.done).map((p) => p.label);
  return { state: !left.length ? "done" : limited ? "cut" : "blocked", left, at: now.toISOString() };
}

/** 끝나지 않은 설계에 지금까지 든 값. 끝난 설계의 값은 다음 설계로 넘기지 않는다 */
export function designSpent(run: DesignRun | undefined | null): Pick<DesignRun, "spentUsd" | "spentSec" | "presses"> {
  return run && run.state !== "done" && run.presses ? { spentUsd: run.spentUsd ?? 0, spentSec: run.spentSec ?? 0, presses: run.presses } : {};
}

/**
 * 이 턴이 끊긴 설계를 잇는 것인가(아니면 처음부터 하는 설계). 어림·기다림 글·표본의 종류가 모두 이것 하나를 본다.
 * 앞에 돈이 든 적이 있거나, 시작한 적이 있고 저장된 조각이 있으면 잇는 것이다. 눌렀지만 시작하지 못한 것은 처음부터다.
 */
export function resumesDesign(project: Pick<LocalProject, "designRun" | "productForm" | "buildPlan"> | null | undefined): boolean {
  const run = project?.designRun;
  if (!project || !run || run.state === "done") return false;
  return !!run.presses || (!run.unstarted && (project.productForm != null || project.buildPlan != null));
}

/** 한글이 없는 문단(모델의 작업 메모, 영어 혼잣말)을 뺀다. 코드 블록과 주소만 있는 줄은 그대로 둔다 */
export function personText(text: string): string {
  let inCode = false;
  return text.split(/\n{2,}/).filter((block) => {
    const fences = (block.match(/```/g) ?? []).length;
    const keep = inCode || fences > 0 || /[가-힣]/.test(block) || !/[A-Za-z]{2,}/.test(block) || /^\s*(https?:\/\/\S+\s*)+$/.test(block);
    if (fences % 2 === 1) inCode = !inCode;
    return keep;
  }).join("\n\n").trim();
}

const LIMIT_LINE: Record<string, string> = { budget: "이번 답에 쓸 수 있는 비용을 다 써서 멈췄어요.", time: "이번 답에 쓸 수 있는 시간을 다 써서 멈췄어요.", tools: "한 번에 할 수 있는 만큼 해서 멈췄어요.", max_tokens: "답이 길어져 멈췄어요.", web: "웹을 찾아볼 수 있는 만큼 찾아봐서 멈췄어요." };

/**
 * 설계 받기 턴의 마지막 말. 한 줄로 된 것과 남은 것, 그리고 할 일 하나.
 * - 다 됐다: 모델의 마지막 답(한국어)을 쓰고, 없으면 서버의 한 줄.
 * - 중간에 멈췄다(cut): 된 것 / 남은 것 한 줄 + 왜 멈췄는지 + '이어서 설계'.
 * - 고쳐도 안 됐다(blocked): 된 것 / 남은 것 한 줄 + 막힌 까닭(모델의 마지막 답이 있으면 그것).
 */
export function designEndText(input: { state: InstructionState; run: DesignRun; stopped: string | null; finalText: string; costText?: string }): string {
  const { state, run } = input;
  // 조각이 남은 설계를 잇는 단추의 이름은 '이어서 설계'다. 대장이 다른 이름으로 불렀으면 화면에 있는 이름으로 맞춘다
  const said = run.state === "done" ? personText(input.finalText) : personText(input.finalText).replaceAll("이어서 하기", RESUME_LABEL);
  const done = state.pieces.filter((p) => p.done), left = state.pieces.filter((p) => !p.done);
  // 단추로 시작한 턴은 끝에 든 값을 늘 적는다(화면을 닫았다 와도, 줄을 섰다가 서버가 시작한 턴에서도 보인다)
  const cost = input.costText ? `이번 답 ${input.costText}` : "";
  if (run.state === "done") return [said || `설계가 준비됐어요. 3D를 확인하고 괜찮으면 '빌드 시작'을 눌러 주세요.${state.assumptions.length ? `\n\n가정한 것: ${state.assumptions.slice(0, 3).join(" / ")}` : ""}`, cost].filter(Boolean).join("\n\n");
  const line = `${done.length ? `된 것: ${names(done)}` : "아직 저장된 것이 없어요"} · 남은 것: ${names(left)}`;
  if (run.state === "cut") return [`설계를 ${state.pieces.length}가지 중 ${done.length}가지까지 만들었어요.`, line, `${LIMIT_LINE[input.stopped ?? ""] ?? "중간에 멈췄어요."} 만든 것은 저장돼 있어요. '${RESUME_LABEL}'를 누르면 남은 것부터 이어 가요.${input.costText ? ` (이번 답 ${input.costText})` : ""}`].join("\n\n");
  const why = state.blockers.length ? `막힌 곳: ${state.blockers.slice(0, 2).join(" / ")}` : "";
  return [said || `설계를 ${state.pieces.length}가지 중 ${done.length}가지까지 만들었어요.`, line, why, cost].filter(Boolean).join("\n\n");
}

/** 이어서 설계: 이미 저장된 조각은 다시 만들지 않고 남은 것부터 한다고 모델에게 알리는 말(지침의 바뀌는 부분에 붙는다). 처음이면 빈 글 */
export function resumeNote(state: InstructionState): string {
  const done = state.pieces.filter((p) => p.done), left = state.pieces.filter((p) => !p.done);
  if (!done.length || !left.length) return "";
  return `# 이어서 하기\n앞선 턴에서 이미 저장된 것: ${names(done)}. 이것들은 다시 만들거나 다시 저장하지 않는다. 남은 것만 순서대로 만든다: ${left.map((p) => `${p.label}(${PIECE_TOOL[p.key]})`).join(" → ")}.${state.blockers.length ? `\n앞선 턴에서 막힌 곳: ${state.blockers.slice(0, 3).join(" / ")}` : ""}`;
}

// ── 기다리는 동안: 지금 무엇을 하는 중인지 (n/전체) ───────────────────────────
/** 설계 받기 턴의 걸음. 도구 이름에서 읽는다(모델이 진행 알림을 따로 부르지 않아도 된다) */
export const DESIGN_STEPS: Array<{ label: string; tools: string[] }> = [
  { label: "아이디어 읽는 중", tools: ["get_project", "set_project_scope", "record_research_brief", "research_brief"] },
  { label: "부품 고르는 중", tools: ["find_part_cards", "set_maker_profile", "record_part_source", "request_part_scout"] },
  { label: "모양 잡는 중", tools: ["set_product_form", "show_concept", "list_assets", "get_asset"] },
  { label: "설계도 쓰는 중", tools: ["set_build_plan", "set_power_budget"] },
  { label: "회로 그리는 중", tools: ["submit_circuit", "set_safety_review"] },
  { label: "몸체 정하는 중", tools: ["set_housing_plan", "set_housing_options"] },
  { label: "조립 순서 쓰는 중", tools: ["set_assembly_guide", "set_test_plan"] }
];
/** 분석 턴(첫 질문에 답한 뒤)의 걸음 */
export const ANALYSIS_STEPS: Array<{ label: string; tools: string[] }> = [
  { label: "답 읽는 중", tools: ["get_project", "set_maker_profile", "record_brainstorm"] },
  { label: "자료 찾는 중", tools: ["research_brief", "record_research_brief", "find_part_cards"] },
  { label: "분석 쓰는 중", tools: ["set_project_scope"] },
  { label: "그림 그리는 중", tools: ["show_concept", "list_assets", "get_asset"] }
];
/** 걸음 목록에서 "분석 쓰는 중 3/4"를 만든다. 걸음은 뒤로 가지 않는다 */
export function stepTextIn(steps: Array<{ label: string; tools: string[] }>, tool: string, reached: number): { text: string; at: number } | null {
  const at = Math.max(steps.findIndex((s) => s.tools.includes(tool)) + 1, reached);
  return at > 0 ? { text: `${steps[at - 1].label} ${at}/${steps.length}`, at } : null;
}
/** 이 도구가 드는 걸음(1부터). 어느 걸음에도 들지 않으면 0 */
export const designStepOf = (tool: string) => DESIGN_STEPS.findIndex((s) => s.tools.includes(tool)) + 1;
/** "부품 고르는 중 2/7". 걸음은 뒤로 가지 않는다(고쳐 다시 내는 것은 같은 걸음이다) */
export function designStepText(tool: string, reached: number): { text: string; at: number } | null {
  const at = Math.max(designStepOf(tool), reached);
  return at > 0 ? { text: `${DESIGN_STEPS[at - 1].label} ${at}/${DESIGN_STEPS.length}`, at } : null;
}
/** 기다림의 한 줄(표본이 없을 때). 실제로 보이는 값은 잰 시간의 가운데에서 나온다: turn-estimate.ts turnEstimate("design").wait */
export const DESIGN_WAIT_LINE = "보통 3~4분";
