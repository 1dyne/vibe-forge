import { gateState } from "./analysis";
import { fabricationBlockers, fabricationNext } from "./housing-fit";
import type { BuildResult, LocalProject } from "./project-types";
import { unackedRisks } from "./safety";
import { workflowFor } from "./workflow";

// 사람이 누르는 승인과, 그 승인을 막는 이유. 서버(workflow 라우트)와 화면(승인 카드·고정 줄)이 같은 것을 읽는다.
// 전에는 서버만 알고 있어서, 눌러 보고 거절당해야 왜 안 되는지 알 수 있었다.

export type ApprovalAction = "build_start" | "approve_circuit" | "approve_mockup" | "enter_workshop";
export type ApprovalBlock = {
  /** 화면에 미리 보이는 짧은 이유 */
  reason: string;
  /** 눌렀을 때 서버가 돌려주는 자세한 이유 */
  message: string;
  /** 풀러 가는 곳. item: 작업대에서 열 것, ask: 달그락에게 대신 보낼 말 */
  fix: { label: string; item: string } | { label: string; ask: string } | null;
};
export type Approval = { action: ApprovalAction; title: string; button: string; block: ApprovalBlock | null };

export const blockingChecks = (build: BuildResult | null | undefined) => (build?.checks ?? []).filter((check) => check.severity === "blocked");

export function approvalBlock(project: LocalProject, action: ApprovalAction): ApprovalBlock | null {
  if (action === "build_start") return null;
  const blocked = blockingChecks(project.build);
  if (blocked.length) {
    const what = blocked.map((check) => check.message).join(" / ");
    return {
      reason: `회로에 꼭 고쳐야 할 문제가 ${blocked.length}건 있어요: ${what}`,
      message: `회로에 꼭 고쳐야 할 문제가 ${blocked.length}건 있어 진행할 수 없어요: ${what} Claude에게 회로를 고쳐 다시 제출해 달라고 해주세요.`,
      fix: { label: "달그락에게 고쳐 달라고 하기", ask: "회로에 꼭 고쳐야 할 문제가 있어요. 무엇이 문제인지 쉽게 설명하고, 회로를 고쳐서 다시 제출해 주세요." }
    };
  }
  if (action === "approve_circuit" && !project.build) {
    const reason = "아직 회로 초안이 없어요. 회로가 나오면 승인할 수 있어요.";
    return { reason, message: reason, fix: { label: "회로 초안 만들어 달라고 하기", ask: "지금까지 정한 내용으로 회로 초안을 만들어 주세요." } };
  }
  if (action === "approve_mockup") {
    const blockers = fabricationBlockers(project);
    if (blockers.length) {
      const temporary = !!project.productForm?.partsOnly;
      return {
        reason: temporary ? "완성품 형태가 아직 임시예요. 하우징을 먼저 정해 주세요." : "완성품 형태에 다시 확인할 것이 남아 있어요.",
        message: `3D 승인을 아직 할 수 없어요. ${blockers.join(" ")} ${fabricationNext(project)}`,
        fix: temporary ? { label: "하우징 정하자고 하기", ask: "하우징 정하자" } : { label: "확인하러 가기", item: project.productForm ? "document:product" : "document:housing" }
      };
    }
  }
  if (action === "enter_workshop") {
    const left = unackedRisks(project).length;
    if (left) return {
      reason: `안전 검토에서 확인할 위험이 ${left}개 있어요.`,
      message: `안전 검토에서 확인할 위험이 ${left}개 있어요. 작업대의 '안전'에서 하나씩 '확인했어요'를 눌러 주세요.`,
      fix: { label: "안전 확인하러 가기", item: "document:safety" }
    };
  }
  return null;
}

/** 지금 사람의 승인을 기다리는 것 하나. 없으면 null */
export function waitingApproval(project: LocalProject): Approval | null {
  const make = (action: ApprovalAction, title: string, button: string): Approval => ({ action, title, button, block: approvalBlock(project, action) });
  if (gateState(project) === "need_person") return make("build_start", "아이디어 분석을 확인해 주세요", "빌드 시작");
  const phase = workflowFor(project).phase;
  if (phase === "circuit") return make("approve_circuit", "회로 방향 승인을 기다려요", "회로 방향 승인");
  if (phase === "mockup") return make("approve_mockup", "3D 방향 승인을 기다려요", "3D 방향 승인");
  if (phase === "handoff") return make("enter_workshop", "대장간에 들어갈 준비가 됐어요", "대장간 입장");
  return null;
}
