import { describe, expect, it } from "vitest";
import { offBodyProblem, wornConcept } from "../apps/web/lib/wear-check";
import type { ConceptSketch } from "../apps/web/lib/concept";

// 몸에 차는 물건의 3D는 사람 몸의 차는 자리에 얹혀 있어야 한다. 몸 옆 바닥의 상자는 서버가 받지 않는다.
const wearable = { scope: { domains: ["wearable"] } } as never;
const desk = { scope: { domains: [] } } as never;
const body = { asset: "human/male", name: "사람", position: [0, 0, 0], rotation: [0, 0, 0], sizeMm: [1064, 334, 1750] };
const sketch = (position: [number, number, number], assets: unknown[] = [body]): ConceptSketch => ({ id: "c", title: "찬 모습", by: "chief", createdAt: "2026-12-25T00:00:00Z", kind: "3d", parts: [{ name: "밴드 몸체", primitive: "box", size: [50, 44, 15], position }], assets } as unknown as ConceptSketch);

describe("몸에 차는 물건의 3D", () => {
  it("기기가 몸 옆 바닥에 놓여 있으면 받지 않고, 어떻게 고칠지 말한다", () => {
    const floor = offBodyProblem(wearable, sketch([700, 0, 8]));
    expect(floor).toContain("몸에서 떨어져 있어요");
    expect(floor).toContain("get_asset");
    expect(offBodyProblem(wearable, sketch([0, 0, 8])), "발 사이 바닥도 찬 것이 아니다").not.toBeNull();
  });
  it("손목 자리에 얹혀 있으면 받는다", () => {
    expect(offBodyProblem(wearable, sketch([480, 0, 1390]))).toBeNull();
  });
  it("몸에 차는 물건이 아니거나, 사람 몸을 세우지 않은 그림은 막지 않는다", () => {
    expect(offBodyProblem(desk, sketch([700, 0, 8]))).toBeNull();
    expect(offBodyProblem(wearable, sketch([700, 0, 8], []))).toBeNull();
  });
  it("찬 모습 그림은 몸 위에 기기가 얹힌 가장 최근의 3D 스케치다", () => {
    const on = sketch([480, 0, 1390]);
    expect(wornConcept({ scope: { domains: ["wearable"] }, concepts: [on, sketch([0, 0, 500], [])] } as never)?.id).toBe("c");
    expect(wornConcept({ scope: { domains: ["wearable"] }, concepts: [sketch([0, 0, 500], [])] } as never)).toBeNull();
    expect(wornConcept({ scope: { domains: [] }, concepts: [on] } as never)).toBeNull();
  });
});
