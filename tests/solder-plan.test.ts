import { describe, expect, it } from "vitest";
import { askText, deriveBuildGuide, emptyState, ensureBuildGuide, fitsHole, recordStep, tickStep, tieLines, viewBuildGuide } from "../apps/web/lib/build-guide";
import { demoBandProject } from "../apps/web/lib/build-guide/demo";
import { baseId } from "../apps/web/lib/build-guide/devices";
import { groupScene } from "../apps/web/lib/build-guide/device-scene";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import type { LocalProject } from "../apps/web/lib/project-types";

// 보드 + 움직임 센서로 된 포드를 바로 납땜한다. 센서의 AD0도 GND에 잇는다(한 구멍에 두 가닥이 들어가는 흔한 회로).
const unit = (count: number) => ({ id: "pod", name: "포드", role: "r", board: "b", boardRef: "U1", platform: "arduino", count, instances: Array.from({ length: count }, (_, i) => ({ id: String(i + 1), label: `${i + 1}번` })), refs: ["U1", "IMU1", "BT1"], firmware: { behavior: "각도를 보내요", pinAssignments: [], loopSteps: [] }, upload: { method: "usb_ide" } });
function pods(count = 4, o: { grouped?: boolean; nets?: Record<string, string[]> } = {}): LocalProject {
  const p = demoBandProject(), b = p.build!.blueprint;
  b.components = b.components.filter((c) => c.ref !== "DRV1");
  b.nets = Object.entries({ "3V3": ["U1.3V3", "IMU1.VCC"], GND: ["U1.GND", "IMU1.GND", "IMU1.AD0", "BT1.GND"], SDA: ["U1.D4", "IMU1.SDA"], SCL: ["U1.D5", "IMU1.SCL"], BAT: ["U1.BAT+", "BT1.VBAT"], ...o.nets }).map(([name, members]) => ({ name, members, kind: name === "GND" ? "ground" : /3V3|BAT/.test(name) ? "power" : "signal" })) as typeof b.nets;
  if (count) (b as { units?: unknown }).units = [unit(count)];
  if (o.grouped !== false) p.buildPlan = { connection: { method: "solder", why: "바로 납땜" }, modules: [] } as unknown as LocalProject["buildPlan"];
  p.housing = undefined; p.productForm = undefined;
  return p;
}
const steps = (p: LocalProject) => deriveBuildGuide(p).steps;
const at = (list: GuideStep[], id: string, tag = "pod#1") => list.findIndex((s) => s.id === `${id}@${tag}`);
const holes = (list: GuideStep[], id: string, tag?: string) => list[at(list, id, tag)].join!.holes;

describe("납땜 몰아서 하기", () => {
  it("여러 포드: 선 하나에 한 단계가 아니라 전선 준비와 기판 한쪽씩이다", () => {
    const before = steps(pods(4, { grouped: false })), after = steps(pods(4)), first = (l: GuideStep[]) => l.filter((s) => s.unit?.instance === "1" && s.kind === "solder" && !s.connections.some((c) => c.to.ref === "BT1"));
    expect(first(before)).toHaveLength(5); expect(first(after).map((s) => baseId(s.id))).toEqual(["solder:wires", "solder:side:U1", "solder:side:IMU1"]);
    // 모든 선이 빠짐없이 한 번 준비되고, 선마다 두 끝이 한 번씩 납땜된다
    const prep = after[at(after, "solder:wires")]; expect(prep.connections).toHaveLength(5);
    const joints = ["solder:side:U1", "solder:side:IMU1"].flatMap((id) => holes(after, id).flatMap((h) => h.wires.filter((w) => w.was))); expect(joints).toHaveLength(10);
  });
  it("표는 핀 차례고, 구멍 하나는 한 줄이다", () => {
    const list = steps(pods()), side = holes(list, "solder:side:U1");
    expect(side.map((h) => h.hole)).toEqual(["D4", "D5", "GND", "3V3"]); expect(new Set(list.flatMap((s) => s.join?.stage === "side" ? s.join.holes.map((h) => h.key) : [])).size).toBe(list.flatMap((s) => (s.join?.stage === "side" ? s.join.holes : [])).length);
  });
  it("센서의 두 자리가 같은 GND면 센서 위에서 짧게 잇고, 보드로는 한 가닥만 간다", () => {
    const list = steps(pods()), prep = list[at(list, "solder:wires")], hop = prep.connections.find((c) => c.to.pin === "AD0")!;
    expect([hop.from.ref, hop.from.pin]).toEqual(["IMU1", "GND"]); expect(hop.net).toBe("GND");
    const gnd = holes(list, "solder:side:IMU1").find((h) => h.hole === "GND")!; expect(gnd.wires).toHaveLength(2); expect(gnd.tie).toBe("twist");
    // 납땜하기 전에 말한다
    expect(tieLines(prep.join!.ties!)).toEqual(["XIAO GND, 움직임 센서 GND: 한 구멍에 가는 선끼리 먼저 함께 꼬아요."]);
  });
  it("세 가닥은 구멍에 안 들어가 짧은 선으로 모으고, 가는 선이면 함께 꼰다. 빈 GND가 있으면 나눠 넣는다", () => {
    expect([fitsHole(2), fitsHole(3), fitsHole(3, 30), fitsHole(2, 22)]).toEqual([true, false, true, false]);
    const p = demoBandProject(); p.buildPlan = { connection: { method: "solder", why: "" }, modules: [] } as never;
    const tie = (q: LocalProject) => steps(q).find((s) => s.id === "solder:side:U1")!.join!.holes.find((h) => h.hole === "GND")!.tie;
    expect(tie(p)).toBe("splice"); p.buildPlan!.modules = [{ part: "실리콘 전선 30AWG" }] as never; expect(tie(p)).toBe("twist");
    p.build!.blueprint.components[0].catalogId = "esp32-devkit-v1"; p.buildPlan!.modules = [];
    p.build!.blueprint.nets.find((n) => n.name === "BAT")!.members = ["U1.VIN", "BT1.VBAT"]; const wide = steps(p).flatMap((s) => (s.id.startsWith("solder:side:U1") ? s.join!.holes.filter((h) => h.hole.startsWith("GND")) : []));
    expect(wide.length).toBeGreaterThan(1); expect(wide.every((h) => h.tie !== "splice")).toBe(true); expect(new Set(wide.map((h) => h.key)).size).toBe(wide.length);
  });
  it("끝낸 구멍으로 돌아가지 않는다: 전지가 이을 GND에는 짧은 선을 미리 달아 둔다", () => {
    const list = steps(pods()), gnd = holes(list, "solder:side:U1").find((h) => h.hole === "GND")!, cell = list[at(list, "solder:U1.GND-BT1.GND")];
    expect(gnd.wires.some((w) => /전지/.test(w.to) && w.cm)).toBe(true); expect(cell.action).toContain("미리 달아 둔 짧은 선");
  });
  it("안전 테스트는 따로 있고 이름이 같다. 합선은 첫 전원 앞, 극성은 전지 앞이다", () => {
    const list = steps(pods());
    for (const tag of ["pod#1", "pod#rest"]) {
      const last = at(list, "solder:side:IMU1", tag), joint = at(list, "check:joint:all", tag), short = at(list, "check:short", tag), on = at(list, "check:power-on", tag), pole = at(list, "check:polarity:BT1", tag);
      expect(last).toBeGreaterThan(-1); expect(joint).toBeGreaterThan(last); expect(short).toBeGreaterThan(joint); expect(on).toBeGreaterThan(short); expect(pole).toBeGreaterThan(on);
      for (const i of [joint, short, pole]) { expect(list[i].safetyTest).toBe(true); expect(list[i].title).toMatch(/^안전 테스트 · /); }
      const cell = list.findIndex((s) => s.kind === "solder" && !s.join && s.connections.some((c) => c.to.ref === "BT1") && (tag === "pod#1" ? s.unit?.instance === "1" : s.unit?.instance === "2")); expect(cell).toBeGreaterThan(pole);
      // 전원선과 접지선은 하나도 빠짐없이 짚는다
      expect(list[joint].check!.probes).toHaveLength(3);
    }
    for (const s of list) if (s.kind === "solder") { expect(s.safetyTest).toBeUndefined(); expect([s.action, ...(s.lines ?? [])].join(" "), s.id).not.toMatch(/삐 소리|전압/); }
    // 장치가 하나뿐이어도 전지는 USB로 켜 본 뒤다
    const one = steps(pods(0)), i = (id: string) => one.findIndex((s) => s.id === id); expect(i("check:power-on")).toBeGreaterThan(i("check:short")); expect(i("solder:U1.GND-BT1.GND")).toBeGreaterThan(i("check:power-on"));
  });
  it("달그락이 쓴 안전 확인에도 같은 이름이 붙고, 선을 잇는 단계에는 붙지 않는다", () => {
    const p = pods(); ensureBuildGuide(p); const now = "2026-12-25T00:00:00.000Z", anchor = { first: "after" as const, after: ["check:short@pod#1"], before: [] };
    p.buildGuide!.state.edits = [
      { op: "add", id: "own:a", at: now, anchor, step: { title: "단락 점검", action: "두 자리를 짚어요.", kind: "check" } },
      { op: "add", id: "own:b", at: now, anchor, step: { title: "안전 확인하기", action: "눈으로 봐요.", kind: "살펴보기" } },
      { op: "add", id: "own:c", at: now, anchor, step: { title: "극성 맞춰 납땜", action: "납땜해요.", kind: "solder", wires: [{ from: "U1.D1", to: "IMU1.INT" }] } }
    ];
    const list = deriveBuildGuide(p).steps, title = (id: string) => list.find((s) => s.id === id)!;
    expect(title("own:a").title).toBe("안전 테스트 · 단락"); expect(title("own:b").title).toBe("안전 테스트"); expect(title("own:c").safetyTest).toBeUndefined();
    p.buildGuide!.state = { ...p.buildGuide!.state, overrides: { "check:short@pod#1": { title: "3V3 합선 보기" } } }; const view = viewBuildGuide(p); if (view.state !== "ready") throw new Error("blocked");
    expect(view.sessions.flatMap((s) => s.steps).find((s) => s.id === "check:short@pod#1")!.title).toContain("안전 테스트");
  });
  it("첫 대를 시험까지 끝낸 뒤 나머지는 한꺼번에 하고, 한 대씩 표시한다", () => {
    const list = steps(pods(4)), rest = list.filter((s) => s.id.endsWith("@pod#rest")), firstEnd = list.findLastIndex((s) => s.unit?.instance === "1");
    expect(rest.map((s) => baseId(s.id))).toEqual(["solder:wires", "solder:side:U1", "solder:side:IMU1", "check:joint:all", "check:short", "check:power-on", "check:polarity:BT1"]);
    expect(list.indexOf(rest[0])).toBeGreaterThan(firstEnd); expect(rest[0].boards!.map((b) => b.label)).toEqual(["2번", "3번", "4번"]);
  });
  it("그림은 그 기판의 구멍을 모두 짚는다", () => {
    const p = pods(), list = steps(p), side = list[at(list, "solder:side:U1")], scene = groupScene(p, list, side.unit)!.steps[side.id];
    expect(scene.labels.map((l) => l.lines[0]).sort()).toEqual(["3V3", "D4", "D5", "GND"]);
  });
});

describe("하던 기록", () => {
  const old = (p: LocalProject, ids: string[]) => { ensureBuildGuide(p); const s = emptyState(); for (const id of ids) s.results[id] = { status: "done", at: "2026-12-25T01:00:00.000Z", by: "person", attempts: 0 }; p.buildGuide!.state = s; p.buildGuide!.guide.basis = "old"; ensureBuildGuide(p); const v = viewBuildGuide(p); if (v.state !== "ready") throw new Error("blocked"); return new Map(v.sessions.flatMap((x) => x.steps).map((x) => [x.id, x])); };
  it("선 하나씩 끝낸 것이 표에 끝낸 줄로 남고, 한 구멍의 일부만 끝냈으면 그렇다고 알린다", () => {
    const v = old(pods(), ["solder:U1.3V3-IMU1.VCC@pod#1", "solder:U1.GND-IMU1.GND@pod#1"]);
    const board = v.get("solder:side:U1@pod#1")!, imu = v.get("solder:side:IMU1@pod#1")!, name = (s: typeof board, keys: string[]) => s.join!.holes.filter((h) => keys.includes(h.key)).map((h) => h.hole).sort();
    expect(board.status).toBe("todo"); expect(name(board, board.ticks!.on)).toEqual(["3V3", "GND"]); expect(name(imu, imu.ticks!.on)).toEqual(["VCC"]); expect(name(imu, imu.ticks!.half)).toEqual(["GND"]);
    expect(v.get("solder:wires@pod#1")!.ticks!.on.length).toBeGreaterThanOrEqual(2);
  });
  it("다 끝낸 대는 묶음도 끝난 것이고, 나머지 대의 기록은 한 대씩 남는다", () => {
    const wires = ["3V3-IMU1.VCC", "GND-IMU1.GND", "GND-IMU1.AD0", "D4-IMU1.SDA", "D5-IMU1.SCL"].map((x) => `solder:U1.${x}@pod#1`), v = old(pods(), [...wires, "check:joint:IMU1@pod#1", "again@pod#2", "battery@pod#2"]);
    for (const id of ["solder:wires", "solder:side:U1", "solder:side:IMU1", "check:joint:all"]) expect(v.get(`${id}@pod#1`)!.status, id).toBe("done");
    expect(v.get("check:short@pod#1")!.status).toBe("todo");
    const side = v.get("solder:side:U1@pod#rest")!; expect(side.status).toBe("todo"); expect(side.boards!.filter((b) => side.ticks!.on.includes(b.key)).map((b) => b.label)).toEqual(["2번"]);
  });
  it("막힌 선은 그 선이 든 묶음에 막힘으로 남는다", () => {
    const p = pods(); ensureBuildGuide(p); const id = "solder:U1.D4-IMU1.SDA@pod#1"; p.buildGuide!.state.results[id] = { status: "stuck", at: "x", by: "person", attempts: 0 };
    p.buildGuide!.state.stuck = [{ id: "k", stepId: id, symptomId: "bridge", symptomLabel: "옆 핀과 붙음", text: "", hasPhoto: false, at: "x", status: "open", firstAid: "떼요", adapted: "stopped" }]; p.buildGuide!.guide.basis = "old"; ensureBuildGuide(p);
    expect(p.buildGuide!.state.stuck[0].stepId).toBe("solder:wires@pod#1"); expect(p.buildGuide!.state.results["solder:wires@pod#1"].status).toBe("stuck");
  });
  it("한 줄씩 끝냈다고 적고 지운다. 단계는 넘어가지 않고, 없는 자리는 거절한다", () => {
    const p = pods(); ensureBuildGuide(p); const r = p.buildGuide!, id = "solder:side:U1@pod#1", key = r.guide.steps.find((s) => s.id === id)!.join!.holes[0].key;
    r.state = tickStep(r, id, key, true); expect(Object.keys(r.state.ticks!)).toEqual([key]); expect(r.state.results[id]).toBeUndefined();
    r.guide.basis = "old"; ensureBuildGuide(p); expect(p.buildGuide!.state.ticks).toHaveProperty([key]);
    expect(() => tickStep(p.buildGuide!, id, "hole:x", true)).toThrow(); expect(tickStep(p.buildGuide!, id, key, false).ticks).toEqual({});
    expect(recordStep(p.buildGuide!, id, "done", "person").results[id].status).toBe("done");
  });
  it("묻는 글에도 구멍 차례와 꼬는 법이 실린다", () => {
    const p = pods(); ensureBuildGuide(p); const r = p.buildGuide!, text = askText(r.guide, r.state, { stepId: "solder:side:IMU1@pod#1", text: "어느 구멍?" }, "q1");
    expect(text).toContain("구멍 차례:"); expect(text).toContain("함께 꼬아");
  });
});
