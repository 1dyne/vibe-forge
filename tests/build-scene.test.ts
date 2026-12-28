import { describe, expect, it } from "vitest";
import { deriveBuildGuide } from "../apps/web/lib/build-guide/guide";
import { bodyForRegion, buildScene, pickRenderer, sceneKey, sceneKindOf, withInnerParts, type StepScene } from "../apps/web/lib/build-guide/scene";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import type { BenchOp } from "../apps/web/lib/bench/types";
import { bandProject, samProject } from "./build-guide-fixtures";

const opsOf = (scene: ReturnType<typeof buildScene>, s: StepScene): BenchOp[] => (s.bench == null ? [] : scene.kit!.steps[s.bench].ops);
const jumpers = (ops: BenchOp[]) => ops.filter((o): o is Extract<BenchOp, { op: "jumper" }> => o.op === "jumper");
const ends = (a: string, b: string) => [a, b].sort().join("~");

describe("만들기 단계 ↔ 3D 장면", () => {
  for (const [name, make] of [["자세 밴드", () => bandProject()], ["재고 저울", () => samProject({ withAssembly: true })], ["재고 저울(조립 안내 없음)", () => samProject()]] as const) {
    it(`잇는 단계의 장면은 그 단계가 잇는 두 핀을 그대로 잇는다 (${name})`, () => {
      const project = make();
      const steps = deriveBuildGuide(project).steps;
      const scene = buildScene(project, steps);
      expect(scene.kit).not.toBeNull();
      const wiring = steps.filter((s) => (s.kind === "wire" || s.kind === "solder") && s.connections.length);
      expect(wiring.length).toBeGreaterThan(0);
      for (const step of wiring) {
        const s = scene.steps[step.id];
        // 보드 뒷면의 전지 자리: 앞면 책상이 아니라 뒤집은 보드에 그린다
        if (step.connections.every((c) => /^BAT/.test(c.from.pin) || /^BAT/.test(c.to.pin))) { expect(s.bench).toBeNull(); expect(s.stage!.items.map((i) => i.id)).toContain("part:board-back"); continue; }
        expect(s.kind).toBe("wiring");
        expect(s.bench).not.toBeNull();
        const want = step.connections.map((c) => ends(`${c.from.ref}.${c.from.pin}`, `${c.to.ref}.${c.to.pin}`)).sort();
        const got = jumpers(opsOf(scene, s)).map((j) => ends(j.from, j.to)).sort();
        expect(got).toEqual(want);
        // 빛나는 부품은 이 선의 양 끝 부품이고, 이름표는 보드에 인쇄된 핀 이름을 그대로 쓴다
        for (const c of step.connections) {
          expect(s.focus).toEqual(expect.arrayContaining([c.from.ref, c.to.ref]));
          expect(s.pins.map((p) => p.label)).toEqual(expect.arrayContaining([c.from.label, c.to.label]));
          // 선이 달린 부품(전지·로드셀)의 끝은 선 색으로 부른다
          if (!c.from.lead) expect(s.labels.some((l) => l.lines.join(" ").includes(c.from.label))).toBe(true);
          if (!c.to.lead) expect(s.labels.some((l) => l.lines.join(" ").includes(c.to.label))).toBe(true);
        }
        expect(s.flat?.wires.filter((w) => w.fresh).length).toBe(step.connections.length);
      }
    });
  }

  it("단계를 빼거나 순서를 바꾸거나 제목을 바꿔도 같은 단계는 같은 선을 가리킨다 (번호로 맞추지 않는다)", () => {
    const project = bandProject();
    const steps = deriveBuildGuide(project).steps;
    const base = buildScene(project, steps);
    const wiring = steps.filter((s) => s.kind === "solder" && s.connections.length);
    const pick = wiring[wiring.length - 1];
    const before = jumpers(opsOf(base, base.steps[pick.id])).map((j) => ends(j.from, j.to));
    // 앞의 잇는 단계 하나를 빼고, 남은 것을 뒤집고, 제목을 바꾼다
    const changed = steps.filter((s) => s.id !== wiring[0].id).reverse().map((s) => ({ ...s, title: `바뀐 ${s.title}` }));
    const after = buildScene(project, changed);
    expect(jumpers(opsOf(after, after.steps[pick.id])).map((j) => ends(j.from, j.to))).toEqual(before);
    expect(after.steps[wiring[0].id]).toBeUndefined();
    // 책상 장면의 번호는 단계마다 하나씩이고 겹치지 않는다
    const idx = Object.values(after.steps).map((s) => s.bench).filter((n): n is number => n != null);
    expect(new Set(idx).size).toBe(idx.length);
    expect(Math.max(...idx)).toBeLessThan(after.kit!.steps.length);
  });

  it("처음 쓰는 부품은 선을 잇기 전에 자리에 놓인다", () => {
    const project = bandProject();
    const steps = deriveBuildGuide(project).steps;
    const scene = buildScene(project, steps);
    const seated = new Set<string>();
    for (const b of scene.kit!.steps) for (const op of b.ops) {
      if (op.op === "seat" || op.op === "place") seated.add(op.ref);
      if (op.op === "jumper") for (const end of [op.from, op.to]) expect(seated.has(end.split(".")[0])).toBe(true);
    }
  });

  it("꺼내 놓기는 부품을 모두 늘어놓고 이름을 단다", () => {
    const project = bandProject();
    const steps = deriveBuildGuide(project).steps;
    const scene = buildScene(project, steps);
    const s = scene.steps.prepare;
    expect(s.kind).toBe("layout");
    const refs = project.build!.blueprint.components.map((c) => c.ref);
    expect(s.focus.sort()).toEqual([...refs].sort());
    expect(s.labels.length).toBe(refs.length);
    expect(s.flat?.placed.sort()).toEqual([...refs].sort());
  });

  it("단계 종류마다 보여 주는 것이 정해져 있다", () => {
    const pin = (ref: string, p: string) => ({ ref, pin: p, label: p, partName: ref });
    const link = { from: pin("U1", "3V3"), to: pin("S1", "VCC"), color: "red", net: "3V3" };
    const step = (x: Partial<GuideStep>) => ({ kind: "wire", connections: [], parts: [], ...x }) as unknown as GuideStep;
    expect(sceneKindOf(step({ kind: "prepare", parts: [{ ref: "U1", name: "보드" }] as never }))).toBe("layout");
    expect(sceneKindOf(step({ kind: "wire", connections: [link] as never }))).toBe("wiring");
    expect(sceneKindOf(step({ kind: "solder", connections: [link] as never }))).toBe("wiring");
    expect(sceneKindOf(step({ kind: "place", parts: [{ ref: "U1", name: "보드" }] as never }))).toBe("placing");
    expect(sceneKindOf(step({ kind: "check", check: { how: "continuity", probes: [{ a: pin("U1", "3V3"), b: pin("U1", "GND") }] } as never }))).toBe("probe");
    expect(sceneKindOf(step({ kind: "check", parts: [{ ref: "U1", name: "보드" }] as never, check: { how: "power_on" } as never }))).toBe("power");
    expect(sceneKindOf(step({ kind: "housing" }))).toBe("body");
    expect(sceneKindOf(step({ kind: "close" }))).toBe("body");
    expect(sceneKindOf(step({ kind: "tryout" }), { wearable: true })).toBe("worn");
    expect(sceneKindOf(step({ kind: "tryout" }))).toBe("picture");
    expect(sceneKindOf(step({ kind: "flash" }))).toBe("picture");
    expect(sceneKindOf(step({ kind: "print_start" }))).toBe("picture");
    // 단계 자료가 덜 찼거나 모르는 부품을 가리키면 그림 한 장으로 물러난다
    expect(sceneKindOf(step({ kind: "wire" }))).toBe("picture");
    expect(sceneKindOf(step({ kind: "wire", connections: [link] as never }), { known: (r) => r !== "S1" })).toBe("picture");
    expect(sceneKindOf({ kind: "check" } as never)).toBe("picture");
    expect(sceneKindOf({ kind: "새 종류" } as never)).toBe("picture");
  });

  it("몸에 차는 물건의 써 보기는 찬 모습, 하우징 단계는 부위를 가리킨다", () => {
    const project = bandProject();
    const steps = deriveBuildGuide(project).steps;
    const scene = buildScene(project, steps);
    expect(scene.wearable).toBe(true);
    expect(scene.steps.tryout.kind).toBe("worn");
    const housing = steps.filter((s) => s.kind === "housing" || s.kind === "close");
    for (const h of housing) expect(scene.steps[h.id].kind).toBe("body");
  });

  it("그릴 방법: 3D → 같은 강조의 평면 그림 → 그림 한 장. 빈 자리는 없다", () => {
    const wiring: Pick<StepScene, "kind" | "bench" | "flat"> = { kind: "wiring", bench: 2, flat: { placed: [], fresh: [], wires: [], activePins: [] } };
    expect(pickRenderer(wiring, { webgl: true, hasKit: true, hasShape: false })).toBe("bench");
    expect(pickRenderer(wiring, { webgl: false, hasKit: true, hasShape: false })).toBe("flat");
    expect(pickRenderer(wiring, { webgl: true, hasKit: false, hasShape: false })).toBe("flat");
    expect(pickRenderer({ kind: "wiring", bench: null, flat: null }, { webgl: true, hasKit: true, hasShape: true })).toBe("picture");
    expect(pickRenderer({ kind: "body", bench: null, flat: null }, { webgl: true, hasKit: true, hasShape: true })).toBe("body");
    expect(pickRenderer({ kind: "body", bench: null, flat: null }, { webgl: false, hasKit: true, hasShape: true })).toBe("picture");
    expect(pickRenderer({ kind: "worn", bench: null, flat: null }, { webgl: true, hasKit: false, hasShape: false })).toBe("picture");
    expect(pickRenderer({ kind: "picture", bench: null, flat: null }, { webgl: true, hasKit: true, hasShape: true })).toBe("picture");
    expect(pickRenderer(null, { webgl: true, hasKit: true, hasShape: true })).toBe("picture");
  });

  it("모델이 없는 부품도 실제 크기의 상자로 놓인다", () => {
    const project = samProject();
    const b = project.build!.blueprint;
    b.components.push({ ref: "X9", type: "sensor", valueOrModel: "처음 보는 센서", reason: "", connection: "breadboard" } as never);
    b.nets.find((n) => n.kind === "ground")!.members.push("X9.GND");
    project.productForm = { ...(project.productForm ?? {}), internals: [...(project.productForm?.internals ?? []), { ref: "X9", label: "처음 보는 센서", size: [31, 17, 5], position: [0, 0, 0] }] } as never;
    const scene = buildScene(project, deriveBuildGuide(project).steps);
    const part = scene.board!.parts.find((p) => p.ref === "X9")!;
    expect([part.width, part.height]).toEqual([31, 17]);
    const bench = scene.kit!.parts.find((p) => p.ref === "X9")!;
    expect(bench.label).toBeTruthy();
    expect([bench.spec?.foot?.w, bench.spec?.foot?.h]).toEqual([31, 17]);
  });

  it("설계가 비었으면 장면 없이 그림 한 장으로 간다", () => {
    const project = samProject();
    const steps = deriveBuildGuide(project).steps;
    const empty = buildScene({ ...project, build: undefined } as never, steps);
    expect(empty.kit).toBeNull();
    expect(sceneKey(empty)).toBe("none");
    // 회로가 없어도 하우징 부위는 있다: 몸체 단계는 부위 장면으로, 나머지는 그림 한 장으로
    for (const s of Object.values(empty.steps)) expect(pickRenderer(s, { webgl: true, hasKit: false, hasShape: false })).toMatch(s.kind === "body" && s.stage ? /computer/ : /picture|flat/);
  });

  it("같은 설계와 같은 단계면 3D를 다시 짓지 않는다", () => {
    const project = bandProject();
    const steps = deriveBuildGuide(project).steps;
    expect(sceneKey(buildScene(project, steps))).toBe(sceneKey(buildScene(project, steps.map((s) => ({ ...s, title: s.title + "!" })))));
  });

  it("하우징 부위에 맞는 몸체를 고르고, 못 찾으면 전체를 보여 준다", () => {
    const bodies = [{ id: "b1", name: "몸통" }, { id: "b2", name: "뚜껑" }];
    expect(bodyForRegion(bodies, { id: "r1", name: "뚜껑" })).toEqual(["b2"]);
    expect(bodyForRegion(bodies, { id: "b1", name: "아무거나" })).toEqual(["b1"]);
    expect(bodyForRegion(bodies, { id: "r", name: "앞 뚜껑" })).toEqual(["b2"]);
    expect(bodyForRegion(bodies, { id: "r", name: "받침대" })).toEqual([]);
    expect(bodyForRegion([{ id: "only", name: "몸" }], { id: "r", name: "받침대" })).toEqual(["only"]);
    expect(bodyForRegion(bodies, null)).toEqual([]);
  });

  it("외형 기록에 부품 자리가 없으면 회로의 부품을 속이 있는 몸체에 실제 크기로 넣어 보인다", () => {
    const project = bandProject();
    const scene = buildScene(project, deriveBuildGuide(project).steps);
    expect(scene.inner.map((p) => p.ref).sort()).toEqual(project.build!.blueprint.components.map((c) => c.ref).sort());
    for (const p of scene.inner) expect(p.size.every((v) => v > 0)).toBe(true);
    const shell = (size: [number, number, number]) => ({ kind: "box", size, wall: 2, floor: 2 });
    const record = { bodies: [{ id: "lid", shell: shell([90, 60, 3]), items: [] as unknown[] }, { id: "main", shell: shell([90, 60, 25]), items: [] as unknown[] }] };
    const filled = withInnerParts(record, scene.inner);
    expect(filled.bodies[0].items).toHaveLength(0);
    const items = filled.bodies[1].items as Array<{ id: string; size: number[]; at: number[]; ref: string }>;
    expect(items.map((i) => i.ref).sort()).toEqual(scene.inner.map((p) => p.ref).sort());
    for (const item of items) { expect(item.size).toEqual(scene.inner.find((p) => p.ref === item.ref)!.size); expect(Math.abs(item.at[1])).toBeLessThanOrEqual(30); }
    // 정밀 목업처럼 이미 자리가 적혀 있으면 건드리지 않는다
    const precise = { bodies: [{ id: "main", shell: shell([90, 60, 25]), items: [{ id: "x" }] as unknown[] }] };
    expect(withInnerParts(precise, scene.inner)).toBe(precise);
    expect(withInnerParts(record, [])).toBe(record);
  });
});
