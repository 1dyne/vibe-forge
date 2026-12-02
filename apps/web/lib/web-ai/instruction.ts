import type { LiveStatus, LocalProject } from "../project-types";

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
