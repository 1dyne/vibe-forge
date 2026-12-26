// 만들기 화면의 단계마다 3D 그림: 그 단계의 부품이 놓이고, 이번에 잇는 선이 그려지고, 몸체 단계에서는 그 부위가 씌워진다. 빈 상자는 없다.
import { describe, expect, it } from "vitest";
import { generateSteps } from "../apps/web/lib/build-guide/steps";
import { buildKit, highlightOf, spreadOut } from "../apps/web/lib/bench/from-build";
import { stepFocus } from "../apps/web/lib/bench/focus";
import type { LocalProject } from "../apps/web/lib/project-types";

const region = (id: string, name: string, shapeRefs: number[], join: Array<{ to: string; method: string; detail?: string }>) => ({ id, name, role: "", shapeRefs, method: "pp_sheet", why: "", material: { name: "PP 시트", thicknessMm: 0.5 }, join, outputs: [] });
const lamp = () => ({
  id: "p1", name: "무드등",
  build: { blueprint: { supplyVoltage: 5,
    components: [{ ref: "U1", type: "board", valueOrModel: "M5Stack ATOMS3 Lite", reason: "두뇌", connection: "grove", catalogId: "m5stack-atoms3-lite" }, { ref: "LED1", type: "indicator", valueOrModel: "LED 매트릭스", reason: "빛", connection: "grove", catalogId: "neopixel-matrix-8x8" }],
    nets: [{ name: "5V", kind: "power", members: ["U1.5V", "LED1.5V"] }, { name: "GND", kind: "ground", members: ["U1.GND", "LED1.GND"] }, { name: "DIN", kind: "signal", members: ["U1.G2", "LED1.DIN"] }] }, checks: [] },
  productForm: { summary: "", answers: [], features: [], internals: [], material: "", shape: [{ name: "받침", primitive: "box", size: [90, 90, 28], position: [0, 0, 0] }, { name: "갓", primitive: "cylinder", size: [84, 84, 130], position: [0, 0, 28] }] },
  assembly: { stage: "v1", base: { name: "바닥", kind: "board", width: 90, height: 90 }, updatedAt: "",
    parts: [{ ref: "U1", label: "ATOMS3", x: 6, y: 33, width: 24, height: 24, catalogId: "m5stack-atoms3-lite" }, { ref: "LED1", label: "LED 판", x: 9, y: 9, width: 71, height: 71, catalogId: "neopixel-matrix-8x8", lift: 22 }],
    steps: [
      { title: "LED 판 잇기", action: "보드와 LED 판을 케이블로 이어요.", place: ["U1", "LED1"], wires: [{ from: "U1.5V", to: "LED1.5V", color: "red" }, { from: "U1.GND", to: "LED1.GND", color: "black" }, { from: "U1.G2", to: "LED1.DIN", color: "yellow" }], check: "딸깍 들어가요.", cards: [] },
      { title: "받침 접기", action: "받침 시트를 접어 상자를 만들어요.", place: [], wires: [], check: "모서리가 안 벌어져요.", cards: [], actions: [{ kind: "join", target: "holder", method: "slot", tools: [], consumables: [] }] },
      { title: "갓 씌우기", action: "갓을 말아 받침 윗면의 홈에 끼워요.", place: [], wires: [], check: "고르게 빛나요.", cards: [], actions: [{ kind: "close", target: "shade", onto: "holder", method: "slot", tools: [], consumables: [] }] }
    ] },
  housing: { summary: "", environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: ["holder", "shade"], totals: { costKRW: null, timeHours: null, partial: true },
    regions: [region("holder", "받침", [0], [{ to: "internal", method: "tape" }]), region("shade", "갓", [1], [{ to: "holder", method: "slot" }])] },
  workflow: { profile: { tools: [], toolsConfirmed: true } }
}) as unknown as LocalProject;

describe("만들기 단계의 3D 그림", () => {
  const project = lamp();
  const { steps } = generateSteps(project, [], "none");
  const bench = buildKit(project, steps)!;
  const at = (title: string) => { const s = steps.find((x) => x.title === title)!; return { step: s, bench: bench.kit.steps[bench.index[s.id]], i: bench.index[s.id] }; };

  it("단계마다 3D 단계가 하나씩 있고, 책상이 빈 단계(꺼내 놓기)만 2D 그림으로 남는다", () => {
    expect(bench.kit.steps).toHaveLength(steps.length);
    expect(steps.filter((s) => bench.index[s.id] == null).map((s) => s.kind)).toEqual(["prepare"]);
    for (const s of bench.kit.steps) expect(s.ops.length).toBeGreaterThan(0);
  });
  it("케이블을 잇는 단계에서 두 부품이 놓이고 선 세 가닥이 그려지며, 카메라는 두 부품을 통째로 본다", () => {
    const wire = steps.find((s) => s.connections.length === 3 && s.kind !== "check")!;
    const b = bench.kit.steps[bench.index[wire.id]];
    expect(b.ops.filter((o) => o.op === "jumper")).toHaveLength(3);
    const seatedBefore = bench.kit.steps.slice(0, bench.index[wire.id] + 1).flatMap((s) => s.ops).filter((o) => o.op === "seat").map((o) => (o as { ref: string }).ref);
    expect(seatedBefore.sort()).toEqual(["LED1", "U1"]);
    expect(stepFocus(bench.kit, bench.index[wire.id]).parts.sort()).toEqual(["LED1", "U1"]);
    expect(highlightOf(wire).sort()).toEqual(["LED1", "U1"]);
  });
  it("몸체 단계는 그 부위를 씌운다: 받침 단계에는 받침, 갓 단계에는 갓(글에 받침이 나와도)", () => {
    const enclosed = (title: string) => at(title).bench.ops.flatMap((o) => (o.op === "enclose" ? o.refs : []));
    expect(enclosed("받침 접기")).toEqual(["H_holder_0"]);
    expect(enclosed("갓 씌우기")).toEqual(["H_shade_1"]);
    expect(stepFocus(bench.kit, at("갓 씌우기").i).parts).toContain("H_shade_1");
  });
  it("같은 선·같은 부위를 두 번 그리지 않고, 써 보기에는 완성품 전체가 보인다", () => {
    const ops = bench.kit.steps.flatMap((s) => s.ops);
    const jumpers = ops.filter((o) => o.op === "jumper").map((o) => `${(o as { from: string }).from}>${(o as { to: string }).to}`);
    expect(new Set(jumpers).size).toBe(jumpers.length);
    const shapes = ops.flatMap((o) => (o.op === "enclose" ? o.refs : []));
    expect(shapes.sort()).toEqual(["H_holder_0", "H_shade_1"]);
    expect(stepFocus(bench.kit, at("써 보기").i).parts).toEqual(expect.arrayContaining(["H_holder_0", "H_shade_1", "U1", "LED1"]));
  });
  it("완성품 안에서 겹쳐 있는 자리표는 책상 위에 나란히 편다(아래 부품과 케이블이 가려지지 않게)", () => {
    const flat = spreadOut(project.assembly!);
    const [a, b] = flat.parts;
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x).toBe(true);
    expect(flat.parts.every((p) => p.lift == null)).toBe(true);
    const apart = { ...project.assembly!, parts: [{ ...project.assembly!.parts[0], x: 0 }, { ...project.assembly!.parts[1], x: 40, y: 0 }] };
    expect(spreadOut(apart)).toBe(apart);
  });
  it("조립 가이드가 없어도 회로의 부품을 나란히 놓아 그린다. 회로도 몸체도 없으면 그리지 않는다", () => {
    const bare = lamp(); delete (bare as { assembly?: unknown }).assembly;
    const made = generateSteps(bare, [], "none").steps;
    const k = buildKit(bare, made)!;
    expect(k.kit.parts.filter((p) => p.kind === "module").map((p) => p.ref).sort()).toEqual(["LED1", "U1"]);
    expect(buildKit({ id: "x", name: "x" } as LocalProject, made)).toBeNull();
  });
});
