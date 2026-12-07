import { pressBuildStart } from "./build-gate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { RULES as WIRING_RULES } from "@dalgeurak/wiring-lint";
import { RULES as PRINT_RULES } from "@dalgeurak/print-check";
import { RULES as TOLERANCE_RULES } from "@dalgeurak/tolerance";
import seed from "../apps/web/lib/bench/sam-seed.json";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { createUser } from "../apps/web/lib/users";
import { buildFromSubmission } from "../apps/web/lib/build-pipeline";
import { finalizeHousing, checkHousing } from "../apps/web/lib/housing";
import { designChecks, designChecksText, blockingReasons } from "../apps/web/lib/checkers";
import { adoptFinding, report } from "../apps/web/lib/checkers/severity";
import { circuitRuleChecks, wiringInput } from "../apps/web/lib/checkers/wiring";
import { printInputs } from "../apps/web/lib/checkers/print";
import { estimateNotes } from "../apps/web/lib/checkers/plain";
import { guardDesign } from "../apps/web/lib/checkers/tool-hooks";
import { ToolError } from "../apps/web/lib/tool-kit";
import { findCard } from "../apps/web/lib/parts/catalog";
import type { HousingPlan, LocalProject, ProductForm } from "../apps/web/lib/project-types";

// 검사기 3종을 달그락에 붙인 결과를 고정한다 (O7).

type Call = { tool: string; args: Record<string, any> };
const calls = (seed as { calls: Call[] }).calls;
const argsOf = (tool: string) => structuredClone(calls.find((c) => c.tool === tool)!.args);

/** 시드를 도구와 같은 순수 함수로 프로젝트에 넣는다 (저장소 없이) */
function samProject(edit?: (housing: HousingPlan) => void, editForm?: (form: ProductForm) => void): LocalProject {
  const form: ProductForm = { ...argsOf("set_product_form").form, updatedAt: "2026-11-29T00:00:00.000Z" };
  editForm?.(form);
  const { blueprint, review } = argsOf("submit_circuit");
  const build = buildFromSubmission(blueprint, review, null);
  const base = { id: "sam", name: "사만다", productForm: form, build, workflow: { profile: { ...argsOf("set_maker_profile") } } } as unknown as LocalProject;
  const plan = argsOf("set_housing_plan").plan as HousingPlan;
  edit?.(plan);
  const { warnings } = checkHousing(plan, base);
  return { ...base, housing: finalizeHousing(plan, base, warnings) };
}

describe("심각도: 출처를 확인하지 못한 기준의 blocked는 확인 필요로", () => {
  const rules = [{ id: "sourced", source: "datasheet", assumption: false }, { id: "assumed", source: null, assumption: true }];
  const f = (ruleId: string, severity: "blocked" | "warning" | "info") => ({ ruleId, severity, affected: ["X"], message: "m", evidence: "e" });

  it("assumption 규칙의 blocked → warning, 원래 심각도는 남긴다", () => {
    const d = adoptFinding("print", rules, f("assumed", "blocked"));
    expect(d).toMatchObject({ severity: "warning", originalSeverity: "blocked", assumption: true });
  });
  it("출처가 있는 규칙의 blocked는 그대로 막는다", () => {
    expect(adoptFinding("print", rules, f("sourced", "blocked"))).toMatchObject({ severity: "blocked", originalSeverity: "blocked", assumption: false });
  });
  it("warning·info는 바꾸지 않고, RULES에 없는 규칙은 출처를 모르는 것으로 본다", () => {
    expect(adoptFinding("print", rules, f("assumed", "warning")).severity).toBe("warning");
    expect(adoptFinding("print", rules, f("assumed", "info")).severity).toBe("info");
    expect(adoptFinding("print", rules, f("nope", "blocked"))).toMatchObject({ severity: "warning", assumption: true });
  });
  it("요약 개수는 낮춘 뒤의 심각도로 센다", () => {
    expect(report("print", "v", rules, [{ result: { findings: [f("assumed", "blocked"), f("sourced", "blocked")], skipped: [] } }]).summary).toEqual({ blocked: 1, warning: 1, info: 0 });
  });
  it("세 검사기의 실제 RULES로도: assumption 규칙은 어느 것도 막지 않는다", () => {
    for (const [checker, rs] of [["wiring", WIRING_RULES], ["print", PRINT_RULES], ["tolerance", TOLERANCE_RULES]] as const) {
      for (const r of rs) {
        const d = adoptFinding(checker, rs, f(r.id, "blocked"));
        expect(d.severity, `${checker}/${r.id}`).toBe(r.assumption ? "warning" : "blocked");
      }
    }
  });
});

describe("사만다 시드의 designChecks", () => {
  const dc = designChecks(samProject());

  it("배선: 막힘 없음, G7을 GND 대신 쓰는 것만 확인 필요(출처를 확인하지 못한 기준)", () => {
    expect(dc.wiring!.summary).toEqual({ blocked: 0, warning: 1, info: 0 });
    expect(dc.wiring!.findings[0]).toMatchObject({ ruleId: "ground-via-gpio", severity: "warning", assumption: true, affected: ["HX1.GND", "U1.G7", "GND(G7 대용)"] });
    expect(dc.wiring!.findings[0]!.message).toContain("U1.G7");
    expect(dc.wiring!.findings[0]!.fix).toBeTruthy();
    // 카드에 G35를 더한 뒤로는 펌웨어 LED 핀이 대조된다
    expect(dc.wiring!.findings.some((f) => f.ruleId === "firmware-wiring-mismatch")).toBe(false);
    expect(dc.wiring!.skipped.map((s) => s.ruleId).sort()).toEqual(["bridge-amp-headroom", "gpio-overcurrent", "supply-overcurrent"]);
  });

  it("프린트: 막힘 없음. 노즐·베드 크기를 지어내지 않고 건너뜀으로 둔다", () => {
    expect(dc.print!.summary.blocked).toBe(0);
    const skipped = dc.print!.skipped.map((s) => s.ruleId);
    expect(skipped).toEqual(expect.arrayContaining(["bed-size-exceeded", "wall-too-thin", "layer-height-ratio"]));
    expect(dc.print!.findings.some((f) => f.affected.includes("ped-in-body"))).toBe(false); // 받침대는 테이프 (최종 설계)
    // 작업대의 상자 STL(regionStl)은 생성 방식 때문에 늘 경고가 나와서 메시 검사를 하지 않고, 그렇다고 적는다
    expect(dc.print!.findings.some((f) => f.ruleId.startsWith("mesh-"))).toBe(false);
    // 앞쪽 띠의 핀 끼움: 치수는 없고 설계 여유 0.3mm만 있다(designClearanceMm). CAD대로 걸쇠가 없어 잡아 주는 것이 없다
    expect(dc.print!.findings.filter((f) => f.severity !== "info").map((f) => [f.ruleId, f.affected[0]])).toEqual([["fit-margin", "brow-in-body"], ["fit-retention", "brow-in-body"]]);
    expect(dc.print!.notBuilt.join("\n")).toContain("STL 파일 검사는 하지 않았어요");
    expect(dc.print!.notBuilt.join("\n")).toContain("앞쪽 띠를 몸통에 끼우는 자리");
  });

  it("공차: 자료가 적어도 부품마다 가장 빡빡한 곳을 quickFit으로 계산하고, 채워 넣은 가정을 보인다", () => {
    expect(dc.tolerance!.findings.filter((f) => f.severity !== "info")).toEqual([]); // 모두 들어가요
    const stacks = [...new Set(dc.tolerance!.findings.map((f) => f.affected[0]))].sort();
    expect(stacks).toEqual(["HX1-under-brow", "LC1-in-body-x", "U1-under-brow"]);
    const assumed = dc.tolerance!.findings.find((f) => f.affected[0] === "U1-under-brow")!.assumed!;
    expect(assumed.join(" ")).toContain("완성품 미리보기의 위치");
    expect(assumed.join(" ")).toContain("끼움 여유 0.3mm로 가정");
    expect(dc.tolerance!.notBuilt.join("\n")).toContain("플러그의 바깥 크기");
  });

  it("전체: 저장을 막는 것은 없다", () => {
    expect(dc.blocked).toBe(0);
    expect(blockingReasons(dc, ["wiring", "print", "tolerance"])).toEqual([]);
  });
});

describe("처음 설계(받침대를 보드 밑 슬롯에 끼움)", () => {
  // cc4ff63 이전: 받침대는 몸통 바닥과 보드 사이에 끼우는 slot이었다. 테이프는 없었다.
  const first = samProject((plan) => { plan.regions.find((r) => r.id === "ped")!.join = [{ to: "body", method: "slot", detail: "보드 한쪽 밑에 끼움" }]; });
  const dc = designChecks(first);

  it("프린트: 여유 0(line-to-line)과 잡아 주는 것 없음", () => {
    const clearance = dc.print!.findings.find((f) => f.ruleId === "fit-clearance");
    // fit-clearance는 이제 계산뿐이라 가정이 아니다. 틈 0은 warning (음수면 blocked, 아래)
    expect(clearance).toMatchObject({ severity: "warning", assumption: false, affected: expect.arrayContaining(["ped-in-body"]) });
    expect(clearance!.evidence).toBe("틈(설계값) 0mm");
    const retention = dc.print!.findings.find((f) => f.ruleId === "fit-retention");
    expect(retention).toMatchObject({ severity: "warning", affected: ["ped-in-body"] });
  });

  it("공차: 들어가지 않는 경우가 있다(검사기는 blocked, 출처를 확인하지 못한 기준이라 확인 필요)", () => {
    const fails = dc.tolerance!.findings.filter((f) => f.ruleId === "fit-fails" || f.ruleId === "fit-fails-sometimes");
    expect(fails.length).toBeGreaterThan(0);
    expect(fails.every((f) => f.severity === "warning" && f.assumption)).toBe(true);
    expect(fails.some((f) => f.originalSeverity === "blocked")).toBe(true);
    expect(dc.tolerance!.findings.some((f) => f.ruleId === "suggested-fix")).toBe(true);
  });

  it("공차 결과는 달그락 말(failText)로 말한다", () => {
    expect(dc.tolerance!.findings.find((f) => f.ruleId === "fit-fails")!.text).toContain("받침대가 ATOMS3 Lite 밑에 들어가지 않아요");
  });

  it("가정한 숫자 때문에 저장이 거절되지 않는다", () => {
    expect(dc.blocked).toBe(0);
    expect(() => guardDesign(first, ["print", "tolerance"], "하우징 계획")).not.toThrow();
    expect(designChecksText(dc, ["print", "tolerance"])).toContain("이렇게 고쳐요");
  });
});

describe("출처가 있는 규칙의 blocked는 저장을 막는다", () => {
  it("설계상 틈이 음수인 끼움(받침대가 0.5mm 더 높음) → 프린트 fit-clearance·공차 nominal-fails가 막는다", () => {
    const tooTall = samProject((plan) => { plan.regions.find((r) => r.id === "ped")!.join = [{ to: "body", method: "slot", detail: "끼움" }]; }, (form) => { form.shape[3]!.size = [15.5, 24, 7.3]; });
    const dc = designChecks(tooTall);
    expect(dc.print!.findings.find((f) => f.ruleId === "fit-clearance")).toMatchObject({ severity: "blocked", assumption: false });
    expect(dc.tolerance!.findings.find((f) => f.ruleId === "nominal-fails")).toMatchObject({ severity: "blocked", assumption: false });
    expect(() => guardDesign(tooTall, ["print", "tolerance"], "하우징 계획")).toThrow(/받침대/);
  });

  it("메이커스페이스 프린터(maxPrintMm)보다 큰 부위 → bed-size-exceeded로 거절", () => {
    const p = samProject();
    p.workflow!.profile.makerspaces = [{ id: "m1", name: "작은 프린터", where: "", printers: "", maxPrintMm: [60, 60, 60], url: "", note: "" }];
    const dc = designChecks(p);
    const bed = dc.print!.findings.find((f) => f.ruleId === "bed-size-exceeded");
    expect(bed).toMatchObject({ severity: "blocked", assumption: false, affected: ["body"] });
    expect(() => guardDesign(p, ["print"], "하우징 계획")).toThrow(ToolError);
    expect(() => guardDesign(p, ["print"], "하우징 계획")).toThrow(/이렇게 고쳐요/);
  });
});

describe("출처가 생긴 규칙 (print-rule-check 0.3)", () => {
  it("노즐을 알면, 정밀 목업의 0.3mm 벽은 한 겹(1.125×노즐)보다 얇아 저장을 막는다", () => {
    const p = samProject((plan) => { plan.printer = { nozzleMm: 0.4 }; });
    p.preciseMockup = { title: "t", summary: "s", parts: [{ id: "body", name: "몸통", group: "housing", basis: "design", solids: [{ shape: "hollowBox", size: [88, 58, 21], at: [0, 0, 0], wall: 0.3, floor: 2 }] }] };
    const dc = designChecks(p);
    expect(dc.print!.findings.find((f) => f.ruleId === "wall-too-thin" && f.severity === "blocked")).toMatchObject({ assumption: false });
    expect(() => guardDesign(p, ["print"], "정밀 목업")).toThrow(/정밀 목업을 저장하지 못했어요/);
  });
  it("하우징 계획의 벽(1.2mm 이상만 저장됨)은 노즐 0.4mm에서 막히지 않는다", () => {
    const dc = designChecks(samProject((plan) => { plan.printer = { nozzleMm: 0.4 }; }));
    expect(dc.print!.findings.filter((f) => f.ruleId === "wall-too-thin" && f.severity === "blocked")).toEqual([]);
  });
});

describe("배선: 검사기 profiles의 출처 있는 값", () => {
  const dc = designChecks(samProject());
  it("ATOMS3 Lite 3V3 한계(1500mA)와 HX711의 전류(데이터시트 1.5mA)를 둘 다 알아서, 전원 핀 전류를 실제로 계산한다", () => {
    // 2026-12-07: HX711 카드에 데이터시트의 동작 전류가 들어갔다. 전에는 이 값을 기다리느라 건너뛰던 검사가 이제 돈다.
    expect(findCard("hx711-module")!.typicalCurrentMa).toBe(1.5);
    expect(findCard("hx711-module")!.sourceUrls.join(" ")).toMatch(/hx711_english\.pdf/);
    expect(dc.wiring!.skipped.find((s) => s.ruleId === "rail-overcurrent")).toBeUndefined();
    expect(dc.wiring!.needs!.some((n) => n.key === "partCurrent")).toBe(false);
    // 1.5mA는 1500mA 한계 안이라 넘침 경고는 없다. 검사를 끈 것이 아니라 계산해서 통과한 것이다.
    expect(dc.wiring!.findings.some((f) => f.ruleId === "rail-overcurrent")).toBe(false);
    // 검사기에 넘어가는 부품 정보에 그 전류가 실려 있다
    expect(JSON.stringify(wiringInput(samProject().build!.blueprint).input)).toContain('"typicalMa":1.5');
  });
  it("G7 접지 경고의 근거에 추정 오프셋(약 27mV)이 들어가고, 사람 말로는 '추정'으로 보인다", () => {
    const g7 = dc.wiring!.findings.find((f) => f.ruleId === "ground-via-gpio")!;
    // 카드에 전류 값이 생겨 "칩만의 하한(≥)"이 "카드 값으로 어림(≈)"으로 바뀌었다. 경고 자체는 그대로 남는다.
    expect(g7.severity).toBe("warning");
    expect(g7.evidence).toContain("estimated offset ≈ 27 mV");
    expect(g7.evidence).toContain("× 1.5 mA");
    expect(estimateNotes(g7.evidence)).toEqual(["추정: GND가 약 27mV 떠 있을 수 있어요. 보드 자료의 대표값과 부품 카드의 전류 값으로 어림했어요. 카드의 전류에 들어 있지 않은 부하(로드셀에 흐르는 전류 등)가 있으면 더 커져요."]);
    // 전류 값이 없는 부품이면 전처럼 하한(≥)으로 말한다
    expect(estimateNotes("estimated offset ≥ 27 mV (x)")).toEqual(["추정: GND가 약 27mV 이상 떠 있을 수 있어요. 보드 자료의 대표값으로 어림한 값이고, 로드셀에 흐르는 전류는 넣지 않았어요."]);
  });
});

describe("배선: 기존 규칙과 합치기", () => {
  const bp = (over: Record<string, unknown>) => ({ title: "t", board: "UNO", supplyVoltage: 5, enclosure: { widthMm: 1, depthMm: 1, heightMm: 1, wallMm: 1 }, assumptions: [], humanChecks: [], firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, ...over }) as any;
  const uno = { ref: "U1", type: "board", valueOrModel: "UNO", reason: "", catalogId: "arduino-uno-r3" };

  it("같은 문제는 한 번만: 저항 없는 LED는 기존 LED_RESISTOR로만 보이고 계속 막는다", () => {
    const checks = circuitRuleChecks(bp({ components: [uno, { ref: "D1", type: "led", valueOrModel: "LED", reason: "", catalogId: "led-5mm" }], nets: [{ name: "O", kind: "signal", members: ["U1.13", "D1.A"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "D1.C"] }] }));
    expect(checks.filter((c) => c.id === "LED_RESISTOR")).toHaveLength(1);
    expect(checks.find((c) => c.id === "LED_RESISTOR")!.severity).toBe("blocked");
    expect(checks.some((c) => c.id === "wiring:led-no-series-resistor")).toBe(false);
  });

  it("기존 규칙에 없던 것은 wiring:으로 더한다 (I2C SDA·SCL 바뀜)", () => {
    const aht = { ref: "S1", type: "sensor", valueOrModel: "AHT20", reason: "", catalogId: "aht20-module" };
    const checks = circuitRuleChecks(bp({ components: [uno, aht], nets: [{ name: "5V", kind: "power", members: ["U1.5V", "S1.VIN"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "S1.GND"] }, { name: "A", kind: "signal", members: ["U1.A4", "S1.SCL"] }, { name: "B", kind: "signal", members: ["U1.A5", "S1.SDA"] }] }));
    expect(checks.some((c) => c.id === "wiring:i2c-sda-scl-swapped" && c.severity === "blocked" && !c.assumption)).toBe(true);
  });

  it("카드가 없는 부품의 핀을 '없는 핀'으로 막지 않는다", () => {
    const { input } = wiringInput(bp({ components: [uno, { ref: "X1", type: "sensor", valueOrModel: "모르는 센서", reason: "" }], nets: [{ name: "S", kind: "signal", members: ["U1.2", "X1.OUT"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "X1.GND"] }] }));
    const x1 = input.parts.find((p) => p.ref === "X1")!;
    expect(x1.pins.map((p) => [p.name, p.roles])).toEqual([["OUT", ["unknown"]], ["GND", ["unknown"]]]); // 역할 모름 → 검사기가 건너뜀으로
    expect(x1.label).toBe("모르는 센서");
    const checks = circuitRuleChecks(bp({ components: [uno, { ref: "X1", type: "sensor", valueOrModel: "모르는 센서", reason: "" }], nets: [{ name: "S", kind: "signal", members: ["U1.2", "X1.OUT"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "X1.GND"] }] }));
    expect(checks.some((c) => c.id === "wiring:unknown-pin")).toBe(false);
    // part-data-unknown(참고)은 문제 목록이 아니라 '확인하지 못한 것'에 들어간다
    const p = { id: "x", name: "x", build: { blueprint: bp({ components: [uno, { ref: "X1", type: "sensor", valueOrModel: "모르는 센서", reason: "" }], nets: [{ name: "S", kind: "signal", members: ["U1.2", "X1.OUT"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "X1.GND"] }] }) } } as unknown as LocalProject;
    const w = designChecks(p).wiring!;
    expect(w.findings.some((f) => f.ruleId === "part-data-unknown")).toBe(false);
    expect(w.needs!.some((n) => n.key === "partdata" && n.line.includes("모르는 센서"))).toBe(true);
  });

  it("Arduino의 analog_input 핀 번호 n은 An으로 본다 (펌웨어 생성기와 같게)", () => {
    const { input } = wiringInput(bp({ components: [uno], nets: [{ name: "GND", kind: "ground", members: ["U1.GND.1", "U1.GND.2"] }], firmware: { platform: "arduino", behavior: "", pinAssignments: [{ symbol: "S", pin: 0, role: "analog_input" }], loopSteps: [] } }));
    expect(input.firmware![0]!.pin).toBe("U1.A0");
  });
});

describe("쉬운 말", () => {
  const dc = designChecks(samProject((plan) => { plan.regions.find((r) => r.id === "ped")!.join = [{ to: "body", method: "slot", detail: "보드 한쪽 밑에 끼움" }]; }));
  const shown = [dc.wiring, dc.print, dc.tolerance].flatMap((r) => r!.findings.map((f) => `${f.text} ${f.fixText ?? ""}`));

  it("사람에게 보이는 줄에는 규칙 id·필드 이름·부위 id가 없다", () => {
    for (const line of shown) expect(line).not.toMatch(/ped-in-body|fit-clearance|fit-retention|\bbody\b|\bped\b|process\.|bedMm|nozzleMm|sizeMm/);
    expect(shown.join("\n")).toContain("받침대를 몸통에 끼우는 자리: 설계상 틈이 0이에요");
  });
  it("원래 문구와 규칙 id는 데이터에 남는다", () => {
    const f = dc.print!.findings.find((x) => x.ruleId === "fit-clearance")!;
    expect(f.message.startsWith("받침대를 몸통에 끼우는 자리")).toBe(true); // 검사기에 이름(fit.name)을 넘긴다
    expect(f.affected).toContain("ped-in-body");
  });
  it("건너뛴 검사는 '무엇을 알려 주면 무엇을 더 확인하는지'로, 같은 이유는 한 줄로 묶는다", () => {
    const lines = dc.print!.needs!.map((n) => n.line);
    expect(lines.filter((l) => l.startsWith("프린터의 노즐 굵기와 층 높이"))).toHaveLength(1);
    expect(lines.find((l) => l.startsWith("프린터의 노즐 굵기와 층 높이"))).toMatch(/알려 주시면 .*벽 두께.*를 더 확인해요/);
    expect(dc.print!.unchecked).toBe(new Set(dc.print!.skipped.map((x) => x.ruleId)).size);
    expect(dc.print!.skipped.find((x) => x.ruleId === "wall-too-thin")!.needs).toEqual(["process.nozzleMm"]); // 검사기가 준 needs로 묶는다
  });
});

describe("빠진 값을 채우면 건너뛴 검사가 줄어든다", () => {
  const before = designChecks(samProject());

  it("프린터의 노즐·층 높이·출력 크기·출력 오차 (하우징 계획 printer)", () => {
    const after = designChecks(samProject((plan) => { plan.printer = { name: "P1S", nozzleMm: 0.4, layerHeightMm: 0.2, bedMm: [256, 256, 256], printToleranceMm: 0.15 }; }));
    const ids = (d: typeof before) => d.print!.skipped.map((x) => x.ruleId);
    for (const id of ["wall-too-thin", "layer-height-ratio", "bed-size-exceeded"]) {
      expect(ids(before)).toContain(id);
      expect(ids(after)).not.toContain(id);
    }
    expect(after.print!.unchecked!).toBeLessThan(before.print!.unchecked!);
    expect(after.print!.notBuilt.join()).not.toContain("출력 오차를 몰라서");
  });

  it("메이커스페이스에 적은 프린터 값도 쓴다", () => {
    const p = samProject();
    p.workflow!.profile.makerspaces = [{ id: "m1", name: "동네 메이커스페이스", where: "", printers: "P1S", maxPrintMm: [256, 256, 256], url: "", note: "", nozzleMm: 0.4, layerHeightMm: 0.2 }];
    const after = designChecks(p);
    expect(after.print!.skipped.map((x) => x.ruleId)).not.toContain("wall-too-thin");
    expect(after.print!.unchecked!).toBeLessThan(before.print!.unchecked!);
  });

  it("설계 여유는 designClearanceMm, 프린터 출력 오차는 dimensionalErrorMm로 따로 넘긴다", () => {
    const { inputs } = printInputs(samProject());
    expect(inputs[0]!.input.fits!.find((f) => f.id === "brow-in-body")).toMatchObject({ designClearanceMm: 0.3, name: "앞쪽 띠를 몸통에 끼우는 자리" });
    expect(inputs[0]!.input.process.dimensionalErrorMm).toBeUndefined();
    expect(inputs[0]!.input.parts.every((p) => p.toleranceMm === undefined && p.dimensionalErrorMm === undefined)).toBe(true);
    const withErr = printInputs(samProject((plan) => { plan.printer = { printToleranceMm: 0.1 }; }));
    expect(withErr.inputs[0]!.input.process.dimensionalErrorMm).toBe(0.1);
    // 출력 오차를 모르면 끼움의 최악값은 건너뛰고(needs), 알면 계산한다
    expect(before.print!.skipped.some((x) => x.ruleId === "fit-clearance" && x.needs?.includes("process.dimensionalErrorMm"))).toBe(true);
    const after = designChecks(samProject((plan) => { plan.printer = { printToleranceMm: 0.1 }; }));
    expect(after.print!.skipped.some((x) => x.ruleId === "fit-clearance")).toBe(false);
  });

  it("전원의 최대 전류 (set_power_budget의 source.maxCurrentMa)", () => {
    const p = samProject();
    p.power = { source: { kind: "usb", voltage: 5, maxCurrentMa: 500 }, modes: [], regulatorEfficiency: 0.85, derating: 0.8, result: { avgCurrentMa: 0, peakCurrentMa: 0, hours: null, estimated: false, railWarnings: [] }, updatedAt: "" };
    expect(before.wiring!.skipped.map((x) => x.ruleId)).toContain("supply-overcurrent");
    const after = designChecks(p);
    expect(after.wiring!.skipped.some((x) => x.ruleId === "supply-overcurrent" && /최대 전류/.test(x.why))).toBe(false);
    expect(after.wiring!.unchecked!).toBeLessThanOrEqual(before.wiring!.unchecked!);
  });
});

describe("도구에 걸린 자리 (사만다 시드를 실제 도구로)", () => {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "forge-checkers-"));
    vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
    vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
    vi.stubEnv("SESSION_SECRET", "test-secret-for-checkers-0123456789abcdef");
    vi.stubEnv("APP_BASE_URL", "https://forge.example");
  });
  afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

  it("submit_circuit·set_housing_plan 응답에 요약과 고치는 방법, get_project에 designChecks", async () => {
    const { token } = await createUser("검사기 테스트", false);
    let n = 0;
    const tool = async (name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`http://localhost/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };
    const raw = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Call[] };
    let id = "";
    const texts: Record<string, string> = {};
    for (const call of raw.calls) {
      const r = await tool(call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id)));
      expect(r.isError, `${call.tool}: ${r.content?.[0]?.text}`).toBeFalsy();
      if (call.tool === "create_project") id = r.structuredContent!.id as string;
      // 사람이 아이디어 정리를 보고 '빌드 시작'을 누른다 (그 전에는 설계 도구가 거절된다)
      if (call.tool === "set_project_scope") expect((await pressBuildStart(token, id)).status).toBe(200);
      texts[call.tool] = r.content[0].text;
    }
    expect(texts.submit_circuit).toContain("설계 검사 (배선): 고쳐야 저장돼요 0 · 한 번 봐 주세요 1 · 확인하지 못했어요 3");
    expect(texts.submit_circuit).toContain("U1.G7");
    expect(texts.submit_circuit).toContain("이렇게 고쳐요");
    expect(texts.submit_circuit).toContain("전원(충전기·어댑터·전지)이 줄 수 있는 최대 전류");
    expect(texts.set_housing_plan).toContain("설계 검사 (3D 프린트·끼움·공차)");
    // 사람이 읽는 글(데이터 앞부분)에는 규칙 id·필드 이름이 없다. data의 designChecks에는 남는다
    expect(texts.set_housing_plan.split("\n다음:")[0]).not.toMatch(/ground-via-gpio|fit-clearance|process\.|bedMm|nozzleMm/);
    expect(texts.submit_circuit.split("\n다음:")[0]).not.toMatch(/ground-via-gpio|gpio-overcurrent|maxCurrentMa/);

    const project = (await tool("get_project", { projectId: id })).structuredContent!;
    const dc = project.designChecks;
    expect(dc.blocked).toBe(0);
    expect(dc.wiring.findings.map((f: { ruleId: string }) => f.ruleId)).toEqual(["ground-via-gpio"]); // 규칙 id는 데이터에 남는다
    expect(dc.summary).toMatch(/^고쳐야 저장돼요 0 · 한 번 봐 주세요 3 · 확인하지 못했어요 \d+$/); // 배선 1(G7) + 앞쪽 띠 핀 끼움 2
    expect(dc.print.askUser.map((a: { ask: string }) => a.ask)).toEqual(expect.arrayContaining(["프린터의 노즐 굵기와 층 높이", "프린터가 뽑을 수 있는 크기(가로·세로·높이)"]));
    expect(dc.wiring.skipped.length).toBe(3); // 2026-12-07: HX711 전류 값이 카드에 들어가 전원 핀 전류 검사가 돈다 (건너뜀 4 → 3)
    expect(dc.print.skipped.length).toBeGreaterThan(0);
    expect(dc.tolerance.notBuilt.length).toBeGreaterThan(0);
    // 회로 검사 목록에도 합쳐졌고, 막는 것은 없다
    expect(project.blockedChecks).toEqual([]);
  });
});
