import { describe, expect, it } from "vitest";
import { demoBase, demoBuild, demoProfile, demoWorkflow } from "../apps/web/lib/build-guide/demo";
import { deriveBuildGuide } from "../apps/web/lib/build-guide";
import { rawPinTitle, stepProblems } from "../apps/web/lib/build-guide/steps";
import type { CircuitComponent, CircuitNet, LocalProject } from "../apps/web/lib/project-types";
import { pendingSafety, pinchRefs, requiredSafety, safetyGroups } from "../apps/web/lib/safety";

// 바깥 테스터가 본 것(아래팔 재활 밴드): 단계 이름이 "BAT- 잇기", "2 잇기", "A 납땜"이었고,
// 2단계가 브레드보드로 할 수 없는 일("XIAO BAT-와 XIAO GND 잇기")이었다. 진동 모터에 끼임 주의가 붙었다.
const components: CircuitComponent[] = [
  { ref: "U1", type: "board", valueOrModel: "Seeed Studio XIAO nRF52840 Sense", reason: "", catalogId: "xiao-nrf52840-sense", connection: "breadboard" },
  { ref: "IMU2", type: "sensor", valueOrModel: "LSM6DSO 6축 IMU (Qwiic)", reason: "", catalogId: "lsm6dso-qwiic", connection: "qwiic" },
  { ref: "HAP1", type: "actuator", valueOrModel: "DRV2605L 햅틱 드라이버", reason: "", catalogId: "drv2605l-haptic", connection: "breadboard" },
  { ref: "M1", type: "actuator", valueOrModel: "코인형 진동 모터 10mm", reason: "", catalogId: "vibration-motor-coin-10mm", connection: "solder" },
  { ref: "BAT1", type: "power", valueOrModel: "리튬폴리머 3.7V 400mAh", reason: "", catalogId: "lipo-1s-jstph", connection: "solder" }
];
const nets: CircuitNet[] = [
  { name: "GND", kind: "ground", members: ["U1.GND", "U1.BAT-", "IMU2.GND", "HAP1.GND", "BAT1.-"] },
  { name: "3V3", kind: "power", members: ["U1.3V3", "IMU2.3V3", "HAP1.VDD", "HAP1.EN"] },
  { name: "SDA", kind: "signal", members: ["U1.D4", "IMU2.SDA", "HAP1.SDA"] },
  { name: "SCL", kind: "signal", members: ["U1.D5", "IMU2.SCL", "HAP1.SCL"] },
  { name: "VBAT", kind: "power", members: ["U1.BAT", "BAT1.+"] },
  { name: "MOTOR_A", kind: "signal", members: ["HAP1.OUT+", "M1.+"] },
  { name: "MOTOR_B", kind: "signal", members: ["HAP1.OUT-", "M1.-"] }
];
const rehabBand = (over: Partial<LocalProject> = {}): LocalProject => demoBase({ name: "재활 밴드", idea: "손목 재활 운동을 할 때 팔에 차는 밴드", build: demoBuild("xiao-nrf52840-sense", components, nets, "조금만 움직이면 진동으로 알려요."), workflow: demoWorkflow(demoProfile()), ...over });

describe("만들기 가이드: 쉬운 제목과 할 수 있는 단계", () => {
  const guide = deriveBuildGuide(rehabBand());
  const wiring = guide.steps.filter((s) => s.kind === "wire" || s.kind === "solder" || (s.kind === "place" && s.connections.length));

  it("제목은 핀·갈래 이름이 아니라 부품과 선으로 쓴다", () => {
    expect(wiring.length).toBeGreaterThan(4);
    for (const s of wiring) expect(rawPinTitle(s.title), `${s.id}: ${s.title}`).toBe(false);
    const titles = wiring.map((s) => s.title);
    for (const bad of ["BAT- 잇기", "VDD 잇기", "EN 잇기", "2 잇기", "1 잇기", "A 납땜", "COM 납땜", "-극 납땜"]) expect(titles).not.toContain(bad);
    expect(titles).toEqual(expect.arrayContaining(["진동 드라이버 빨간선 잇기", "진동 드라이버 검은선 잇기", "움직임 센서 케이블 잇기"]));
    expect(titles.some((t) => /^전지 .*납땜$/.test(t))).toBe(true);
    expect(titles.some((t) => /^진동 모터 .*납땜$/.test(t))).toBe(true);
  });

  it("카메라나 무선이 있는 설계에만 그 확인 단계가 들어간다", () => {
    expect(guide.steps.map((s) => s.id)).not.toContain("check:camera");
    expect(guide.steps.map((s) => s.id)).not.toContain("check:wireless");
    const cam = deriveBuildGuide(rehabBand({ swInterface: { transport: "ble", format: "json", at: "2026-12-25T00:00:00Z" }, build: demoBuild("xiao-nrf52840-sense", [...components, { ref: "CAM1", type: "camera", valueOrModel: "OV2640 카메라 모듈", reason: "사진", quantity: 1 }], nets, "사진을 찍어요") }));
    const ids = cam.steps.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["flash", "check:camera", "check:wireless", "check:together"]));
    expect(ids.indexOf("check:camera")).toBeGreaterThan(ids.indexOf("flash"));
    expect(cam.steps.find((s) => s.id === "check:camera")!.title).toBe("카메라 첫 사진");
  });

  it("같은 부품의 두 핀을 잇는 단계는 없다 (보드의 BAT-와 GND는 보드 안에서 이어져 있다)", () => {
    for (const s of guide.steps) for (const c of s.connections) if (s.kind !== "check") expect(c.from.ref, `${s.id}: ${s.action}`).not.toBe(c.to.ref);
    expect(guide.steps.some((s) => /BAT-.*GND|GND.*BAT-/.test(s.action) && s.kind === "wire")).toBe(false);
  });

  it("납땜 자리(전지 패드)는 꽂는 단계가 아니라 납땜 단계다", () => {
    const pad = guide.steps.filter((s) => s.kind !== "check" && s.connections.some((c) => c.from.pad || c.to.pad));
    expect(pad.length).toBeGreaterThan(0);
    for (const s of pad) { expect(s.kind).toBe("solder"); expect(s.tools).toContain("인두"); }
  });

  it("남아 있으면 안 되는 단계가 없다 (서버의 마지막 검사)", () => {
    expect(stepProblems(guide.steps)).toEqual([]);
    expect(rawPinTitle("BAT- 잇기")).toBe(true);
    expect(rawPinTitle("2OE 납땜")).toBe(true);
    expect(rawPinTitle("K 납땜")).toBe(true);
    expect(rawPinTitle("진동 모터 빨간선 납땜")).toBe(false);
    expect(rawPinTitle("꺼내 놓기")).toBe(false);
  });

  it("설계도가 브레드보드로 정했으면 납땜으로 적힌 모듈도 꽂아서 잇는다 (패드와 부품에서 나온 선은 납땜 그대로)", () => {
    const soldered = components.map((c) => c.ref === "HAP1" ? { ...c, connection: "solder" as const } : c);
    const p = rehabBand({ build: demoBuild("xiao-nrf52840-sense", soldered, nets, "") });
    const before = deriveBuildGuide(p).steps.filter((s) => s.id.includes("HAP1") && s.id.includes("U1"));
    expect(before.every((s) => s.kind === "solder")).toBe(true);
    const planned = { ...p, buildPlan: { connection: { method: "breadboard", why: "" } } as LocalProject["buildPlan"] };
    const after = deriveBuildGuide(planned).steps.filter((s) => s.id.includes("HAP1") && s.id.includes("U1"));
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((s) => s.kind === "wire")).toBe(true);
    expect(stepProblems(deriveBuildGuide(planned).steps)).toEqual([]);
  });
});

describe("안전 확인: 끼임 주의와 묶음", () => {
  it("진동 모터와 진동 드라이버에는 끼임 주의를 붙이지 않는다", () => {
    const p = rehabBand();
    expect(pinchRefs(p)).toEqual([]);
    expect(requiredSafety(p).map((i) => i.id)).not.toContain("motor-pinch");
  });
  it("돌거나 미는 것에는 붙이고, 부품은 기호가 아니라 이름으로 적는다", () => {
    const p = rehabBand({ build: demoBuild("xiao-nrf52840-sense", [...components, { ref: "SV1", type: "servo", valueOrModel: "SG90 서보", reason: "" }], nets, "") });
    expect(pinchRefs(p)).toEqual(["SV1"]);
    const item = requiredSafety(p).find((i) => i.id === "motor-pinch")!;
    expect(item.text).toContain("SG90 서보");
    expect(item.text).not.toMatch(/SV1|HAP1|M1/);
  });
  it("한 번에 세 개까지, 같은 주제끼리 묶는다", () => {
    const items = pendingSafety(rehabBand());
    expect(items.length).toBeGreaterThan(3);
    const groups = safetyGroups(items);
    for (const g of groups) { expect(g.items.length).toBeLessThanOrEqual(3); expect(new Set(g.items.map((i) => i.topic)).size).toBe(1); }
    expect(groups.flatMap((g) => g.items.map((i) => i.id)).sort()).toEqual(items.map((i) => i.id).sort());
  });
});
