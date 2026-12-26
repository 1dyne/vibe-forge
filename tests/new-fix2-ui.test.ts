// 새 프로젝트 2차: 상상하기의 큰 3D는 물건의 생김새를 먼저 보이고, 만들기에는 '코드 만들기'가 '코드 올리기' 앞에 있다.
import { describe, expect, it } from "vitest";
import { productConcept, type ConceptSketch } from "../apps/web/lib/concept";
import { CODE_MAKE_TEXT, needsCodeMake, turnCostLine } from "../apps/web/lib/turn-cost";
import { actionLine } from "../apps/web/lib/action-line";

const sketch = (id: string, kind: ConceptSketch["kind"], parts: number) => ({ id, title: id, note: "", kind, by: "chief", createdAt: "2026-12-01T00:00:00Z", parts: Array.from({ length: parts }, (_, i) => ({ name: `p${i}`, primitive: "box", size: [10, 10, 10], position: [0, 0, 0] })) }) as unknown as ConceptSketch;
describe("상상하기의 큰 3D", () => {
  it("생김새를 그린 스케치가 설계 3D의 겉 상자보다 자세하면 스케치를 먼저 보인다(빈 유리 상자 대신 로봇)", () => {
    const robot = sketch("robot", "3d", 7);
    expect(productConcept([sketch("old", "3d", 2), robot], 1)?.id).toBe("robot");
    expect(productConcept([robot], null)?.id).toBe("robot");
  });
  it("설계 3D가 더 자세하거나 3D 스케치가 없으면 설계 3D를 그대로 보인다", () => {
    expect(productConcept([sketch("box", "3d", 1)], 4)).toBeNull();
    expect(productConcept([sketch("img", "image", 0)], 1)).toBeNull();
    expect(productConcept(undefined, 1)).toBeNull();
  });
});
describe("코드 만들기", () => {
  it("회로는 있는데 올릴 코드가 없을 때만 보인다. 코드가 생기면 그 자리에 코드 올리기가 온다", () => {
    expect(needsCodeMake(true, false)).toBe(true);
    expect(needsCodeMake(true, true)).toBe(false);
    expect(needsCodeMake(false, false)).toBe(false);
  });
  it("누른 것은 대화에 한 줄로 보이고(사람이 쓴 말이 아니다), 누르기 전에 예상 비용과 시간이 보인다", () => {
    expect(CODE_MAKE_TEXT.split("\n")[0]).toBe("코드 만들기");
    expect(actionLine({ role: "user", text: CODE_MAKE_TEXT, button: true })).toBe("코드 만들기");
    const line = turnCostLine({ path: "server", webAi: { balanceUsd: 3, balanceKrw: 4200, estimate: { code: { minKrw: 600, maxKrw: 1000, minUsd: 0.4, wait: "보통 2~3분" } } } }, "code");
    expect(line).toEqual({ line: "예상 약 600원~1,000원 · 잔액 약 4,200원 · 보통 2~3분", short: false });
    expect(turnCostLine({ path: "server", webAi: { balanceUsd: 0.1, balanceKrw: 140, estimate: { code: { minKrw: 600, maxKrw: 1000, minUsd: 0.4, wait: "" } } } }, "code")?.short).toBe(true);
  });
});
