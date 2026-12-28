import { describe, expect, it } from "vitest";
import { askText, cutText, deriveBuildGuide, ensureBuildGuide, stepTalks, talksFor, viewBuildGuide, withCuts } from "../apps/web/lib/build-guide";
import { demoBandProject } from "../apps/web/lib/build-guide/demo";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import type { LocalProject } from "../apps/web/lib/project-types";

const T0 = "2026-12-25T00:00:00.000Z";
/** 보드와 센서를 한 상자 안에 나란히 둔다. gap: 두 부품 가운데 사이의 거리(mm) */
function placed(gap: number, rotation?: number): LocalProject {
  const p = demoBandProject(), x = gap / 2;
  p.productForm = { ...p.productForm, shape: [{ primitive: "box", name: "상자", size: [200, 60, 30], position: [0, 0, 0] }], internals: [
    { ref: "U1", label: "보드", size: [17.8, 21, 5], position: [-x, 0, 2], ...(rotation == null ? {} : { rotation }) },
    { ref: "IMU1", label: "센서", size: [21.6, 16.1, 3], position: [x, 0, 2], ...(rotation == null ? {} : { rotation }) }
  ] } as unknown as LocalProject["productForm"];
  p.bodyDesign = undefined;
  return p;
}
const solder = (p: LocalProject, ref: string) => deriveBuildGuide(p, T0).steps.filter((s) => s.kind === "solder" && s.connections.some((c) => c.from.ref === ref || c.to.ref === ref));
const all = (p: LocalProject) => deriveBuildGuide(p, T0).steps;

describe("선 길이", () => {
  it("몸체 안의 자리에서 재고, 여유와 벗길 길이를 더해 0.5cm로 올린다", () => {
    const near = solder(placed(30), "IMU1").flatMap((s) => s.cuts!), far = solder(placed(80), "IMU1").flatMap((s) => s.cuts!);
    expect(near.length).toBeGreaterThan(3);
    for (const [i, c] of near.entries()) {
      expect(c.how).toBe("cut"); expect(c.about).toBeUndefined(); expect(c.cm! * 2).toBe(Math.round(c.cm! * 2));
      // 두 부품 사이가 5cm 벌어지면 선도 그만큼 길어진다
      expect(far[i].cm! - c.cm!).toBeGreaterThan(3.5); expect(far[i].cm! - c.cm!).toBeLessThan(6);
      // 부품 가운데 거리 3cm + 여유 2cm + 벗기기 0.6cm 안팎. 터무니없는 값이 아니다
      expect(c.cm!).toBeGreaterThanOrEqual(3); expect(c.cm!).toBeLessThanOrEqual(9);
    }
  });
  it("놓인 방향이 적혀 있으면 그대로 재고, 없으면 어느 쪽으로 놓아도 닿게 잰다", () => {
    const known = solder(placed(40, 0), "IMU1").flatMap((s) => s.cuts!), unknown = solder(placed(40), "IMU1").flatMap((s) => s.cuts!);
    known.forEach((c, i) => expect(c.cm!).toBeLessThanOrEqual(unknown[i].cm!));
    expect(known.some((c, i) => c.cm! < unknown[i].cm!)).toBe(true);
  });
  it("자리를 모르면 숫자를 지어내지 않고 재는 방법을 말한다", () => {
    const cuts = solder(placed(30), "DRV1").flatMap((s) => s.cuts!);
    expect(cuts.length).toBeGreaterThan(0);
    for (const c of cuts) { expect(c.cm).toBeNull(); expect(cutText(c)).toMatch(/잰 다음 2cm를 더해/); expect(cutText(c).replace("2cm", "")).not.toMatch(/\d/); }
  });
  it("서로 떨어진 몸체는 어림이라고 말한다", () => {
    const p = placed(120); p.productForm!.shape = [{ primitive: "box", name: "본체", size: [40, 40, 20], position: [-60, 0, 0] }, { primitive: "box", name: "단추 집", size: [40, 40, 20], position: [60, 0, 0] }] as never;
    for (const c of solder(p, "IMU1").flatMap((s) => s.cuts!)) { expect(c.about).toBe(true); expect(cutText(c)).toContain("약"); expect(cutText(c)).toContain("먼저 대 봐요"); }
  });
  it("전지에 달린 선은 자르지 않는다", () => {
    const cuts = solder(placed(30), "BT1").flatMap((s) => s.cuts!);
    expect(cuts.length).toBeGreaterThan(0);
    for (const c of cuts) { expect(c).toMatchObject({ how: "keep", cm: null, cell: true }); expect(cutText(c)).toContain("합선"); }
  });
  it("같은 기판 위의 짧은 선은 그 두 자리의 거리로 잰다", () => {
    const p = placed(30), step = solder(p, "IMU1")[0], imu = step.connections[0].to, pin = (x: string) => ({ ...imu, pin: x, label: x });
    const jump = { ...step, id: "j", connections: [{ ...step.connections[0], from: pin("GND"), to: pin("AD0") }] } as GuideStep;
    const cut = withCuts(p, [jump])[0].cuts![0];
    expect(cut.how).toBe("short"); expect(cut.cm!).toBeLessThan(4); expect(cut.cm!).toBeGreaterThanOrEqual(1.5);
  });
  it("꺼내 놓기에 색·길이·수를 모으고, 전지 선은 넣지 않는다. 벗기는 길이는 처음 한 번만", () => {
    const steps = all(placed(30)), list = steps.find((s) => s.kind === "prepare")!.cutList!;
    const wires = steps.flatMap((s) => s.cuts ?? []).filter((c) => c.how !== "keep");
    expect(list.rows.reduce((n, r) => n + r.count, 0)).toBe(wires.length); expect(list.units).toBe(1);
    expect(list.rows.filter((r) => r.color === "red").reduce((n, r) => n + r.count, 0)).toBe(wires.filter((c) => c.color === "red").length);
    expect(steps.filter((s) => s.strip)).toHaveLength(1);
  });
  it("같은 장치가 여러 대면 대수를 함께 적는다", () => {
    const p = placed(30), [kit, ...rest] = all(p), unit = (n: number) => ({ id: "pod", label: "포드", instance: String(n), index: n, of: 4 }) as unknown as GuideStep["unit"];
    p.build!.blueprint.units = [{ id: "pod", name: "포드", count: 4, refs: ["U1", "IMU1"] }] as never;
    const made = withCuts(p, [{ ...kit, unit: unit(1) }, ...rest.map((s) => ({ ...s, unit: unit(1) }))]);
    expect(made[0].cutList!.units).toBe(4);
  });
  it("설계의 자리가 바뀌면 길이도 다시 잰다", () => {
    const p = placed(30); ensureBuildGuide(p, T0); const before = p.buildGuide!.guide.steps.find((s) => s.cuts)!.cuts![0].cm!;
    p.productForm = placed(90).productForm; ensureBuildGuide(p, T0);
    expect(p.buildGuide!.guide.steps.find((s) => s.cuts)!.cuts![0].cm!).toBeGreaterThan(before);
  });
});

describe("단계에서 물어보기", () => {
  const start = () => { const p = placed(30); ensureBuildGuide(p, T0); const step = p.buildGuide!.guide.steps.find((s) => s.kind === "solder")!; return { p, step }; };
  const ask = (p: LocalProject, stepId: string, text: string, id: string) => askText(p.buildGuide!.guide, p.buildGuide!.state, { stepId, text }, id);
  it("막힘으로 적지 않고, 단계와 선 길이의 맥락을 붙인다", () => {
    const { p, step } = start(), before = JSON.stringify(p.buildGuide!.state), text = ask(p, step.id, "핀헤더 없이 연결해?", "q1");
    expect(JSON.stringify(p.buildGuide!.state)).toBe(before);
    expect(text.split("\n")[0]).toBe("핀헤더 없이 연결해?"); expect(text).not.toContain("막혔어요"); expect(text).toContain(`[${step.id}]`); expect(text).toMatch(/선 길이: .*cm/); expect(text).toContain("물음 id: q1");
    const view = viewBuildGuide(p); expect(view.state === "ready" && view.openStuck).toEqual([]);
  });
  it("빈 물음과 없는 단계는 받지 않는다. 사진만으로는 물을 수 있다", () => {
    const { p, step } = start(), g = p.buildGuide!;
    expect(() => ask(p, step.id, "  ", "q")).toThrow(); expect(() => ask(p, "없는 단계", "?", "q")).toThrow();
    expect(askText(g.guide, g.state, { stepId: step.id, hasPhoto: true }, "q")).toContain("이 사진을 봐 주세요.");
  });
  it("답은 그 단계에서 보이고, 기록·다른 물음의 답과 섞이지 않는다", () => {
    const { p, step } = start(), msg = (id: string, role: "user" | "assistant", text: string, more = {}) => ({ id, role, text, channel: "main", createdAt: T0, ...more }) as LocalProject["messages"][number];
    const talks = stepTalks([msg("1", "user", ask(p, step.id, "첫 물음", "q1") + "\n\n(사진 1장을 함께 보냈어요)"), msg("2", "assistant", "저장했어요", { by: "jo" }), msg("3", "assistant", "첫 답"), msg("4", "user", "그냥 대화"), msg("5", "assistant", "딴 답"), msg("6", "user", ask(p, "prepare", "둘째 물음", "q2"))]);
    expect(talks.map((t) => [t.id, t.stepId, t.question, t.answer])).toEqual([["q1", step.id, "첫 물음", "첫 답"], ["q2", "prepare", "둘째 물음", null]]);
    // 물어 놓고 넘어온 단계에서도 기다리는 물음이 보이고, 답이 온 옛 물음은 그 단계에만 있다
    expect(talksFor(talks, "other", null, Date.parse(T0)).map((t) => t.id)).toEqual(["q2"]);
    expect(talksFor(talks, step.id, null, Date.parse(T0) + 86_400_000).map((t) => t.id)).toEqual(["q1"]);
  });
});
