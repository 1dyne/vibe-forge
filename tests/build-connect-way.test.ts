import { describe, expect, it } from "vitest";
import { chooseWay, connectWay, deriveBuildGuide, ensureBuildGuide, generateSteps, recordStep, viewBuildGuide } from "../apps/web/lib/build-guide";
import { baseId } from "../apps/web/lib/build-guide/devices";
import { groupScene } from "../apps/web/lib/build-guide/device-scene";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import { partsList } from "../apps/web/lib/parts-list";
import type { LocalProject } from "../apps/web/lib/project-types";

// 브레드보드 없이 바로 납땜하는 사람: 만들기에서 '바로 납땜'을 고르면 꽂아 보는 단계와 살 것이 빠지고, 확인은 그대로 남는다. (지어낸 온실 감시 세트)
const at = "2026-01-02T00:00:00.000Z";
const comp = (ref: string, type: string, valueOrModel: string, catalogId?: string, connection = "solder") => ({ ref, type, valueOrModel, reason: "r", connection, ...(catalogId ? { catalogId } : {}) });
const net = (name: string, kind: string, ...members: string[]) => ({ name, kind, members });
const unit = (id: string, name: string, boardRef: string, refs: string[], count = 1) => ({ id, name, role: "r", board: "b", boardRef, platform: "arduino", count, instances: count > 1 ? Array.from({ length: count }, (_, i) => ({ id: String(i + 1), label: `${i + 1}번` })) : [], refs, firmware: { behavior: `${name}의 값을 보내요`, pinAssignments: [], loopSteps: [] }, upload: { method: "arduino_ide", note: "" }, code: "" });
const mod = (part: string) => ({ function: "f", part, why: "w", connection: "c", whereToBuy: "네이버", searchKeyword: part, estPriceKRW: 3000, difficulty: "쉬움" });
const guide = { stage: "빵판 연습", updatedAt: at, base: { name: "브레드보드", kind: "breadboard", width: 82, height: 55 }, parts: [{ ref: "U1", label: "XIAO", x: 1, y: 1, width: 18, height: 21 }], steps: [
  { title: "XIAO를 꽂아요", action: "XIAO를 빵판에 꽂아요.", place: ["U1"], wires: [], check: "흔들리지 않아요.", cards: [] },
  { title: "마이크를 이어요", action: "빵판에 꽂은 마이크에 선을 이어요.", place: ["S1"], wires: [{ from: "U1.3V3", to: "S1.VDD", color: "red" }, { from: "U1.GND", to: "S1.GND", color: "black" }], check: "선이 두 개예요.", cards: [] },
  { title: "두 장치를 무선으로 이어요", action: "둘 다 켜요.", place: [], wires: [], check: "값이 보여요.", cards: [] }
] };
const make = (over: Record<string, unknown> = {}, single = false): LocalProject => ({
  id: "p", name: "온실 감시", idea: "i", oneLiner: "o", stage: "workshop", designRevision: 1, tasks: [], messages: [],
  buildPlan: { track: "both", summary: "s", board: { choice: "xiao", model: "XIAO", why: "w", alternatives: "" }, connection: { method: "mixed", why: "한 개는 브레드보드에서 먼저 확인해요." }, modules: [mod("Seeed Studio XIAO ESP32C3"), mod("브레드보드 400홀"), mod("점퍼선 40가닥")], setupItems: [{ item: "브레드보드·점퍼선 세트", why: "w", estPriceKRW: 5000 }, { item: "멀티미터", why: "w", estPriceKRW: 15000 }], structure: [], stages: [], prerequisites: [], cost: { totalKRW: 0, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" }, updatedAt: at },
  assembly: guide,
  build: { status: "ready", checks: [], artifacts: [], createdAt: at, blueprint: { title: "온실", board: "XIAO", supplyVoltage: 5,
    components: [comp("U1", "board", "Seeed Studio XIAO ESP32C3", "xiao-esp32c3"), comp("S1", "sensor", "INMP441 마이크", "inmp441-mic", "breadboard"), comp("B1", "power", "LiPo 400mAh", "lipo-1s-jstph"), ...(single ? [] : [comp("U2", "board", "NUCODE NU40 DK", "nucode-nu40-dk"), comp("O1", "display", "SSD1306 OLED 128×64 (4핀 I2C)", "ssd1306-oled-128x64")])],
    nets: [net("N3V3", "power", "U1.3V3", "S1.VDD"), net("NGND", "ground", "U1.GND", "S1.GND", "U1.BAT-", "B1.-"), net("NBAT", "power", "U1.BAT", "B1.+"), net("NSCK", "signal", "U1.D4", "S1.SCK"), ...(single ? [] : [net("H3V", "power", "U2.VMOD", "O1.VIN"), net("HGND", "ground", "U2.GND", "O1.GND")])],
    behavior: "b", enclosure: { widthMm: 50, depthMm: 40, heightMm: 20, wallMm: 2 }, firmware: { behavior: "b", pinAssignments: [], loopSteps: [] },
    ...(single ? {} : { units: [unit("node", "화분 노드", "U1", ["U1", "S1", "B1"], 3), unit("hub", "창문 장치", "U2", ["U2", "O1"])], links: [{ id: "air", from: "node", to: "hub", kind: "espnow", carries: "값" }] }) } },
  workflow: { phase: "workshop", profile: { tools: ["멀티미터"], toolsConfirmed: true, firmwareExperience: "none", coreBehavior: "c" }, activeAgents: ["hw"], sharedUpdates: [], purchases: {}, partSources: {} },
  createdAt: at, updatedAt: at, ...over
} as unknown as LocalProject);
const steps = (p: LocalProject) => generateSteps(p, [], "none").steps;
const words = (list: GuideStep[]) => list.map((s) => [s.title, s.action, ...(s.lines ?? []), ...s.tools, ...(s.connections.length ? [s.mistake] : [])].join(" ")).join("\n");
const soldered = (single = false) => { const p = make({}, single); chooseWay(p, "solder"); return p; };

describe.each([["장치 여럿", false], ["보드 하나", true]])("바로 납땜: %s", (_, single) => {
  it("고르기 전에는 꽂아 보는 단계가 그대로다", () => {
    const p = make({}, single); expect(connectWay(p)).toBe("breadboard"); expect(words(steps(p))).toMatch(/빵판|브레드보드/);
  });
  it("브레드보드 단계와 도구가 없고, 선은 모두 납땜한다", () => {
    const list = steps(soldered(single)); expect(words(list)).not.toMatch(/빵판|브레드보드|점퍼/);
    const wired = list.filter((s) => s.connections.length && s.kind !== "check"); expect(wired.length).toBeGreaterThan(2); expect(wired.every((s) => s.kind === "solder"), wired.map((s) => s.id + s.kind).join()).toBe(true);
  });
  it("납땜 → 합선 확인 → USB로 켜 보기 → 전지 극성 → 전지 순서가 남는다", () => {
    const list = steps(soldered(single)).filter((s) => single || s.unit?.instance === "1"), at = (f: (s: GuideStep) => boolean) => list.findIndex(f);
    const wire = at((s) => s.kind === "solder"), short = at((s) => baseId(s.id) === "check:short"), on = at((s) => baseId(s.id).startsWith("check:power-on")), polarity = at((s) => /polarity|극성/.test(`${s.id} ${s.title}`)), cell = at((s) => s.kind === "solder" && s.connections.some((c) => [c.from.ref, c.to.ref].includes("B1")));
    expect(wire).toBeGreaterThan(-1); expect(short).toBeGreaterThan(wire); expect(on).toBeGreaterThan(short); expect(polarity).toBeGreaterThan(on); expect(cell).toBeGreaterThan(polarity); expect((list[polarity].lines ?? []).filter((l) => /USB를 뽑/.test(l))).toHaveLength(1);
  });
  it("책상 그림에 브레드보드가 깔리지 않는다", () => {
    const p = soldered(single), list = steps(p), scene = groupScene(p, list, list.find((s) => s.kind === "solder")!.unit)!;
    expect(scene).toBeTruthy(); expect(scene.kit?.parts.some((x) => x.kind === "breadboard")).toBe(false);
  });
});

describe("고르기", () => {
  it("같은 것 여러 대는 한 대를 끝낸 뒤 나머지를 하고, 서로 잇기도 남는다", () => {
    // 나머지 두 대는 납땜을 한꺼번에 하고, 코드와 전지는 한 대씩이다
    const list = steps(soldered()), rest = list.filter((s) => s.id.endsWith("@node#rest")), last = list.findLastIndex((s) => s.unit?.instance === "1");
    expect(rest.length).toBeGreaterThan(3); for (const s of rest) { expect(s.boards?.map((b) => b.id), s.id).toEqual(["2", "3"]); expect(list.indexOf(s)).toBeGreaterThan(last); }
    expect(list.filter((s) => baseId(s.id) === "flash" && s.unit?.id === "node").map((s) => s.unit?.instance)).toEqual(["1", "2", "3"]);
    expect(list.some((s) => s.unit?.id === "link" && /무선으로/.test(s.title))).toBe(true);
  });
  it("대장이 설계도에 solder라고 적어도 같은 단계가 나온다", () => {
    const p = make(); p.buildPlan!.connection = { method: "solder", why: "바로 납땜해요." };
    expect(connectWay(p)).toBe("solder"); expect(steps(p).map((s) => s.id)).toEqual(steps(soldered()).map((s) => s.id));
  });
  it("되돌리면 원래 값과 원래 단계로 돌아온다", () => {
    const p = soldered(); chooseWay(p, "breadboard"); expect(p.buildPlan!.connection).toEqual(make().buildPlan!.connection); expect(steps(p).map((s) => s.id)).toEqual(steps(make()).map((s) => s.id));
  });
  it("가이드는 바로 다시 만들어지고, 화면에 지금 방식이 실린다", () => {
    const p = make(); ensureBuildGuide(p); const before = p.buildGuide!.guide.basis; chooseWay(p, "solder"); ensureBuildGuide(p);
    expect(p.buildGuide!.guide.basis).not.toBe(before); const view = viewBuildGuide(p); expect(view.state === "ready" && view.way).toBe("solder");
  });
  it("대장이 대화에서 방식을 바꿔 저장해도 끝낸 납땜과 코드 올리기는 남고, 꽂아 놓고 한 전원·합선 확인은 납땜한 뒤 다시 본다", () => {
    const p = make(); ensureBuildGuide(p); const g = () => p.buildGuide!, ids = () => g().guide.steps.map((s) => s.id), did = (id: string) => { g().state = recordStep(g(), id, "done", "person"); };
    const joint = g().guide.steps.find((s) => s.id.startsWith("real:") && s.kind === "solder")!.id, flash = ids().find((id) => id.startsWith("flash@node"))!, bread = ids().filter((id) => /^check:(short|power-on)/.test(id));
    for (const id of [joint, flash, ...bread]) did(id);
    p.buildPlan!.connection = { method: "solder", why: "바로 납땜해요." }; ensureBuildGuide(p);
    expect(ids().some((id) => id.startsWith("real:") || id.startsWith("asm:1") || id.startsWith("asm:2"))).toBe(false);
    const status = (id: string) => g().state.results[id]?.status;
    expect(ids()).toContain(joint.slice(5)); expect(status(joint.slice(5))).toBe("done"); expect(status(flash)).toBe("done");
    for (const id of ids().filter((x) => /^check:(short|power-on)/.test(x))) expect(status(id), id).toBeUndefined();
    const kept = structuredClone(g().state.results); g().guide.basis = "old"; ensureBuildGuide(p); expect(g().state.results).toEqual(kept);
    p.buildPlan!.connection = { method: "mixed", why: "w" }; ensureBuildGuide(p); for (const id of [joint, flash, ...bread]) expect(status(id), id).toBe("done");
  });
  it("살 것과 도구에서 브레드보드가 빠지고, 자를 전선으로 쓸 점퍼선과 멀티미터는 남는다", () => {
    const names = (p: LocalProject) => { const l = partsList(p); return [...l.rows.map((r) => r.name), ...l.tools.map((t) => t.name)].join(" / "); };
    expect(names(make())).toContain("브레드보드"); const after = names(soldered()); expect(after).not.toContain("브레드보드"); expect(after).toContain("점퍼선 40가닥"); expect(after).toContain("멀티미터");
  });
  it("회로가 브레드보드를 부품으로 쓰면 고르지 않는다(방식만 바꾸면 배선이 틀린다)", () => {
    const p = make({}, true); p.build!.blueprint.components.push(comp("BB1", "structure", "브레드보드 400홀") as never); expect(connectWay(p)).toBeNull(); expect(chooseWay(p, "solder")).toBe(false); expect(p.buildPlan!.connection.method).toBe("mixed");
  });
  it("가이드에만 있고 회로에 없는 부품은 조용히 빠지지 않고 알린다", () => {
    const p = make({ assembly: { ...guide, parts: [...guide.parts, { ref: "F9", label: "눌림 센서", x: 1, y: 1, width: 5, height: 5 }] } }); chooseWay(p, "solder");
    expect(deriveBuildGuide(p).findings?.some((f) => f.level === "must" && f.message.includes("눌림 센서"))).toBe(true);
  });
});

describe("전지 극성 확인 그림", () => {
  it.each([["장치 여럿", false], ["보드 하나", true]])("%s: 빨간 리드는 전지의 빨간 선에, 검은 리드는 검은 선에 닿는다", (_, single) => {
    const p = soldered(single), list = steps(p), step = list.find((s) => baseId(s.id).startsWith("check:polarity"))!, scene = groupScene(p, list, step.unit)!.steps[step.id];
    const stage = scene.stage!, say = stage.labels.map((l) => l.text).join(" ");
    expect(say).toContain("빨간 리드 → 빨간 선"); expect(say).toContain("검은 리드 → 검은 선"); expect(stage.items.some((x) => x.id === "meter")).toBe(true);
    const near = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (const k of ["plus", "minus"]) { const wire = stage.ropes.find((r) => r.id === `cell-${k}`)!, end = wire.pts.at(-1)!; const touch = stage.ropes.filter((r) => r.id.startsWith("grip-") && r.pts.some((q) => near(q, end) < 8)); expect(touch.length, k).toBeGreaterThan(0); expect(touch.every((r) => r.color === wire.color), k).toBe(true); }
  });
});
