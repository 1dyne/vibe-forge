import { describe, expect, it } from "vitest";
import { checkPower, computePower } from "../apps/web/lib/power";
import { mergeSafety, requiredSafety, unackedRisks } from "../apps/web/lib/safety";
import { snapshot } from "../apps/web/lib/history";
import { provisionalReasons } from "../apps/web/lib/provisional";
import { guideToKit } from "../apps/web/lib/bench/from-guide";
import type { LocalProject } from "../apps/web/lib/project-types";

// 2차 v0.1 §7 전원 · §10 기록 · §11 안전 · '바뀔 수 있어요' 스티커
const comps = [{ ref: "U1", type: "board", valueOrModel: "ESP32", reason: "", catalogId: "esp32-devkit-v1" }, { ref: "M1", type: "servo", valueOrModel: "SG90", reason: "", catalogId: "sg90-servo" }, { ref: "BAT1", type: "battery", valueOrModel: "LiPo 500mAh", reason: "", catalogId: "lipo-1s-jstph" }, { ref: "S1", type: "sensor", valueOrModel: "HC-SR04", reason: "", catalogId: "hc-sr04" }];
const base = (extra: Partial<LocalProject> = {}) => ({ id: "p", name: "끄덕이", productForm: { summary: "", answers: [], shape: [{ name: "몸", primitive: "box", size: [60, 40, 30], position: [0, 0, 0] }], features: [], internals: [], material: "", updatedAt: "" }, build: { blueprint: { components: comps, nets: [] } }, workflow: { profile: {} }, ...extra }) as unknown as LocalProject;

describe("power budget", () => {
  const input = { source: { kind: "battery" as const, capacityMah: 500, voltage: 3.7 }, modes: [{ name: "동작", dutyPct: 10, loads: [{ ref: "U1", currentMa: 100, basis: "datasheet" as const }, { ref: "M1", currentMa: 250, basis: "assumed" as const }] }, { name: "대기", dutyPct: 90, loads: [{ ref: "U1", currentMa: 20, basis: "datasheet" as const }] }], regulatorEfficiency: 0.85, derating: 0.8 };
  it("recomputes average, peak and hours on the server", () => {
    const r = computePower(input, base()).result;
    expect(r.avgCurrentMa).toBeCloseTo((0.1 * 350 + 0.9 * 20) / 0.85, 1);
    expect(r.peakCurrentMa).toBe(350);
    expect(r.hours).toBeCloseTo((500 * 0.8) / r.avgCurrentMa, 0);
    expect(r.estimated).toBe(true);
    expect(r.railWarnings.join()).toContain("모터");
  });
  it("refuses duty cycles that do not add up and unknown parts", () => {
    expect(checkPower({ ...input, modes: [{ ...input.modes[0], dutyPct: 50 }] }, base()).join()).toContain("100%");
    expect(checkPower({ ...input, modes: [{ name: "x", dutyPct: 100, loads: [{ ref: "ZZ", currentMa: 1, basis: "assumed" }] }] }, base()).join()).toContain("ZZ");
  });
});

describe("갈래마다 전류 한도", () => {
  const parts = [...comps, { ref: "U3", type: "regulator", valueOrModel: "AMS1117-3.3", reason: "", catalogId: "ams1117-3v3" }, { ref: "U4", type: "boost", valueOrModel: "MT3608", reason: "", catalogId: "mt3608-boost" }];
  const p = () => base({ build: { blueprint: { components: parts, nets: [] } } } as never);
  const budget = (rails: NonNullable<Parameters<typeof computePower>[0]["rails"]>, s1 = 20) => ({ source: { kind: "battery" as const, capacityMah: 500, voltage: 3.7 }, rails, modes: [{ name: "동작", dutyPct: 100, loads: [{ ref: "U1", currentMa: 240, basis: "datasheet" as const }, { ref: "S1", currentMa: s1, basis: "card_max" as const }, { ref: "M1", currentMa: 650, basis: "assumed" as const }] }], regulatorEfficiency: 0.85, derating: 0.8 });
  it("레귤레이터 카드의 최대 전류와 그 갈래에 물린 부품 전류 합을 견준다", () => {
    const ok = computePower(budget([{ name: "3.3V", voltage: 3.3, from: "레귤레이터", fromRef: "U3", refs: ["U1", "S1"] }]), p()).result;
    expect(ok.rails).toHaveLength(1);
    expect(ok.rails![0]).toMatchObject({ peakMa: 260, limitMa: 800, verdict: "ok" });
    const over = computePower(budget([{ name: "3.3V", voltage: 3.3, from: "레귤레이터 U3", refs: ["U1", "S1", "M1"] }]), p()).result; // fromRef 없이 from 글의 ref로 찾는다
    expect(over.rails![0]).toMatchObject({ peakMa: 910, limitMa: 800, verdict: "over" });
    expect(over.railWarnings.join(" ")).toContain("한도 800mA");
  });
  it("카드에 값이 없으면 통과가 아니라 확인하지 못함이다", () => {
    const r = computePower(budget([{ name: "5V", voltage: 5, from: "승압 모듈", fromRef: "U4", refs: ["M1"] }, { name: "어딘가", voltage: 9, from: "모르는 모듈", refs: ["S1"] }]), p()).result;
    expect(r.rails!.map((x) => x.verdict)).toEqual(["unchecked", "unchecked"]);
    expect(r.rails![0].limitMa).toBeNull();
    expect(r.rails![0].text).toContain("확인하지 못했어요(통과가 아니에요)");
    expect(r.rails![0].text).toContain("카드에 최대 전류 값이 없어요");
    expect(r.rails![1].text).toContain("fromRef");
    expect(r.railWarnings.join(" ")).toContain("확인하지 못했어요");
    expect(checkPower(budget([{ name: "5V", voltage: 5, from: "x", fromRef: "ZZ9", refs: ["M1"] }]), p()).join()).toContain("ZZ9");
  });
  it("갈래가 없는 예전 계산은 그대로다", () => {
    expect(computePower({ ...budget([]), rails: undefined }, p()).result.rails).toBeUndefined();
  });
});

describe("safety review", () => {
  it("adds required items from the parts and housing, and keeps them", () => {
    const p = base({ housing: { environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: true, childUse: true } } as never });
    const ids = requiredSafety(p).map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(["bat-protect", "bat-short", "skin-temp", "child-small", "motor-pinch"]));
    const merged = mergeSafety([{ id: "bat-protect", topic: "리튬 전지", text: "보호형 TP4056 사용", status: "ok" }, { id: "extra", topic: "기타", text: "모서리 날카로움", status: "risk" }], p);
    // 필수 항목은 서버의 글이 남고, AI의 글은 메모로 붙는다
    expect(merged.items.find((i) => i.id === "bat-protect")).toMatchObject({ status: "ok", required: true, text: "보호회로가 있는 전지나 보호형 충전 모듈을 쓴다", note: "보호형 TP4056 사용" });
    expect(merged.items.some((i) => i.id === "bat-short" && i.required)).toBe(true);
    // 사람이 확인할 것: 필수 항목 전부(AI가 ok로 적은 것도)와 위험 항목
    const left = unackedRisks({ ...p, safety: merged } as LocalProject).map((i) => i.id);
    expect(left).toEqual(expect.arrayContaining(["bat-protect", "bat-short", "skin-temp", "child-small", "motor-pinch", "extra"]));
  });
});

describe("design history and the change sticker", () => {
  it("keeps the previous value before overwriting", () => {
    const p = base({ housing: { summary: "v1" } as never });
    snapshot(p, "housing", "set_housing_plan", "전");
    expect(p.history![0]).toMatchObject({ field: "housing", tool: "set_housing_plan" });
    expect(JSON.parse(p.history![0].snapshot).summary).toBe("v1");
    snapshot(p, "power", "x", "없음");
    expect(p.history).toHaveLength(1);
  });
  it("says what may still change", () => {
    const keys = provisionalReasons(base()).map((r) => r.key);
    expect(keys).toEqual(["housing", "parts", "power"]);
    // 값이 모두 확인된 카드(아두이노 UNO R3)만 쓰면 스티커가 없다
    const done = base({ housing: {} as never, power: {} as never, build: { blueprint: { components: [{ ...comps[0], valueOrModel: "Arduino UNO R3", catalogId: "arduino-uno-r3" }], nets: [] } } as never });
    expect(provisionalReasons(done).map((r) => r.key)).toEqual([]);
    // 확인된 카드라도 못 읽은 칸이 있으면(ESP32 DevKit의 동작 전압) 그 칸만 미검증으로 보인다 (2026-12-07)
    const partial = provisionalReasons(base({ housing: {} as never, power: {} as never, build: { blueprint: { components: [comps[0]], nets: [] } } as never }));
    expect(partial.map((r) => r.key)).toEqual(["parts"]);
    expect(partial[0].detail).toContain("동작 전압");
    expect(partial[0].detail).not.toContain("부품 카드가 없어");
  });
  it("adds housing steps to the 3D bench and carries the sticker", () => {
    const p = base({
      assembly: { stage: "1", base: { name: "판", kind: "board", width: 60, height: 40 }, parts: [{ ref: "U1", label: "ESP32", x: 5, y: 5, width: 28, height: 30, catalogId: "esp32-devkit-v1" }], steps: [{ title: "놓기", action: "놓아요", place: ["U1"], wires: [], check: "-", cards: [] }], updatedAt: "" },
      housing: { summary: "", regions: [{ id: "body", name: "본체", role: "담기", shapeRefs: [0], method: "pp_sheet", why: "싸요", material: { name: "PP", thicknessMm: 0.75 }, join: [], toleranceMm: null, outputs: [], process: ["자르기"], costKRW: 1000, timeHours: 1, feasible: "yes" }], environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: ["body"], totals: { costKRW: 1000, timeHours: 1, partial: false }, risks: [], updatedAt: "" }
    });
    const kit = guideToKit(p)!;
    expect(kit.steps.at(-1)!.ops[0]).toMatchObject({ op: "enclose", refs: ["H_body_0"] });
    expect(kit.parts.find((x) => x.ref === "H_body_0")?.kind).toBe("housing_shape");
    expect(kit.provisional).toEqual(expect.arrayContaining(["부품 값 미검증", "전원 미계산"]));
  });
});
