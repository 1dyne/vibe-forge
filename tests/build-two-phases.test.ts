// 조립은 두 걸음(책상 시험 → 몸체 조립)으로 한 번만 지나간다. 바깥 사람의 무드등에서 본 것:
// 붙이고 확인한 것을 뒤에서 다시 대 보고 붙였고, 그로브 케이블인데 점퍼선으로 한 가닥씩 이으라고 했고, 납땜이 없는데 '걸친 납'을 보라고 했다.
import { describe, expect, it } from "vitest";
import { generateSteps } from "../apps/web/lib/build-guide/steps";
import type { LocalProject } from "../apps/web/lib/project-types";

const region = (id: string, name: string, join: Array<{ to: string; method: string; detail?: string }>) => ({ id, name, role: "", shapeRefs: [], method: "hand_cut", why: "", material: { name: "PP 시트", thicknessMm: 0.5 }, join, outputs: [] });
const lamp = (over: Record<string, unknown> = {}) => ({
  build: { blueprint: { supplyVoltage: 5,
    components: [
      { ref: "U2", type: "controller", valueOrModel: "M5Stack ATOMS3 Lite", reason: "두뇌", catalogId: "m5stack-atoms3-lite" },
      { ref: "LED1", type: "led", valueOrModel: "M5Stack Unit HEX (SK6812 x37)", reason: "빛", connection: "grove" }
    ],
    nets: [
      { name: "5V", kind: "power", members: ["U2.5V", "LED1.5V"] },
      { name: "GND", kind: "ground", members: ["U2.GND", "LED1.GND"] },
      { name: "DIN", kind: "signal", members: ["U2.G2", "LED1.DIN"] }
    ] }, checks: [] },
  assembly: { stage: "v1", base: { name: "바닥판", kind: "board", width: 100, height: 100 }, updatedAt: "2026-12-01T00:00:00Z",
    parts: [{ ref: "U2", label: "ATOMS3", x: 10, y: 10, width: 24, height: 24 }, { ref: "LED1", label: "LED 판", x: 50, y: 10, width: 45, height: 45 }],
    steps: [
      { title: "LED 판 잇기", action: "ATOMS3과 LED 판을 케이블로 이어요.", place: ["U2", "LED1"], wires: [{ from: "U2.5V", to: "LED1.5V", color: "red" }, { from: "U2.GND", to: "LED1.GND", color: "black" }, { from: "U2.G2", to: "LED1.DIN", color: "yellow" }], check: "딸깍 들어가요.", cards: [] },
      { title: "켜 보기", action: "USB 케이블을 꽂아 전원을 넣어요.", place: [], wires: [], check: "LED 판에 불이 들어와요.", cards: [] },
      { title: "LED 판 붙이기", action: "LED 판을 LED 판 받침에 양면 폼테이프로 붙여요.", place: [], wires: [], check: "흔들어도 안 움직여요.", cards: [], actions: [{ kind: "join", target: "LED1", onto: "holder", method: "tape", tools: [], consumables: ["양면 폼테이프"] }] },
      { title: "갓 씌우기", action: "마지막에 갓을 씌워요.", place: [], wires: [], check: "갓 전체가 고르게 빛나요.", cards: [], actions: [{ kind: "close", target: "shade", onto: "holder", method: "slot", tools: [], consumables: [] }] }
    ] },
  housing: { summary: "", environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: ["holder", "shade"], totals: { costKRW: null, timeHours: null, partial: true },
    regions: [region("holder", "LED 판 받침", [{ to: "base", method: "tape" }]), region("shade", "갓", [{ to: "holder", method: "slot" }])] },
  workflow: { profile: { tools: [], toolsConfirmed: true } },
  ...over
}) as unknown as LocalProject;

describe("조립은 한 번만 지나간다", () => {
  const { steps } = generateSteps(lamp(), [], "none");
  const titles = steps.map((s) => s.title);
  it("책상 시험이 먼저, 몸체 조립이 뒤: 코드 올리기와 동작 확인은 몸체에 넣기 전에 있다", () => {
    const phases = steps.map((s) => s.phase ?? "-").join(" ");
    expect(phases).toMatch(/^- (bench )+(body )+-$/);
    const flash = steps.findIndex((s) => s.kind === "flash"), firstBody = steps.findIndex((s) => s.phase === "body");
    expect(flash).toBeGreaterThan(0);
    expect(flash).toBeLessThan(firstBody);
    expect(steps.at(-1)!.kind).toBe("tryout");
  });
  it("달그락이 쓴 몸체 단계가 다룬 부위는 서버가 다시 '대 보기·고정'으로 붙이지 않는다", () => {
    expect(titles.filter((t) => /갓/.test(t))).toEqual(["갓 씌우기"]);
    expect(titles.filter((t) => /LED 판 받침/.test(t))).toEqual([]);
    expect(titles.filter((t) => /대 보기|고정$/.test(t))).toEqual([]);
    expect(new Set(titles).size).toBe(titles.length);
  });
  it("그로브 케이블로 잇는 두 부품은 케이블 하나를 꽂는 단계 하나다. 점퍼선을 한 가닥씩 이으라고 하지 않는다", () => {
    const wiring = steps.filter((s) => s.connections.length && s.kind !== "check");
    expect(wiring).toHaveLength(1);
    expect(wiring[0]).toMatchObject({ kind: "place" });
    expect(wiring[0].title).toContain("케이블 잇기");
    expect(wiring[0].connections).toHaveLength(3);
    expect(steps.flatMap((s) => s.tools)).not.toContain("점퍼선");
  });
  it("납땜도 낱선도 없는 설계에는 합선 확인이 없고, 어디에도 '납'이라는 말이 없다", () => {
    expect(titles).not.toContain("합선 확인");
    expect(JSON.stringify(steps)).not.toMatch(/걸친 납|납이 번진|인두/);
  });
  it("낱선으로 잇는 설계의 합선 확인은 납이 아니라 선 자리를 보라고 한다", () => {
    const wired = lamp();
    (wired.build!.blueprint.components[1] as { connection?: string }).connection = undefined;
    const short = generateSteps(wired, [], "none").steps.find((s) => s.id === "check:short")!;
    expect(short.check!.expect).toBe("빨간 선과 검은 선이 서로 다른 자리에 꽂혀 있어요.");
    expect(JSON.stringify(short)).not.toContain("납");
  });
  it("가이드가 다루지 않은 부위에만 서버의 하우징 단계가 붙고, 안쪽 이름(base)은 보이지 않는다", () => {
    const p = lamp();
    p.assembly!.steps = p.assembly!.steps.slice(0, 2);
    const made = generateSteps(p, [], "none").steps;
    const body = made.filter((s) => s.phase === "body");
    expect(body.map((s) => s.title)).toEqual(expect.arrayContaining(["LED 판 받침 대 보기", "LED 판 받침 고정"]));
    expect(JSON.stringify(made)).not.toMatch(/base|holder에/);
  });
});
