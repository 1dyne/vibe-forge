// 이미 납땜된 실물과 기록의 핀이 다를 때: 기록만 고치고, 붙어 있는 선을 떼거나 다시 이으라고 하지 않는다.
import { describe, expect, it } from "vitest";
import { applyProposal, computeImpact, createProposal } from "../apps/web/lib/revision";
import { asWiredPins, carryDiff, recordFix, replacedPins } from "../apps/web/lib/carry-over";
import type { BuildResult, LocalProject } from "../apps/web/lib/project-types";

const part = (ref: string, type: string, valueOrModel: string) => ({ ref, type, valueOrModel, reason: "", connection: "solder" });
const net = (name: string, ...members: string[]) => ({ name, kind: "signal", members });
const make = (components: unknown[], nets: unknown[]) => ({ blueprint: { title: "등", board: "보드", supplyVoltage: 3.3, components, nets }, firmware: "", artifacts: [], checks: [] }) as unknown as BuildResult;
const parts = [part("U1", "board", "보드 A"), part("S1", "sensor", "색 센서"), part("D1", "display", "화면"), part("LED1", "actuator", "LED 줄")];
const before = make([...parts, part("R1", "passive", "330Ω")], [
  net("SDA", "U1.26", "S1.SDA", "D1.SDA"), net("SCL", "U1.27", "S1.SCL", "D1.SCL"), net("LED_MCU", "U1.3", "R1.1"), net("LED", "R1.2", "LED1.DIN"), net("5V", "U1.VBUS", "LED1.5V"), net("GND", "U1.GND", "S1.GND", "LED1.GND")]);
const after = make([...parts, part("SW1", "input", "스위치")], [
  net("SDA", "U1.30", "S1.SDA", "D1.SDA"), net("SCL", "U1.29", "S1.SCL", "D1.SCL"), net("LED", "U1.13", "LED1.DIN"), net("VBAT", "U1.VBAT", "LED1.5V"), net("GND", "U1.GND", "S1.GND", "LED1.GND", "S1.LED", "SW1.2"), net("LID", "U1.6", "SW1.1")]);
const TOLD = ["U1.30", "U1.29", "U1.13"];
const project = (over = {}) => ({ build: before, tasks: [], ...over }) as unknown as LocalProject;

describe("기록만 틀렸던 핀", () => {
  it("이미 붙어 있다고 알려 준 자리는 떼지도 다시 잇지도 않고, 정말 바뀌는 선만 남는다", () => {
    const impact = computeImpact(project(), { build: after }, TOLD);
    expect([...impact.wiring].sort()).toEqual([
      "떼기: U1.VBUS (5V 선)", "새로 잇기: S1.LED → GND 선", "새로 잇기: SW1.1 → LID 선", "새로 잇기: SW1.2 → GND 선", "새로 잇기: U1.6 → LID 선", "새로 잇기: U1.VBAT → VBAT 선", "옮기기: LED1.5V을(를) 5V 선에서 VBAT 선으로"].sort());
    expect(impact.keptPins!.sort()).toEqual([...TOLD].sort());
    expect(impact.parts.removed).toEqual([]);
    expect(impact.changes.join(" ")).toContain("R1 330Ω은(는) 실물에 없어서 기록에서만 빼요");
    expect(impact.redo.find((t) => t.title === "선 다시 잇기")!.plain).not.toMatch(/U1\.(26|27|3|30|29|13) /);
  });
  it("알려 주지 않으면 예전처럼 옮기는 일로 센다", () => {
    const text = computeImpact(project(), { build: after }, []).wiring.join(" ");
    for (const pin of ["떼기: U1.26", "새로 잇기: U1.30", "떼기: R1.1"]) expect(text).toContain(pin);
  });
  it("같은 부품을 부르는 말(type)이 달라도 같은 부품으로 본다", () => {
    const words = JSON.parse(JSON.stringify(before)) as BuildResult; words.blueprint.components[0].type = "mcu"; words.blueprint.components[4].type = "resistor";
    const impact = computeImpact(project({ build: words }), { build: after }, TOLD);
    expect(impact.keptPins!.sort()).toEqual([...TOLD].sort());
    expect(impact.wiring.join(" ")).not.toContain("U1.26");
    const same = JSON.parse(JSON.stringify(before)) as BuildResult;
    expect(computeImpact(project({ build: words }), { build: same }).parts.swapped).toEqual([]);
  });
  it("새로 다는 부품은 이미 붙어 있다고 적어도 받지 않는다", () => {
    expect([...recordFix(before.blueprint, after.blueprint, ["SW1.1", "SW1.2"]).kept]).toEqual([]);
  });
  it("한쪽만 알려 준 선은 다른 쪽이 옮겨지는 한 옛 자리를 떼는 일로 남긴다", () => {
    expect(computeImpact(project(), { build: after }, ["U1.VBAT"]).wiring).toContain("떼기: U1.VBUS (5V 선)");
  });
  it("보드의 핀 번호만 바뀐 자리를 짚어 낸다", () => {
    expect(replacedPins(before.blueprint, after.blueprint, (c) => c.ref === "U1").sort()).toEqual([...TOLD].sort());
  });
  it("승인한 뒤 다음 버전의 바뀐 곳에도 나오지 않고, 나중에 정말 옮기면 다시 나온다", () => {
    const p = project({ release: { current: 2, status: "building", history: [{ version: 1, design: JSON.stringify({ blueprint: before.blueprint }) }] } });
    const run = (build: BuildResult, asWired: string[], id: string) => { p.revision = createProposal(p, { title: id, reason: "실물", by: "chief", changes: { build }, asWired }, id, "2026-01-01").state; applyProposal(p, id, "2026-01-01", () => id); };
    run(after, TOLD, "a");
    const diff = carryDiff(p)!;
    expect([...diff.changedPins].filter((x) => /U1\.(26|27|3|30|29|13)$|^R1/.test(x))).toEqual([]);
    expect(diff.removed).toEqual([]);
    const moved = JSON.parse(JSON.stringify(after)) as BuildResult; moved.blueprint.nets[0].members[0] = "U1.31";
    run(moved, [], "b");
    expect(asWiredPins(p).has("U1.30")).toBe(false);
    expect(carryDiff(p)!.changedPins.has("U1.31")).toBe(true);
  });
});
