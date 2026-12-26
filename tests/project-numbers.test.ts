import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { costLabel, handsOnLabel, numbersNote, powerLabel, projectNumbers, stepsLabel, weeksLabel } from "../apps/web/lib/project-numbers";
import { designDoc } from "../apps/web/lib/design-doc";
import { costLine, costText } from "../apps/web/lib/forge-tabs";
import { ensureBuildGuide, viewBuildGuide } from "../apps/web/lib/build-guide";
import { cartPlan } from "../apps/web/lib/cart-jobs";
import { ScopeView } from "../apps/web/app/scope-view";
import PartsView from "../apps/web/app/parts-view";
import { workbenchItems } from "../apps/web/lib/workbench";
import { scopeMarkdown } from "../apps/web/lib/scope-markdown";
import { chiefDecisions } from "../apps/web/lib/chief-decisions";
import type { CircuitComponent, LocalProject } from "../apps/web/lib/project-types";
import { emptyProfile } from "../apps/web/lib/workflow";

// 바깥 테스터의 책상 로봇: 화면마다 94,300 / 117,300 / 60,000~150,000원, 5.5주 / 4~6주가 따로 보였다
const comp = (ref: string, type: string, model: string, pins: string[] = []): CircuitComponent => ({ ref, type, valueOrModel: model, reason: "", connection: "breadboard", pins } as unknown as CircuitComponent);
function robot(): LocalProject {
  const modules = [["ESP32-S3 DevKitC-1", 15000, 1], ["5V 3A DC 어댑터 (5.5×2.1mm 플러그)", 8000, 1], ["DC 잭 암 단자 어댑터 (5.5×2.1mm, 나사 단자)", 1500, 1], ["MG90S", 3500, 4], ["브레드보드", 3000, 1], ["점퍼선", 2500, 1]] as const;
  return {
    id: "p1", name: "책상 로봇", idea: "", oneLiner: "", stage: "circuit", designRevision: 1, createdAt: "", updatedAt: "2026-12-26T00:00:00.000Z", messages: [], tasks: [], slots: [],
    workflow: { phase: "circuit", profile: emptyProfile(), activeAgents: ["hw"], circuitApprovedAt: null, mockupApprovedAt: null, sharedUpdates: [], purchases: {}, evidence: [], partSources: {} },
    scope: { label: "책상 로봇", why: "", motion: "wheels", brain: "mcu", blocks: [], examples: [], risks: [], checkAt: [], nextTier: null, territory: { verified: false, buildId: null, note: "" }, domains: [], estimate: { minKRW: 60000, maxKRW: 150000, weeks: "4~6주", difficulty: 3, basis: "assumed" } },
    buildPlan: {
      summary: "", board: { model: "ESP32-S3 DevKitC-1", why: "" }, stages: [{ title: "책상 위 시험", goal: "" }], prerequisites: [], connection: { method: "breadboard", why: "" },
      modules: modules.map(([part, price, qty]) => ({ part, function: "", why: "", connection: "", qty, estPriceKRW: price, whereToBuy: "디바이스마트", searchKeyword: part })),
      setupItems: [{ item: "멀티미터", why: "전압을 재요", estPriceKRW: 15000 }, { item: "USB-C 케이블", why: "코드를 올려요", estPriceKRW: 4000 }, { item: "십자 드라이버", why: "나사를 조여요", estPriceKRW: 4000 }],
      cost: { totalKRW: 117300, partsKRW: 94300, setupKRW: 23000, toBuyKRW: 117300, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" },
      timeline: { stages: [{ title: "주문·배송", weeks: 1.5 }, { title: "만들기", weeks: 4 }], reason: "", totalWeeks: 5.5, targetWeeks: null, feasibility: "unknown" }
    },
    build: {
      blueprint: { title: "t", board: "ESP32-S3 DevKitC-1", supplyVoltage: 5,
        components: [comp("U1", "board", "ESP32-S3 DevKitC-1"), comp("J1", "connector", "DC 잭 암 나사 단자 어댑터 5.5x2.1mm + 5V 3A 어댑터"), comp("SV1", "actuator", "MG90S"), comp("SV2", "actuator", "MG90S"), comp("SV3", "actuator", "MG90S"), comp("SV4", "actuator", "MG90S")],
        nets: [{ id: "5V", name: "5V", members: ["J1.+", "SV1.VCC", "SV2.VCC", "SV3.VCC", "SV4.VCC"] }, { id: "GND", name: "GND", members: ["J1.-", "U1.GND", "SV1.GND", "SV2.GND", "SV3.GND", "SV4.GND"] }, { id: "S1", name: "S1", members: ["U1.GPIO4", "SV1.SIG"] }, { id: "S2", name: "S2", members: ["U1.GPIO5", "SV2.SIG"] }],
        enclosure: { widthMm: 100, depthMm: 80, heightMm: 60, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] },
      checks: [], evaluator: { summary: "", hw: { verdict: "pass", findings: [], requiredMeasurements: [] }, sw: { verdict: "pass", findings: [], requiredMeasurements: [], requiredRuns: [] } }, artifacts: []
    }
  } as unknown as LocalProject;
}
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("숫자 한 곳: 값·단계 수·시간이 화면마다 같다", () => {
  it("값: 부품 + 없는 도구의 합 하나가 모든 화면에 나온다", () => {
    const p = robot();
    const n = projectNumbers(p);
    // 부품 15,000 + (8,000 + 1,500) + 3,500×4 + 3,000 + 2,500 = 44,000, 도구 23,000
    expect(n.cost).toMatchObject({ partsKRW: 44000, toolsKRW: 23000, knownKRW: 67000, unpriced: 0 });
    const label = costLabel(n)!;
    expect(label).toBe("67,000원");
    // 준비하기·상상하기가 쓰는 줄
    expect(costText(costLine(p)!).main).toBe(label);
    // 설계 정리 문서: '무엇을'과 '부품과 비용' 두 곳 모두
    const doc = designDoc(p);
    const costs = doc.flatMap((s) => s.facts ?? []).filter((f) => f.label === "살 것").map((f) => f.value);
    expect(costs.length).toBeGreaterThanOrEqual(2);
    for (const value of costs) expect(value.startsWith(label)).toBe(true);
    // 아이디어 때의 어림 범위는 설계가 나온 뒤에는 어디에도 없다
    expect(JSON.stringify(doc)).not.toMatch(/60,000원 ~ 150,000원/);
    // 첫 대화(아이디어 정리) 화면
    const scope = text(renderToStaticMarkup(createElement(ScopeView, { project: p, onAction: () => {}, busy: false })));
    expect(scope).toContain(`살 것 ${label}`);
    expect(scope).not.toContain("150,000원");
    expect(scope).not.toContain("117,300원");
    // 부품목록 화면: 부품 합 + 도구가 따로 적혀 있고, 둘을 더하면 같은 값이다
    const parts = text(renderToStaticMarkup(createElement(PartsView, { project: p, busy: false, onAction: () => {} })));
    expect(parts).toContain("살 것 어림 44,000원");
    expect(parts).toContain("멀티미터");
    // 장바구니(가게별 담을 목록)의 부품 어림 합도 같은 부품 합이다
    const plan = cartPlan(p);
    expect(plan.unlinked.reduce((sum, u) => sum + (u.estKRW ?? 0) * u.qty, 0)).toBe(n.cost!.partsKRW);
    // 내려받는 설계도 문서와 첫 대화 글
    const planned = { ...p, buildPlan: { ...p.buildPlan!, track: "hardware", board: { ...p.buildPlan!.board, choice: "arduino", alternatives: "" }, modules: p.buildPlan!.modules.map((m) => ({ ...m, difficulty: "쉬움" })), stages: [], structure: [], risks: [], fabrication: { needs3DPrint: false, plan: "" }, updatedAt: "2026-12-26T00:00:00.000Z" } } as unknown as LocalProject;
    const planDoc = text(workbenchItems(planned).find((i) => i.id === "document:plan")!.content);
    expect(planDoc).toContain(`살 것 ${label}`);
    expect(planDoc).not.toContain("117,300원");
    expect(planDoc).not.toContain("개발 환경 세팅");
    expect(scopeMarkdown(p)).toContain(`살 것 ${label}`);
    expect(scopeMarkdown(p)).not.toContain("150,000원");
    // 대장에게 돌려주는 말
    expect(numbersNote(p)).toContain(`살 것 ${label}`);
    // 도구를 가지고 있다고 하면 모든 곳이 함께 내려간다
    p.workflow!.profile.tools = ["멀티미터"];
    expect(costLabel(projectNumbers(p))).toBe("52,000원");
    expect(designDoc(p).flatMap((s) => s.facts ?? []).filter((f) => f.label === "살 것").every((f) => f.value.startsWith("52,000원"))).toBe(true);
  });

  it("단계 수와 시간: 만들기 화면의 단계 수가 문서에도 나오고, 손작업과 전체 기간을 나눠 적는다", () => {
    const p = robot();
    const before = projectNumbers(p);
    expect(before.steps).toBeGreaterThan(0);
    // 만들기 화면이 실제로 쓰는 가이드를 만든 뒤에도 같은 수다
    ensureBuildGuide(p, "2026-12-26T00:00:00.000Z");
    const view = viewBuildGuide(p);
    const n = projectNumbers(p);
    expect(n.steps).toBe(p.buildGuide!.guide.steps.length);
    expect(n.steps).toBe(before.steps);
    if (view.state === "ready") expect(view.sessions.reduce((sum, s) => sum + s.minutes, 0)).toBe(n.handsOnMin);
    const facts = designDoc(p).flatMap((s) => s.facts ?? []);
    expect(facts.find((f) => f.label === "만들기")?.value).toBe(stepsLabel(n));
    expect(facts.filter((f) => f.label === "손작업").every((f) => f.value === handsOnLabel(n))).toBe(true);
    expect(facts.filter((f) => f.label === "전체 기간").every((f) => f.value.startsWith(weeksLabel(n)!))).toBe(true);
    expect(weeksLabel(n)).toBe("약 5.5주");
    // 아이디어 때의 '4~6주'는 설계가 나온 뒤에는 보이지 않는다
    expect(JSON.stringify(designDoc(p))).not.toContain("4~6주");
    const scope = text(renderToStaticMarkup(createElement(ScopeView, { project: p, onAction: () => {}, busy: false })));
    expect(scope).toContain("전체 기간 약 5.5주");
    expect(scope).toContain(`손작업 ${handsOnLabel(n)}`);
    expect(scope).not.toContain("4~6주");
    expect(numbersNote(p)).toContain(`만들기 ${stepsLabel(n)}`);
  });

  it("전원을 부르는 말은 설계가 고른 부품 하나다: 아이디어 때의 'USB-C 5V 3A'가 남지 않는다", () => {
    const p = robot();
    p.scope!.blocks = [{ key: "power", need: "전기를 줘요", options: [{ name: "USB-C 5V 3A", costKRW: 8000, difficulty: 1, good: "", tradeoff: "", usesOwned: false }, { name: "건전지", costKRW: 3000, difficulty: 1, good: "", tradeoff: "", usesOwned: false }], recommended: 0, bestFit: 0, chosen: null, why: "벽 전원" }] as never;
    expect(powerLabel({ ...p, buildPlan: undefined, build: undefined })).toBeNull();
    const label = powerLabel(p)!;
    expect(label).toBe("5V 3A DC 어댑터 (5.5×2.1mm 플러그)");
    const decision = chiefDecisions(p).find((d) => d.id === "block:power")!;
    expect(decision.decision).toBe(`전원: ${label}`);
    expect(JSON.stringify(designDoc(p))).not.toContain("USB-C 5V 3A");
    expect(JSON.stringify(designDoc(p))).toContain(label);
  });
});
