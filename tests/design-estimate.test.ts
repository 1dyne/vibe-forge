// 설계 받기의 어림은 설계 한 번 전체를 덮는다. 바깥 사람의 설계는 1,300~2,000원이라고 보인 뒤
// 두 번(설계 받기 + 이어서 설계)에 걸쳐 더 많이 들었고, 이어서 설계 단추에는 제 어림이 없었다.
import { primaryFor } from "../apps/web/lib/forge-tabs";
import type { LocalProject } from "../apps/web/lib/project-types";
import { describe, expect, it } from "vitest";
import { turnEstimate } from "../apps/web/lib/web-ai/turn-estimate";
import { turnCostLine, wonRange, type CostStatus } from "../apps/web/lib/turn-cost";
import { designSpent, resumesDesign } from "../apps/web/lib/web-ai/instruction";

const s = (usd: number, parts?: number) => ({ usd, sharedUsd: 0, sec: 200, at: "2026-12-26T00:00:00Z", ...(parts ? { parts } : {}) });

describe("설계 어림", () => {
  it("잰 값이 없을 때: 전체를 덮는 범위이고 나뉠 수 있다고 말한다", () => {
    const e = turnEstimate("design", []);
    expect(e.measured).toBe(false);
    expect(e.maxUsd).toBeGreaterThanOrEqual(1.9);
    expect(e.split).toBe(true);
  });
  it("잰 설계가 모두 한 번에 끝났고 턴 상한 안이면 나뉜다고 말하지 않는다", () => {
    const e = turnEstimate("design", [s(1.0, 1), s(1.1, 1), s(1.2, 1), s(1.3, 1)]);
    expect(e.measured).toBe(true);
    expect(e.split).toBe(false);
  });
  it("넷 가운데 하나 이상이 나뉘었으면 나뉠 수 있다고 말하고, 범위는 전체 금액에서 나온다", () => {
    const e = turnEstimate("design", [s(1.0, 1), s(1.9, 2), s(2.4, 2), s(1.2, 1)]);
    expect(e.split).toBe(true);
    expect(e.maxUsd).toBeGreaterThanOrEqual(1.9);
  });
  it("이어서 설계는 제 어림이 있다", () => {
    expect(turnEstimate("resume", []).maxUsd).toBeLessThan(turnEstimate("design", []).maxUsd);
    expect(turnEstimate("resume", [s(0.6), s(0.7), s(0.8)]).measured).toBe(true);
  });
  it("버튼 위의 한 줄: 나뉠 수 있을 때만 그 말을 붙인다", () => {
    const st = (split: boolean): CostStatus => ({ path: "server", webAi: { balanceUsd: 5, balanceKrw: 7000, estimate: { design: { minKrw: 1300, maxKrw: 2800, minUsd: 0.9, wait: "보통 4~5분", ...(split ? { split } : {}) }, resume: { minKrw: 800, maxKrw: 1800, minUsd: 0.5, wait: "보통 2~3분" } } } });
    expect(turnCostLine(st(true), "design")!.line).toContain("나눠서 진행될 수 있어요");
    expect(turnCostLine(st(false), "design")!.line).not.toContain("나눠서");
    expect(turnCostLine(st(true), "resume")!.line).toMatch(/800원~1,800원/);
  });
  it("아래위가 같은 범위는 값 하나로 적는다", () => {
    expect(wonRange(200, 200)).toBe("200원");
    expect(wonRange(200, 300)).toBe("200원~300원");
  });
  it("끝난 설계에 든 값은 다음 설계로 넘어가지 않는다", () => {
    expect(designSpent({ state: "cut", left: ["회로"], at: "", spentUsd: 0.7, spentSec: 120, presses: 1 })).toEqual({ spentUsd: 0.7, spentSec: 120, presses: 1 });
    expect(designSpent({ state: "done", left: [], at: "", spentUsd: 1.9, spentSec: 300, presses: 2 })).toEqual({});
  });
  it("시작하는 데 필요한 잔액은 전체 어림이 아니라 턴 하나의 것이다", () => {
    const e = turnEstimate("design", [s(2.6, 2), s(2.8, 2), s(3.0, 2)]);
    expect(e.minUsd).toBeGreaterThanOrEqual(2.6);
    expect(e.startUsd).toBeLessThanOrEqual(0.9);
  });
  it("이어서 하는 설계인지는 한 곳에서 정한다: 돈이 든 적이 있으면 줄을 섰다가 못 시작해도 이어서 설계다", () => {
    const run = (designRun: Partial<NonNullable<LocalProject["designRun"]>>, rest = {}) => ({ id: "p", name: "x", messages: [], scope: {}, designRun: { left: ["회로"], at: "", ...designRun }, ...rest }) as unknown as LocalProject;
    expect(resumesDesign(run({ state: "cut", unstarted: true }))).toBe(false);
    expect(resumesDesign(run({ state: "queued" }))).toBe(false);
    expect(resumesDesign(run({ state: "queued", presses: 1, spentUsd: 0.7 }))).toBe(true);
    expect(resumesDesign(run({ state: "done", presses: 2 }, { productForm: {} }))).toBe(false);
    const again = run({ state: "cut", unstarted: true, presses: 1, spentUsd: 0.7 });
    expect(resumesDesign(again)).toBe(true);
    expect(primaryFor(again, "imagine")).toMatchObject({ label: "이어서 설계" });
  });
});
