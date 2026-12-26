import { describe, expect, it } from "vitest";
import { wrongSpotProblem } from "../apps/web/lib/wear-check";
import { anchorPoint } from "../apps/web/lib/concept";

// 바깥 테스터: 팔뚝 밴드라고 했는데 기기가 손목 관절 위에 얹혀 나왔다
const H = 1700;
const body = { asset: "human/male", name: "사람", position: [0, 0, 0], rotation: [0, 0, 0], sizeMm: [900, 300, H] };
const project = (idea: string) => ({ name: "밴드", idea, oneLiner: "", scope: { domains: ["wearable"] }, housing: null, productForm: null }) as never;
const sketch = (at: number[]) => ({ kind: "3d", assets: [body], parts: [{ name: "보드", primitive: "box", size: [48, 25, 14], position: at }] }) as never;

describe("차는 자리: 사람이 말한 곳에 얹는다", () => {
  const wrist = anchorPoint("left_wrist", H), forearm = anchorPoint("left_forearm", H);
  it("팔뚝이라고 했는데 손목 관절 위면 거절하고 팔뚝 자리를 알려 준다", () => {
    const problem = wrongSpotProblem(project("팔뚝에 차는 재활 밴드"), sketch(wrist));
    expect(problem).toContain("팔뚝");
    expect(problem).toContain(`[${forearm.join(", ")}]`);
  });
  it("팔뚝 가운데에 얹으면 통과한다", () => {
    expect(wrongSpotProblem(project("팔뚝에 차는 재활 밴드"), sketch(forearm))).toBeNull();
  });
  it("손목이라고 했거나 자리를 말하지 않았으면 판단하지 않는다", () => {
    expect(wrongSpotProblem(project("손목에 차는 밴드"), sketch(wrist))).toBeNull();
    expect(wrongSpotProblem(project("몸에 차는 밴드"), sketch(wrist))).toBeNull();
  });
});
