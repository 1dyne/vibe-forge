import { describe, expect, it } from "vitest";
import { approvalBlock, waitingApproval } from "../apps/web/lib/approval-gate";
import type { LocalProject } from "../apps/web/lib/project-types";
import { workflowFor } from "../apps/web/lib/workflow";

const project = (phase: string, extra: Record<string, unknown> = {}) => {
  const p = { id: "p", name: "램프", idea: "", messages: [], tasks: [], stage: "circuit", ...extra } as unknown as LocalProject;
  p.workflow = { ...workflowFor(p), phase } as LocalProject["workflow"];
  return p;
};
const build = (severity = "ok") => ({ checks: [{ severity, message: "3.3V 핀에 5V가 들어가요" }], blueprint: { components: [], nets: [] } });

describe("승인과 막힌 이유", () => {
  it("단계마다 기다리는 승인이 하나다", () => {
    expect(waitingApproval(project("brainstorm"))).toBeNull();
    expect(waitingApproval(project("circuit", { build: build() }))).toMatchObject({ action: "approve_circuit", block: null });
    expect(waitingApproval(project("mockup", { build: build() }))).toMatchObject({ action: "approve_mockup", block: null });
    expect(waitingApproval(project("handoff", { build: build() }))).toMatchObject({ action: "enter_workshop", block: null });
  });
  it("회로가 없거나 막힌 문제가 있으면 이유와 할 일을 알린다", () => {
    expect(waitingApproval(project("circuit"))?.block?.reason).toContain("회로 초안이 없어요");
    const block = approvalBlock(project("circuit", { build: build("blocked") }), "approve_circuit");
    expect(block?.reason).toContain("3.3V 핀에 5V가 들어가요");
    expect(block?.fix).toHaveProperty("ask");
  });
  it("임시 형태면 하우징으로, 확인하지 않은 위험이 있으면 안전으로 보낸다", () => {
    expect(approvalBlock(project("mockup", { build: build(), productForm: { partsOnly: true } }), "approve_mockup")?.fix).toMatchObject({ ask: "하우징 정하자" });
    const risky = { build: build(), safety: { items: [{ id: "a", status: "risk" }, { id: "b", status: "risk", ackAt: "t" }] } };
    const block = approvalBlock(project("handoff", risky), "enter_workshop");
    expect(block?.reason).toContain("1개");
    expect(block?.fix).toMatchObject({ item: "document:safety" });
  });
});
