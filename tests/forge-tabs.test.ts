// 네 탭: 예전 단계가 탭 하나에 대응하는지, 지금 탭과 주 버튼, 빌드 시작이 부르는 순서.
import { describe, expect, it } from "vitest";
import { ITEM_TAB, OPEN_TAB, PHASE_TAB, STAGE_TAB, TAB_ORDER, currentTab, isTab, primaryFor, prepareState, productSize, shopGroups, sizeLike, startSequence, whereLine } from "../apps/web/lib/forge-tabs";
import { projectStages } from "../apps/web/lib/progress";
import { workflowFor } from "../apps/web/lib/workflow";
import type { LocalProject } from "../apps/web/lib/project-types";

const base = (phase: string, more: Record<string, unknown> = {}) => ({ id: "p1", name: "저울", oneLiner: "", messages: [], artifacts: [], workflow: { ...workflowFor({ idea: "", build: null } as never), phase }, ...more }) as unknown as LocalProject;

describe("네 탭", () => {
  it("예전 단계는 모두 탭 하나에 대응한다", () => {
    for (const phase of ["brainstorm", "circuit", "mockup", "handoff", "workshop"] as const) expect(TAB_ORDER).toContain(PHASE_TAB[phase]);
    for (const stage of projectStages(base("brainstorm"))) expect(TAB_ORDER, stage.key).toContain(STAGE_TAB[stage.key]);
    for (const tab of [...Object.values(ITEM_TAB), ...Object.values(OPEN_TAB)]) expect(TAB_ORDER).toContain(tab);
    expect(isTab("build")).toBe(true);
    expect(isTab("rooms")).toBe(false);
  });
  it("대장간에 들어가기 전에는 상상하기에 있다", () => {
    for (const phase of ["brainstorm", "circuit", "mockup", "handoff"]) expect(currentTab(base(phase))).toBe("imagine");
    expect(currentTab(base("workshop"))).toBe("build");
  });
  it("빌드 시작은 남은 승인만 차례로 부른다", () => {
    expect(startSequence(base("circuit"))).toEqual(["approve_circuit", "approve_mockup", "enter_workshop"]);
    expect(startSequence(base("mockup"))).toEqual(["approve_mockup", "enter_workshop"]);
    expect(startSequence(base("handoff"))).toEqual(["enter_workshop"]);
    expect(startSequence(base("workshop"))).toEqual([]);
    expect(startSequence(base("brainstorm"))).toEqual([]);
  });
  it("탭마다 주 버튼은 하나이고 글이 짧다", () => {
    expect(primaryFor(base("brainstorm"), "imagine")).toMatchObject({ label: "빌드 시작", disabled: true });
    expect(primaryFor(base("mockup"), "imagine")).toMatchObject({ label: "빌드 시작", act: "start", disabled: false });
    expect(primaryFor(base("workshop"), "build")).toMatchObject({ label: "다 만들었어요", act: "built" });
    expect(primaryFor(base("workshop"), "prepare")).toBeNull();
    for (const tab of TAB_ORDER) for (const phase of ["brainstorm", "mockup", "workshop"]) expect(whereLine(base(phase), tab).length).toBeLessThanOrEqual(14);
  });
  it("살 것은 가게별로 묶고, 주문했다고 적으면 준비가 끝난다", () => {
    const plan = { modules: [
      { part: "5kg 로드셀", function: "무게", estPriceKRW: 3000, whereToBuy: "디바이스마트", searchKeyword: "5kg 로드셀", qty: 1 },
      { part: "HX711 앰프", function: "증폭", estPriceKRW: 2000, whereToBuy: "디바이스마트", searchKeyword: "HX711", qty: 1 },
      { part: "M3 나사", function: "고정", estPriceKRW: 500, whereToBuy: "세운상가 현장 구매", searchKeyword: "M3 나사", qty: 4 }
    ], board: { model: "ESP32", catalogId: null }, cost: { totalKRW: 5500, verdict: "unknown" } };
    const p = base("workshop", { buildPlan: plan });
    const groups = shopGroups(p);
    expect(groups.find((g) => g.id === "devicemart")?.lines.length).toBe(2);
    expect(groups.some((g) => g.onsite)).toBe(true);
    expect(currentTab(p)).toBe("prepare");
    expect(primaryFor(p, "prepare")).toMatchObject({ label: "다 주문했어요", act: "ordered" });
  });
  it("다 주문한 뒤에는 기다리는 중이고, 다 받았다고 해야 만들기로 간다", () => {
    const plan = { modules: [
      { part: "5kg 로드셀", function: "무게", estPriceKRW: 3000, whereToBuy: "디바이스마트", searchKeyword: "5kg 로드셀", qty: 1 },
      { part: "HX711 앰프", function: "증폭", estPriceKRW: 2000, whereToBuy: "디바이스마트", searchKeyword: "HX711", qty: 1 }
    ], board: { model: "ESP32", catalogId: null }, cost: { totalKRW: 5000, verdict: "unknown" } };
    const at = "2026-01-01T00:00:00.000Z";
    const deliveries = (status: string[]) => ({ cards: [], real: { deliveries: ["5kg 로드셀", "HX711 앰프"].map((label, i) => ({ label, status: status[i], updatedAt: at })), notes: [] } });
    const waiting = base("workshop", { buildPlan: plan, board: deliveries(["ordered", "ordered"]) });
    expect(prepareState(waiting)).toBe("waiting");
    expect(currentTab(waiting)).toBe("prepare");
    expect(whereLine(waiting, "prepare")).toBe("배송 대기");
    expect(primaryFor(waiting, "prepare")).toMatchObject({ label: "다 받았어요", act: "received" });
    // 하나에 문제가 있다고 적으면 그것만 다시 살 것이 된다
    const problem = base("workshop", { buildPlan: plan, board: deliveries(["problem", "ordered"]) });
    expect(prepareState(problem)).toBe("order");
    expect(primaryFor(problem, "prepare")).toMatchObject({ act: "ordered" });
    // 다 받으면 만들기
    const ready = base("workshop", { buildPlan: plan, board: deliveries(["arrived", "arrived"]) });
    expect(prepareState(ready)).toBe("ready");
    expect(currentTab(ready)).toBe("build");
    expect(primaryFor(ready, "prepare")).toBeNull();
  });
  it("익숙한 물건에 크기를 견준다", () => {
    expect(productSize(base("mockup"))).toBeNull();
    expect(sizeLike([88, 58, 26])).toBe("카드 크기");
    expect(sizeLike([150, 70, 10])).toBe("휴대폰 크기");
    expect(sizeLike([600, 400, 300])).toBeFalsy();
  });
});
