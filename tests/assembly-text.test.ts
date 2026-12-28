// 조립 가이드의 글 검사: 중간에 끊긴 문장과, 설계의 조립 방법과 맞지 않는 말은 알려 준다(저장은 막지 않는다).
import { describe, expect, it } from "vitest";
import { checkAssemblyPlan, cutOff } from "../apps/web/lib/assembly-plan";

const step = (over: Record<string, unknown>) => ({ title: "LED 판 잇기", action: "보드와 LED 판을 케이블로 이어요.", check: "딸깍 들어가요.", cards: [], ...over });
describe("조립 가이드 글 검사", () => {
  it("조사나 쉼표로 끝난 글은 끊긴 것으로 본다. 끝까지 쓴 글은 아니다", () => {
    for (const t of ["LED 판을 양면테이프로 바닥에", "케이블을 보드에서", "선 세 가닥을,", "받침 윗면의 구멍으로"]) expect(cutOff(t), t).toBe(true);
    for (const t of ["케이블이 딸깍 들어가요.", "선 네 가닥이 서로 닿지 않는다", "직각", "같은 높이", "화상 주의", "좋은 결과", "흰색 A−, 초록 A+", "소리가 나지 않는다 (로드셀 저항 약 1kΩ)", "핀 4개가 기판에 똑바로 서 있다", "**빨강 → E+** 순서예요."]) expect(cutOff(t), t).toBe(false);
  });
  it("끊긴 글이 있으면 알려 준다", () => {
    const r = checkAssemblyPlan({ parts: [], steps: [step({ action: "LED 판을 양면테이프로 바닥에" })] }, {});
    expect(r.findings.filter((f) => f.ruleId === "text-cut-off" && f.severity === "warning")).toHaveLength(1);
  });
  it("납땜이 없는 설계에서 납 이야기를 하면 알려 주고, 납땜하는 설계에서는 그대로 둔다", () => {
    const bad = step({ check: "이웃 핀에 걸친 납이 없어요." });
    expect(checkAssemblyPlan({ parts: [], steps: [bad] }, { solderless: true }).findings.map((f) => f.ruleId)).toContain("method-mismatch");
    expect(checkAssemblyPlan({ parts: [], steps: [bad] }, { solderless: false }).findings.map((f) => f.ruleId)).not.toContain("method-mismatch");
    expect(checkAssemblyPlan({ parts: [], steps: [step({})] }, { solderless: true }).findings).toEqual([]);
  });
});
