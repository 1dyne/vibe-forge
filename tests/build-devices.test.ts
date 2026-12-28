import { describe, expect, it } from "vitest";
import { forNow } from "../apps/web/app/build-guide/build-panel";
import { checkProductForm } from "../apps/web/lib/form-check";
import { shapeRecordOf } from "../apps/web/lib/shape/record";
import { currentMockup } from "../apps/web/lib/shape/current";
import { instanceConfig } from "../apps/web/lib/units";
import { numberFiles } from "../apps/web/lib/unit-number";
import { baseId, deviceOf, flashedAt, perDevice } from "../apps/web/lib/build-guide/devices";
import { groupScene } from "../apps/web/lib/build-guide/device-scene";
import { generateSteps } from "../apps/web/lib/build-guide/steps";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import { unitCodeReady, usesWifi } from "../apps/web/lib/firmware-shared";
import type { Stage } from "../apps/web/lib/bench/computer-models";
import { PART_CARDS } from "../apps/web/lib/parts/catalog";
import { partsList } from "../apps/web/lib/parts-list";
import type { LocalProject } from "../apps/web/lib/project-types";
import { applyProposal, computeImpact, createProposal, liveProposals, proposalCard } from "../apps/web/lib/revision";

// 장치가 여럿이고 같은 장치를 여러 대 만드는 설계(지어낸 온실 감시 세트). 예전에 저장한 기록 모양 그대로 새 만들기로 옮겨 온다.

const comp = (ref: string, type: string, valueOrModel: string, catalogId?: string, connection = "solder") => ({ ref, type, valueOrModel, reason: "r", connection, ...(catalogId ? { catalogId } : {}) });
const net = (name: string, kind: "power" | "ground" | "signal", ...members: string[]) => ({ name, kind, members });
const unit = (id: string, name: string, boardRef: string, refs: string[], count = 1) => ({ id, name, role: "r", board: "b", boardRef, platform: "arduino", count, instances: count > 1 ? Array.from({ length: count }, (_, i) => ({ id: String(i + 1), label: `${i + 1}번`, settings: {} })) : [], refs, firmware: { behavior: `${name}의 값을 보내요`, pinAssignments: [], loopSteps: ["읽기", "보내기"] }, upload: "usb_ide" });
const at = "2026-01-02T00:00:00.000Z";

const components = [
  comp("U1", "board", "Seeed Studio XIAO ESP32C3", "xiao-esp32c3"), comp("S1", "sensor", "MPU-6050 (GY-521)", "mpu6050-gy521"), comp("B1", "power", "LiPo 400mAh", "lipo-1s-jstph"), comp("F1", "sensor", "FSR 402 눌림 센서"),
  comp("U2", "board", "NUCODE NU40 DK", "nucode-nu40-dk"), comp("M1", "actuator", "28BYJ-48 5V"), comp("D1", "driver", "ULN2003 드라이버 보드"), comp("R1", "passive", "330Ω"), comp("O1", "display", "SSD1306 OLED 128×64 (4핀 I2C)", "ssd1306-oled-128x64")
];
const nets = [
  net("N3V3", "power", "U1.3V3", "S1.VCC", "F1.1"), net("NGND", "ground", "U1.GND", "S1.GND", "U1.BAT-", "B1.-"), net("NBAT", "power", "U1.BAT", "B1.+"), net("NSDA", "signal", "U1.D4", "S1.SDA"), net("NSCL", "signal", "U1.D5", "S1.SCL"), net("NF", "signal", "U1.D1", "F1.2"),
  net("H5V", "power", "U2.VBUS", "D1.VCC"), net("H3V", "power", "U2.VMOD", "O1.VIN"), net("HGND", "ground", "U2.GND", "D1.GND", "O1.GND"), net("HSDA", "signal", "U2.P0_26", "O1.DATA"), net("HSCL", "signal", "U2.P0_27", "O1.CLK"), net("HIN", "signal", "U2.P0_28", "R1.1"), net("HIN2", "signal", "R1.2", "D1.IN1"),
  net("MC", "power", "D1.M_5V", "M1.COM"), net("MA", "signal", "D1.OUT1", "M1.A"), net("MB", "signal", "D1.OUT2", "M1.B")
];
const project = (over: Record<string, unknown> = {}): LocalProject => ({
  id: "p", name: "온실 감시", idea: "i", oneLiner: "o", stage: "workshop", designRevision: 1, tasks: [], messages: [],
  build: { status: "ready", checks: [], artifacts: [], createdAt: at, blueprint: { title: "온실", board: "XIAO", supplyVoltage: 5, components, nets, behavior: "b", enclosure: { widthMm: 50, depthMm: 40, heightMm: 20, wallMm: 2 }, firmware: { behavior: "b", pinAssignments: [], loopSteps: [] },
    units: [unit("node", "화분 노드", "U1", ["U1", "S1", "B1", "F1"], 3), unit("hub", "창문 장치", "U2", ["U2", "M1", "D1", "R1", "O1"])], links: [{ id: "air", from: "node", to: "hub", kind: "espnow", carries: "값" }] } },
  workflow: { phase: "workshop", profile: { tools: ["멀티미터", "납땜 인두", "브레드보드"], toolsConfirmed: true, firmwareExperience: "none", coreBehavior: "c" }, activeAgents: ["hw"], sharedUpdates: [], purchases: {}, partSources: {} },
  createdAt: at, updatedAt: at, ...over
} as unknown as LocalProject);
const steps = (p: LocalProject) => generateSteps(p, [], "none").steps;
const key = (s: GuideStep) => `${s.unit?.id ?? ""}#${s.unit?.instance ?? ""}`;
const words = (s: GuideStep) => [s.title, s.action, ...(s.lines ?? [])].join(" ");

const guide = { stage: "빵판 연습", updatedAt: at, base: { name: "브레드보드", kind: "breadboard", width: 82, height: 55 }, parts: [], steps: [
  { title: "XIAO를 꽂아요", action: "XIAO를 빵판에 꽂아요.", place: ["U1"], wires: [], check: "흔들리지 않아요.", cards: [] },
  { title: "센서를 이어요", action: "센서에 선을 이어요.", place: ["S1"], wires: [{ from: "U1.3V3", to: "S1.VCC", color: "red" }, { from: "U1.GND", to: "S1.GND", color: "black" }], check: "선이 두 개예요.", cards: [] },
  { title: "FSR을 더해요", action: "FSR 402를 이어요.", place: ["F1"], wires: [{ from: "U1.D1", to: "F1.2", color: "yellow" }], check: "꽂혔어요.", cards: [] },
  { title: "두 장치를 무선으로 이어요", action: "둘 다 켜요.", place: [], wires: [], check: "값이 보여요.", cards: [] }
] };

describe("장치마다 따로 만드는 순서", () => {
  const list = steps(project());
  it("여러 대인 것 하나를 끝까지 만든 뒤 납땜 · 코드 · 전지 · 켜 보기를 몰아서 하고, 서로 잇기는 그 뒤다", () => {
    const batches: string[] = []; for (const s of list) if (s.batch && batches.at(-1) !== s.batch) batches.push(s.batch); expect(batches).toEqual(["first", "solder", "code", "power", "check"]);
    expect(new Set(list.filter((s) => s.batch === "first").map(key))).toEqual(new Set(["node#1"]));
    const link = list.findIndex((s) => s.unit?.id === "link");
    for (const id of ["node", "hub"]) {
      const mine = list.map((s, i) => ({ s, i })).filter(({ s }) => s.unit?.id === id && !s.repeat && (!s.unit.instance || s.unit.instance === "1"));
      expect(mine.at(-1)!.i).toBeLessThan(link);
      expect(mine.some(({ s }) => baseId(s.id).startsWith("check:power-on"))).toBe(true);
      expect(mine.some(({ s }) => s.kind === "flash")).toBe(true);
    }
  });
  it("같은 장치 세 대는 한 대를 끝낸 뒤 나머지를 한 대씩, 저마다 다른 번호로 코드를 올린다", () => {
    const flashes = list.filter((s) => s.kind === "flash").map((s) => s.id);
    expect(flashes.sort()).toEqual(["flash@hub", "flash@node#1", "flash@node#2", "flash@node#3"]);
    // 번호는 사람이 파일을 고쳐 넣지 않는다: 단계는 어느 보드인지만 말하고, 컴파일할 사본에 서버가 한 대마다 다른 번호를 넣는다
    const mine = list.filter((s) => s.kind === "flash" && s.unit?.id === "node"), node = project().build!.blueprint.units!.find((u) => u.id === "node")!;
    expect(mine.map(words).join(" ")).not.toMatch(/UNIT_INDEX|unit_config/);
    expect(mine.map((s) => node.instances.find((i) => i.id === s.unit!.instance)!.label).every((label, i) => words(mine[i]).includes(`'${label}' 보드만`))).toBe(true);
    expect(new Set(mine.map((s) => s.mistake)).size).toBe(3);
    const config = instanceConfig(node)!, files = [{ name: "node.ino", content: '#include "unit_config.h"\nvoid setup(){Serial.println(UNIT.id);}' }, config];
    expect(mine.map((s) => /#define UNIT_INDEX (\d+)/.exec(numberFiles(files, node, s.unit!.instance).files[1].content)?.[1])).toEqual(["0", "1", "2"]);
    expect(list.filter((s) => s.kind === "flash" && s.unit?.id === "node").map((s) => /'(\d번)' 번호는 저절로 들어가요/.exec(words(s))?.[1])).toEqual(["1번", "2번", "3번"]);
    // 사람에게 파일의 숫자를 고치라고 하지 않는다
    for (const s of list) expect(words(s), s.id).not.toMatch(/UNIT_INDEX|unit_config/);
    expect(list.filter((s) => s.repeat).map((s) => [s.id, s.repeat!.units.map((u) => u.key)])).toEqual([["repeat@node#rest", ["node#2", "node#3"]], ["repeat@node#power", ["node#2", "node#3"]]]);
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
  });
  it("단계에는 그 장치의 부품만 나온다", () => {
    const p = project(); for (const s of list) { const u = p.build!.blueprint.units!.find((x) => x.id === s.unit?.id); if (u) for (const x of s.parts) expect(u.refs, s.id).toContain(x.ref); }
  });
  it("전지는 USB로 켜 본 뒤에 잇고, 충전은 보드의 단자에 꽂는다고 말한다", () => {
    const mine = list.filter((s) => s.unit?.instance === "1"), on = mine.findIndex((s) => baseId(s.id).startsWith("check:power-on")), cell = mine.findIndex((s) => s.connections.some((c) => [c.from.ref, c.to.ref].includes("B1")));
    expect(on).toBeGreaterThan(-1); expect(cell).toBeGreaterThan(on);
    expect(mine.find((s) => baseId(s.id) === "wait:charge")!.action).toContain("USB");
  });
  it("모터 플러그는 한 번에 꽂고, 4핀 화면은 기판에 적힌 글자로 부른다", () => {
    const plug = list.filter((s) => s.connections.some((c) => [c.from.ref, c.to.ref].includes("M1")));
    expect(plug).toHaveLength(1); expect(plug[0].title).toBe("모터 플러그 꽂기");
    const screen = list.filter((s) => s.connections.some((c) => [c.from.ref, c.to.ref].includes("O1"))).map(words).join(" ");
    expect(screen).toContain("'SDA'"); expect(screen).not.toContain("'DATA'");
  });
  it("장치마다 그림이 있고, 값만 적힌 저항은 저항 모양이다", () => {
    const p = project();
    for (const id of ["node", "hub"]) expect(groupScene(p, list, list.find((s) => s.unit?.id === id)!.unit)?.kit?.parts.length, id).toBeGreaterThan(2);
    const hub = groupScene(p, list, list.find((s) => s.unit?.id === "hub")!.unit)!;
    expect(hub.kit!.parts.find((x) => x.ref === "R1")!.spec!.catalogId).toBe("resistor");
  });
  it("보드가 하나면 예전 길 그대로다", () => {
    const p = project(); const b = p.build!.blueprint; b.units = undefined; b.links = undefined;
    expect(perDevice(p)).toBeNull(); expect(steps(p).every((s) => !s.id.includes("@"))).toBe(true);
  });
});

describe("예전 조립 가이드가 있는 기록", () => {
  it("쓴 글을 그 장치의 단계로 살리고, 빵판에서 되는 것을 본 뒤에 납땜한다", () => {
    const list = steps(project({ assembly: guide })), node = list.filter((s) => s.unit?.instance === "1");
    expect(list.map(words).join(" ")).toContain("XIAO를 빵판에 꽂아요");
    const solder = node.findIndex((s) => s.kind === "solder"), flash = node.findIndex((s) => s.kind === "flash");
    expect(flash).toBeGreaterThan(-1); expect(solder).toBeGreaterThan(flash);
    expect(list.find((s) => /무선으로/.test(s.title))!.unit!.id).toBe("link");
  });
  it("승인한 수정안으로 뺀 부품을 꽂으라는 옛 단계는 보이지 않는다", () => {
    const p = project({ assembly: guide }), b = p.build!, less = { ...b, blueprint: { ...b.blueprint, components: b.blueprint.components.filter((c) => c.ref !== "F1"), nets: b.blueprint.nets.map((n) => ({ ...n, members: n.members.filter((m) => !m.startsWith("F1.")) })).filter((n) => n.members.length > 1), units: b.blueprint.units!.map((u) => ({ ...u, refs: u.refs.filter((r) => r !== "F1") })) } };
    p.revision = createProposal(p, { title: "눌림 센서 빼기", reason: "쓰지 않기로 했어요", by: "hw", changes: { build: less } }, "r1", at).state;
    applyProposal(p, "r1", "2026-01-03T00:00:00.000Z", () => "t");
    expect(steps(p).map(words).join(" ")).not.toContain("FSR");
  });
});

describe("장치마다 코드를 올린 기록", () => {
  it("장치와 번호가 맞는 것만 올린 것으로 친다", () => {
    const p = project({ firmware: { flashes: [{ ok: true, unitId: "node", instance: "2", at }] } });
    expect(deviceOf("flash@node#2")).toEqual({ unitId: "node", instance: "2" });
    expect(["flash@node#1", "flash@node#2", "flash@hub"].map((id) => flashedAt(p, id))).toEqual([false, true, false]);
  });
  it("장치끼리만 무선인 장치에는 와이파이 이름을 묻지 않는다", () => {
    const p = project(); expect(usesWifi(p, "node")).toBe(false);
    p.build!.blueprint.links![0].kind = "wifi"; expect(usesWifi(p, "node")).toBe(true);
  });
  it("뼈대뿐인 코드는 올릴 코드가 아니다", () => { expect(unitCodeReady(project(), "node")).toBe(false); });
});

describe("예전 기록의 수정안과 살 것", () => {
  const lessF = (p: LocalProject) => { const b = structuredClone(p.build!); b.blueprint.components = b.blueprint.components.filter((c) => c.ref !== "F1").map((c) => ({ ...c, type: c.type === "sensor" ? "module" : c.type })); b.blueprint.nets = b.blueprint.nets.map((n) => ({ ...n, members: n.members.filter((m) => !m.startsWith("F1.")) })).filter((n) => n.members.length > 1); b.blueprint.units = b.blueprint.units!.map((u) => ({ ...u, refs: u.refs.filter((r) => r !== "F1") })); return b; };
  it("이름이 같은 부품은 갈래를 다르게 적었어도 다시 사라고 하지 않는다. 기록에 남은 옛 셈도 지금 셈으로 보인다", () => {
    const p = project(), next = lessF(p);
    expect(computeImpact(p, { build: next }).parts.swapped).toEqual([]);
    p.revision = createProposal(p, { title: "빼기", reason: "쓰지 않기로 했어요", by: "hw", changes: { build: next } }, "r1", at).state;
    p.revision.proposals[0].impact.parts.swapped = ["S1: MPU-6050 (GY-521) → MPU-6050 (GY-521)"];
    expect(proposalCard(liveProposals(p)[0]).buy).toEqual([]);
  });
  it("이름은 같아도 부품 카드가 다르면 다른 부품이다", () => {
    const p = project(), next = structuredClone(p.build!); next.blueprint.components.find((c) => c.ref === "S1")!.catalogId = "aht20-module";
    expect(computeImpact(p, { build: next }).parts.swapped).toHaveLength(1);
  });
  it("뺀 부품과 '(보유)'라고 적은 것은 살 것에 없다", () => {
    const m = (part: string) => ({ function: "f", part, why: "w", connection: "c", whereToBuy: "", searchKeyword: "", estPriceKRW: 1000, difficulty: "쉬움" });
    const p = project({ buildPlan: { updatedAt: at, board: { model: "XIAO", why: "w" }, modules: [m("FSR 402 호환 압력 센서"), m("책상 거치대 (보유)"), m("끈")] } });
    expect(partsList(p).rows.filter((r) => r.buy > 0).map((r) => r.name).join()).toContain("FSR 402");
    p.revision = createProposal(p, { title: "빼기", reason: "쓰지 않기로 했어요", by: "hw", changes: { build: lessF(p) } }, "r1", at).state;
    applyProposal(p, "r1", "2026-01-03T00:00:00.000Z", () => "t");
    const buy = partsList(p).rows.filter((r) => r.buy > 0).map((r) => r.name);
    expect(buy.join()).not.toMatch(/FSR|거치대/); expect(buy).toContain("끈");
  });
});

describe("만들기를 시작한 뒤에 크기를 줄인다", () => {
  const S = (name: string, size: [number, number, number], x = 0) => ({ name, kind: "box" as const, position: [x, 0, 0] as [number, number, number], size, color: "#cccccc" });
  const form = (size: [number, number, number]) => ({ summary: "s", shape: [S("손잡이 몸통", size), S("받침", [120, 120, 40], 200)], internals: [], features: [], updatedAt: at });
  const old = { name: "옛 목업", parts: [{ id: "a", name: "몸", role: "housing", solids: [{ kind: "box", position: [0, 0, 0], size: [90, 30, 90], color: "#ccc" }] }], updatedAt: at };
  const make = () => project({ productForm: form([90, 30, 90]), preciseMockup: old });
  const next = { productForm: { ...form([47, 20, 98]), updatedAt: "2026-02-01T00:00:00.000Z" } } as never;
  it("수정안 카드가 전과 뒤의 크기를 숫자로 말한다", () => {
    expect(computeImpact(make(), next).changes.join(" ")).toContain("90×30×90mm → 47×20×98mm");
  });
  it("승인하면 옛 정밀 목업은 화면과 출력에 쓰지 않는다. 기록은 남는다", () => {
    const p = make(); expect(currentMockup(p)?.name).toBe("옛 목업");
    p.revision = createProposal(p, { title: "줄이기", reason: "한 손에 쥐고 싶어요", by: "hw", changes: next }, "r1", at).state;
    applyProposal(p, "r1", "2026-02-02T00:00:00.000Z", () => "t");
    expect(currentMockup(p)).toBeUndefined(); expect(p.preciseMockup?.name).toBe("옛 목업");
    expect(shapeRecordOf(p)!.record.bodies.some((b) => JSON.stringify(b.shell).includes("47"))).toBe(true);
  });
});

describe("몸체가 둘인 모양의 맞음새", () => {
  const board = (ref: string, z: number) => ({ ref, name: "긴 보드", position: [0, 0, z] as [number, number, number], size: [21, 8, 80] as [number, number, number] });
  it("옆 장치의 큰 몸체 때문에 작은 몸체에 안 들어가는 보드가 통과하지 않는다", () => {
    const shape = (h: number) => [{ name: "손잡이", kind: "box", position: [0, 0, h / 2], size: [38, 13, h], color: "#ccc" }, { name: "받침", kind: "box", position: [300, 0, 75], size: [150, 150, 150], color: "#ccc" }];
    const found = (h: number) => checkProductForm({ shape: shape(h), internals: [board("U1", h / 2)] } as never).map((x) => x.message).join(" ");
    expect(found(57)).toContain("돌려 놓아도"); expect(found(100)).not.toContain("돌려 놓아도");
  });
});

describe("코드를 올리는 카드의 글", () => {
  const card = { action: "", lines: ["아래 카드에서 '코드 만들기'를 눌러요.", "번호를 맞춰요.", "같은 카드에서 '올리기'를 눌러요."], doneLook: "", mistake: "", tools: [] };
  it("코드가 있으면 만들라고 하지 않고, 번호 맞추기는 남긴다", () => {
    expect(forNow(card, true).lines).toEqual(["번호를 맞춰요.", "아래 카드에서 '올리기'를 눌러요."]);
    expect(forNow(card, false).action).toBe("아래 카드에서 '코드 만들기'를 눌러요.");
  });
  it("전지 자리가 뒷면인 보드는 뒷면이라고 말한다", () => {
    const pads = steps(project()).filter((s) => s.connections.some((c) => [c.from, c.to].some((p) => p.ref === "U1" && /^BAT/.test(p.pin))));
    expect(pads.some((s) => words(s).includes("뒷면의 'BAT+'"))).toBe(true);
    expect(pads.some((s) => words(s).includes("뒷면의 'BAT−'"))).toBe(true);
    for (const s of steps(project())) expect(words(s), s.id).not.toMatch(/뒷면 뒷면/);
  });
});

describe("전지 자리가 뒷면인 보드의 그림", () => {
  const p = project(), list = steps(p), sceneOf = (s: GuideStep) => groupScene(p, list, s.unit)!.steps[s.id];
  const back = (stage: Stage) => stage.items.find((i) => i.id === "part:board-back");
  const pad = (stage: Stage, k: "plus" | "minus") => back(stage)!.prims.find((x) => x.id === `bat-${k}`)!;
  it("전지 선을 납땜하는 단계는 보드를 뒤집어 그리고, 짚는 자리와 글의 극성이 같다", () => {
    for (const [k, name, color] of [["minus", "BAT−", "검은 선"], ["plus", "BAT+", "빨간 선"]] as const) {
      const s = list.find((x) => baseId(x.id) === `solder:U1.BAT${k === "minus" ? "-" : ""}-B1.${k === "minus" ? "-" : "+"}` && x.unit?.instance === "1")!, stage = sceneOf(s).stage!;
      expect(words(s)).toContain(`뒷면의 '${name}'`);
      expect(stage.labels.filter((l) => l.tone === "do").map((l) => l.text)).toEqual([`${name} ← ${color}`]);
      // 이름표의 위아래가 자리의 위아래와 같다(−가 위, +가 아래)
      const y = (t: string) => stage.labels.find((l) => l.text.startsWith(t))!.at[1]; expect(y("BAT−")).toBeGreaterThan(pad(stage, "minus").at[1]); expect(y("BAT+")).toBeLessThan(pad(stage, "plus").at[1]);
      expect(stage.marks).toHaveLength(1); expect(stage.marks[0].at.slice(0, 2)).toEqual(pad(stage, k).at.slice(0, 2));
      expect(stage.ropes!.filter((r) => r.fresh).map((r) => r.id)).toEqual([`cell-${k}`]);
      expect(sceneOf(s).bench).toBeNull();
    }
  });
  it("뒷면이 위, USB 단자가 위쪽일 때 −가 USB 쪽이고 두 자리는 D2·D3 옆(오른쪽)이다", () => {
    const stage = sceneOf(list.find((x) => baseId(x.id) === "solder:U1.BAT-B1.+")!).stage!, prims = back(stage)!.prims, pcb = prims.find((x) => x.id === "pcb")!, usb = prims.find((x) => x.id === "usb")!;
    const minus = pad(stage, "minus"), plus = pad(stage, "plus");
    expect(usb.at[1]).toBeGreaterThan(pcb.at[1]); expect(usb.at[2]).toBeLessThan(pcb.at[2]);
    for (const x of [minus, plus]) { expect(x.at[2]).toBeGreaterThan(pcb.at[2]); expect(x.at[0]).toBeGreaterThan(pcb.at[0]); }
    expect(minus.at[1] - plus.at[1]).toBeCloseTo(1.9, 1);
  });
  it("나머지를 되풀이하는 카드의 차례에도 USB 뽑기 · 전지 재기 · 잇기가 이 차례로 있다", () => {
    const s = list.find((x) => x.repeat?.battery)!, stages = s.repeat!.stages, pole = stages.findIndex((x) => /극성/.test(x.title)), cell = stages.findIndex((x) => x.title === "전지 잇기");
    expect(stages[pole].safety).toBe(true); expect(cell).toBeGreaterThan(pole); expect(stages[pole].lines[0]).toContain("USB를 뽑아요"); expect(stages[pole].lines.join(" ")).toMatch(/빨간 리드는 .*빨간 선.*검은 리드는 검은 선/);
    expect(stages[cell].lines.join(" ")).toMatch(/BAT\+/); expect(sceneOf(s)).toBeTruthy();
  });
  it("합선 확인에서 전지 자리를 짚는 줄만 뒤집고, 앞면 책상에는 전지 자리를 그리지 않는다", () => {
    const s = list.find((x) => x.id === "check:short@node#1")!, scene = sceneOf(s);
    expect(s.lines![1]).toContain("뒷면 BAT+"); expect(scene.stages![0]).toBeNull(); expect(back(scene.stages![1]!)).toBeTruthy();
    const all = groupScene(p, list, s.unit)!; expect(JSON.stringify(all.kit!.steps.map((x) => x.ops))).not.toContain("U1.BAT");
  });
  it("뒷면에 전지 자리가 있는 카드는 모두 자리가 기판 안이고 서로 겹치지 않는다", () => {
    const cards = PART_CARDS.filter((c) => c.backPads); expect(cards.map((c) => c.id)).toEqual(expect.arrayContaining(["xiao-esp32c3", "xiao-nrf52840-sense"]));
    for (const { backPads: b } of cards) { for (const [x, y] of [b!.plus, b!.minus]) { expect(x).toBeGreaterThan(1.3); expect(x).toBeLessThan(16.5); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(21); } expect(Math.abs(b!.plus[1] - b!.minus[1])).toBeGreaterThan(b!.sizeMm[1]); }
  });
});
