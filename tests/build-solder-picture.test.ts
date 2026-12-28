// 납땜 단계의 책상 그림: 선 끝이 글에 적은 그 핀이다. 자리를 모르는 핀이 한 점에 모이거나, 회로의 차례로 놓여 옆 핀과 뒤바뀌지 않는다.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deriveBuildGuide } from "../apps/web/lib/build-guide";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import type { LocalProject } from "../apps/web/lib/project-types";
import { samProject } from "./build-guide-fixtures";

/** 카드에 핀 자리(xMm)가 없는 모듈. 회로의 차례는 SD가 먼저지만 카드에는 VDD·GND·SCK·WS·SD·L/R 차례로 적혀 있다 */
function project(withGuide: boolean): LocalProject {
  const p = structuredClone(samProject()) as LocalProject;
  p.build!.blueprint.components = [{ ref: "U1", type: "board", valueOrModel: "XIAO ESP32C3", catalogId: "xiao-esp32c3" }, { ref: "MIC1", type: "audio", valueOrModel: "INMP441 마이크", catalogId: "inmp441-i2s-mic" }] as never;
  p.build!.blueprint.nets = [["3V3", "power", "U1.3V3", "MIC1.VDD"], ["GND", "ground", "U1.GND", "MIC1.GND"], ["SD", "signal", "U1.D4", "MIC1.SD"], ["WS", "signal", "U1.D5", "MIC1.WS"], ["SCK", "signal", "U1.D3", "MIC1.SCK"]].map(([name, kind, ...members]) => ({ name, kind, members })) as never;
  p.housing = undefined; p.productForm = undefined;
  p.assembly = withGuide ? { base: { kind: "breadboard", name: "브레드보드", width: 83, height: 55 }, parts: [{ ref: "U1", catalogId: "xiao-esp32c3", label: "XIAO", x: 5, y: 20, width: 21, height: 17.8 }, { ref: "MIC1", catalogId: "inmp441-i2s-mic", label: "센서", x: 45, y: 20, width: 21, height: 16 }], steps: [], warnings: [], updatedAt: "2026-01-01T00:00:00.000Z" } as never : undefined;
  return p;
}
describe.each([["조립 가이드의 자리", true], ["나란히 놓은 자리", false]])("납땜 그림: %s", (_n, withGuide) => {
  const p = project(withGuide as boolean), steps = deriveBuildGuide(p).steps, scene = buildScene(p, steps);
  const wired = steps.filter((s) => s.connections.length && !scene.steps[s.id].stage), kit = scene.kit!, pinsOf = (ref: string) => kit.parts.find((q) => q.ref === ref)!;

  it("잇는 핀마다 제 자리가 있다", () => {
    expect(wired.length).toBeGreaterThan(3);
    for (const s of wired) for (const c of s.connections) for (const e of [c.from, c.to]) expect([e.ref, e.pin, pinsOf(e.ref).spec!.pinXY!.some((x) => x.name === e.pin)]).toEqual([e.ref, e.pin, true]);
    const spots = pinsOf("MIC1").spec!.pinXY!.map((x) => `${x.x.toFixed(1)},${x.y.toFixed(1)}`);
    expect(new Set(spots).size).toBe(spots.length); expect(spots.length).toBeGreaterThanOrEqual(5);
  });
  it("그리는 선의 끝이 글의 핀이다", () => {
    for (const s of wired) { const ops = JSON.stringify(kit.steps[scene.steps[s.id].bench!].ops); for (const c of s.connections) for (const e of [c.from, c.to]) { expect(ops).toContain(`${e.ref}.${e.pin}`); expect(s.action).toContain(`'${e.label}'`); } }
  });
  it("모듈의 핀은 카드에 적힌 차례다(회로에 적은 차례가 아니다)", () => {
    const x = (n: string) => pinsOf("MIC1").spec!.pinXY!.find((q) => q.name === n)!.x;
    expect([x("VDD"), x("GND"), x("SCK"), x("WS"), x("SD")]).toEqual([x("VDD"), x("GND"), x("SCK"), x("WS"), x("SD")].sort((a, b) => a - b));
  });
  it("자리를 모르는 부품만 '글자로 찾아요'라고 적는다", () => {
    for (const s of wired) { const refs = s.connections.flatMap((c) => [c.from, c.to]), names = scene.steps[s.id].approx ?? []; expect([s.id, names]).toEqual([s.id, [...new Set(refs.filter((e) => e.ref === "MIC1").map((e) => e.partName))]]); }
  });
});
