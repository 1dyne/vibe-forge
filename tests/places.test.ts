import { describe, expect, it } from "vitest";
import { deriveBuildGuide, emptyState, ensureBuildGuide, planRepeat, recordStep, tickStep, viewBuildGuide } from "../apps/web/lib/build-guide";
import { boardWho, otherBoard } from "../apps/web/lib/board-identity";
import { firmwareRows, rowNamed } from "../apps/web/lib/firmware-devices";
import { addFlash } from "../apps/web/lib/firmware-notes";
import { nowBrief } from "../apps/web/lib/now-brief";
import type { LocalProject } from "../apps/web/lib/project-types";
import { batchWho, namePlaces, placeForms, placeOf, placesOf, placeText, shortPlaces, withPlace } from "../apps/web/lib/unit-places";
import { LEG_PARTS, legsProject } from "./legs-fixture";

const T = "2026-12-28T00:00:00.000Z", REST = "repeat@leg#rest", POWER = "repeat@leg#power";
const ready = (p: LocalProject) => { ensureBuildGuide(p); const v = viewBuildGuide(p); if (v.state !== "ready") throw new Error(v.code); return v; };
const names = (p: LocalProject) => placesOf(p).map((x) => placeText(x));
const leg = (p: LocalProject) => p.build!.blueprint.units!.find((u) => u.id === "leg")!;
const confirm = (p: LocalProject) => { for (const f of placeForms(p)) if (f.ask) namePlaces(p, f.unitId, Object.fromEntries(f.rows.map((r) => [r.id, r.name])), T); return p; };
/** 조건이 맞을 때까지 지금 단계를 끝낸다 */
const doUntil = (p: LocalProject, stop: (id: string) => boolean) => { for (let i = 0; i < 80; i++) { const s = ready(p).current!.step; if (stop(s.id)) return s; const r = p.buildGuide!; for (const u of s.again?.units ?? []) r.state = tickStep(r, s.id, `${s.repeat!.battery ? "made" : "safe"}:${u.key}`, true, T); r.state = recordStep(r, s.id, "done", "person", undefined, T); } throw new Error("멈추지 않아요"); };

describe("자리 이름", () => {
  it("확인하기 전에는 짐작을 이름으로 쓰지 않는다: 번호로 부르고, 확인할 목록만 낸다", () => {
    const p = legsProject(); expect(names(p).slice(0, 4)).toEqual(["다리 센서 1번", "다리 센서 2번", "다리 센서 3번", "다리 센서 4번"]);
    const [a, b] = placeForms(p); expect(a).toMatchObject({ unitId: "leg", ask: true, from: "order" }); expect(a.rows.map((r) => r.name)).toEqual(LEG_PARTS); expect(b.rows.map((r) => r.name)).toEqual(["꼬리 위 센서", "꼬리 끝 센서"]);
    const v = ready(p); expect(JSON.stringify([v.sessions, v.places])).not.toContain("왼쪽 앞다리"); expect(nowBrief(p)).toContain("아직 확인하지 않았다"); expect(nowBrief(p)).not.toContain("왼쪽 앞다리");
  });
  it("확인하면 이름표·설정·번호 파일에 함께 적히고, 번호와 설정값은 그대로다. 끝낸 기록도 남는다", () => {
    const p = legsProject(); doUntil(p, (id) => id === "flash@leg#1"); const done = Object.keys(p.buildGuide!.state.results); p.build!.artifacts = [{ id: "a", kind: "firmware", unitId: "leg", filename: "units/leg/unit_config.h", content: "old", createdAt: T } as never];
    namePlaces(p, "leg", { 1: LEG_PARTS[1], 2: LEG_PARTS[0], 3: LEG_PARTS[2], 4: LEG_PARTS[3] }, T);
    expect(leg(p).instances.map((i) => [i.id, i.label, i.settings.UNIT_ID])).toEqual([["1", LEG_PARTS[1], "1"], ["2", LEG_PARTS[0], "2"], ["3", LEG_PARTS[2], "3"], ["4", LEG_PARTS[3], "4"]]);
    expect(p.unitSetup!.leg.instances![0].label).toBe(LEG_PARTS[1]); expect(p.build!.artifacts[0].content).toContain(LEG_PARTS[0]);
    const v = ready(p), s = v.current!.step; expect(s.id).toBe("flash@leg#1"); expect(s.unit!.label).toBe("오른쪽 앞다리 센서 · 1번 · 모두 4대"); expect(s.unit!.no).toBe("1번"); expect(done.every((id) => p.buildGuide!.state.results[id]?.status === "done")).toBe(true);
    expect(v.names!.find((f) => f.unitId === "leg")!.ask).toBe(false); expect([s.action, ...(s.lines ?? [])].join(" ")).toContain("'오른쪽 앞다리 센서' 보드만 꽂고, 같은 카드에서 '올리기'를 눌러요. 번호 1번은 저절로 들어가요"); expect(placeText(placeOf(p, "leg", "2")!)).toBe("왼쪽 앞다리 센서(2번)");
    expect(nowBrief(p)).toContain("오른쪽 앞다리 센서 · 1번");
  });
  it("설정에 자리가 적혀 있으면 묻지 않고 쓴다. 이름표에 적힌 이름은 그것보다 먼저다", () => {
    const p = legsProject({ concept: null }); leg(p).instances.forEach((i, k) => { i.settings.BODY_PART = ["left_wrist", "right_wrist", "left_ankle", "right_ankle"][k]; });
    expect(names(p).slice(0, 2)).toEqual(["왼 손목 센서(1번)", "오른 손목 센서(2번)"]); expect(placeForms(p)[0].ask).toBe(false);
    leg(p).instances.forEach((i, k) => { i.label = ["왼쪽", "오른쪽", "위", "아래"][k]; }); expect(names(p)[0]).toBe("왼쪽 다리 센서(1번)");
  });
  it("메모에 번호와 자리가 적혀 있으면 그 짝을 먼저 내밀되, 그래도 확인받는다", () => {
    const p = legsProject(); leg(p).role = "1번은 오른쪽 뒷다리, 2번은 왼쪽 앞다리, 3번은 왼쪽 뒷다리, 4번은 오른쪽 앞다리";
    expect(placeForms(p)[0]).toMatchObject({ ask: true, from: "notes" }); expect(placeForms(p)[0].rows.map((r) => r.name)).toEqual([LEG_PARTS[3], LEG_PARTS[0], LEG_PARTS[2], LEG_PARTS[1]]);
  });
  it("대수가 안 맞으면 짝을 짓지 않고, 번호로 두기로 했으면 다시 묻지 않는다", () => {
    expect(placeForms(legsProject({ concept: LEG_PARTS.slice(0, 3) }))[0].ask).toBe(false);
    const p = legsProject(); ready(p); p.buildGuide!.state.placesKept = { leg: true }; expect(placeForms(p).map((f) => f.ask)).toEqual([false, true]);
  });
  it("같은 이름 둘과 없는 번호는 받지 않는다", () => {
    const p = legsProject(); expect(() => namePlaces(p, "leg", { 1: "앞", 2: "앞" }, T)).toThrow(/두 번/); expect(() => namePlaces(p, "leg", { 9: "앞" }, T)).toThrow(/번호/); expect(() => namePlaces(p, "pad", { 1: "앞" }, T)).toThrow();
  });
  it("여럿을 짧게 말한다", () => {
    expect(batchWho("포드", [{ label: "2번" }, { label: "3번" }])).toBe("포드 2"); expect(batchWho("다리 센서", [{ label: "왼쪽 앞다리 센서", no: "1번" }, { label: "오른쪽 앞다리 센서", no: "2번" }, { label: "꼬리 센서 1번" }, { label: "꼬리 센서 2번" }])).toBe("앞다리 2 · 꼬리 2");
    const p = confirm(legsProject()); expect(shortPlaces(placesOf(p))).toBe("앞다리 2 · 뒷다리 2 · 꼬리 위 · 꼬리 끝 · 조종기 · 수신기"); expect(shortPlaces(placesOf(legsProject({ extras: false })))).toBe("다리 센서 4 · 꼬리 센서 2".replace(/ 센서/g, ""));
  });
});

describe("펌웨어 자리와 꽂힌 보드", () => {
  it("줄마다 자리 이름과 번호가 있고, 이름으로도 번호로도 찾는다", () => {
    const rows = firmwareRows(confirm(legsProject())); expect(rows.map((r) => `${r.label}${r.no ? ` ${r.no}` : ""}`)).toEqual([...LEG_PARTS.map((n, i) => `${n} ${i + 1}번`), "꼬리 위 센서 1번", "꼬리 끝 센서 2번", "조종기", "수신기"]);
    for (const ask of ["오른쪽 앞다리 센서", "오른쪽 앞다리 센서 · 2번", "오른쪽 앞다리 센서(2번)", "다리 센서 2번"]) expect(rowNamed(rows, ask), ask).toMatchObject({ unitId: "leg", instance: "2" });
  });
  it("꽂힌 보드가 다르면 그 자리의 이름으로 말한다. 확인 전에는 번호다", () => {
    const say = (p: LocalProject) => otherBoard(boardWho(p, ["fw=0.1.0 leg unit=2"]), { unitId: "leg", instance: "3" }); expect(say(legsProject())).toBe("다리 센서 2번"); expect(say(confirm(legsProject()))).toBe("오른쪽 앞다리 센서 · 2번");
    expect(withPlace(confirm(legsProject()), { unitId: "leg", instance: "2", label: "x" }).label).toBe("오른쪽 앞다리 센서 · 2번"); expect(withPlace(legsProject(), { label: "보드" }).label).toBe("보드");
  });
  it("올리고 아직 답하지 않은 것은 코드가 남은 것이고, 됐어요를 누르면 바로 다음 보드다", () => {
    const p = confirm(legsProject()); doUntil(p, (id) => id === "flash@leg#2"); addFlash(p, { id: "f", version: "0.1.0", at: T, board: "b", method: "web", by: "person", ok: true, unitId: "leg", instance: "2", check: { state: "seen", at: T } } as never);
    const code = () => ready(p).places!.find((r) => r.key === "leg#2")!.code; expect(ready(p).current!.step.id).toBe("flash@leg#2"); expect(code()).toBe("todo"); p.firmware!.flashes.at(-1)!.check!.answer = "ok"; expect(ready(p).current!.step.id).toBe("flash@leg#3"); expect(code()).toBe("done"); expect(ready(p).batch!.done).toBe(1);
  });
});

describe("도구별로 몰아서", () => {
  it("먼저 하나를 끝까지 → 납땜을 모두 → 코드를 모두 → 전지를 모두 → 켜 보기", () => {
    const steps = deriveBuildGuide(legsProject()).steps, ids = steps.map((s) => s.id), at = (id: string) => { expect(ids).toContain(id); return ids.indexOf(id); };
    const runs = steps.map((s) => s.batch).filter((b, i, all) => b && b !== all[i - 1]); expect(runs).toEqual(["first", "solder", "code", "power", "check"]);
    // 첫 대: 합선 확인 → 전원 → 코드 → 확인 → 극성 → 전지, 그 뒤에야 나머지
    const first = ["check:short@leg#1", "check:power-on@leg#1", "flash@leg#1", "check:together@leg#1", "check:polarity:BT1@leg#1", REST].map(at); expect([...first].sort((a, b) => a - b)).toEqual(first);
    // 인두를 쓰는 일이 끝난 뒤에 코드를 올린다. 새 코드는 첫 대에서 확인하고 다음 대로 간다
    expect(at("solder:U3.D1-BTN3.1@pad")).toBeLessThan(at("flash@leg#2")); const codes = ids.slice(at("flash@leg#2"), at(POWER)); expect(codes.filter((id) => id.startsWith("flash@"))).toEqual(["flash@leg#2", "flash@leg#3", "flash@leg#4", "flash@tail#1", "flash@tail#2", "flash@pad", "flash@base"]); expect(at("check:together@tail#1")).toBeLessThan(at("flash@tail#2"));
    expect(new Set(ids).size).toBe(ids.length); const cell = steps[at(POWER)].repeat!; expect(cell.stages[0].safety).toBe(true); expect(cell.stages[0].lines[0]).toContain("USB를 뽑아요");
  });
  it("서로 잇는 것이 없는 화분 셋도 된다: 몸에 차는 물건이 아니다", () => {
    const p = legsProject({ extras: false, tail: 0, concept: null }), u = leg(p); Object.assign(u, { name: "화분 센서", count: 3, instances: ["창가", "부엌", "책상"].map((label, i) => ({ id: `p${i}`, label, settings: {} })) });
    const v = ready(p); expect(v.places!.map((r) => `${r.name} ${r.no}`)).toEqual(["창가 1번", "부엌 2번", "책상 3번"]); expect(v.sessions.flatMap((s) => s.steps).find((s) => s.turnOn)!.action).toContain("3대를 하나씩 켜고");
  });
  it("묶음이 끝나면 무엇이 됐고 무엇이 남았는지 한 줄로 말한다", () => {
    const p = confirm(legsProject()); expect(ready(p).batch).toMatchObject({ id: "first" }); expect(ready(p).batch!.ended).toBeUndefined();
    doUntil(p, (id) => id === REST); expect(ready(p).batch!.ended).toEqual({ title: "하나 완성", places: "왼쪽 앞다리 센서", left: "납땜 · 코드 올리기 · 전지 · 켜 보기" });
    doUntil(p, (id) => id === "flash@leg#2"); const b = ready(p).batch!; expect(b.title).toBe("코드 올리기"); expect(b.items.map((x) => x.name)).toEqual([...LEG_PARTS.slice(1), "꼬리 위 센서", "꼬리 끝 센서", "조종기", "수신기"]);
    expect(b.ended).toEqual({ title: "납땜 끝", places: "오른쪽 앞다리 · 뒷다리 2 · 꼬리 위 · 꼬리 끝 · 조종기", left: "코드 올리기 · 전지 · 켜 보기" });
    p.buildGuide!.state = recordStep(p.buildGuide!, "flash@leg#2", "done", "person", undefined, T); expect(ready(p).batch).toMatchObject({ done: 1 }); expect(ready(p).batch!.ended).toBeUndefined();
  });
  it("자리마다의 진행: 납땜만 한 것, 안전 테스트까지 한 것, 켜 본 것을 가른다", () => {
    const p = confirm(legsProject()); doUntil(p, (id) => id === REST); const r = p.buildGuide!, row = (k: string) => { const x = ready(p).places!.find((y) => y.key === k)!; return [x.solder, x.safety, x.code, x.on, x.stepId]; };
    expect(row("leg#1")).toEqual(["done", "done", "done", "todo", "check:all@link"]); r.state = tickStep(r, REST, "sold:leg#2", true, T); expect(row("leg#2")).toEqual(["done", "todo", "todo", "todo", REST]);
    r.state = tickStep(r, REST, "safe:leg#2", true, T); expect(row("leg#2")).toEqual(["done", "done", "todo", "todo", "flash@leg#2"]); r.state = tickStep(r, REST, "sold:leg#2", false, T); expect(row("leg#2").slice(0, 2)).toEqual(["todo", "todo"]);
    expect(row("base")).toEqual(["none", "none", "todo", "todo", "flash@base"]);
    doUntil(p, (id) => id === "check:all@link"); p.buildGuide!.state = tickStep(p.buildGuide!, "check:all@link", "on:tail#1", true, T); expect(row("tail#1")[3]).toBe("done"); expect(row("tail#2")[3]).toBe("todo"); expect(ready(p).current!.step.ticks!.on).toEqual(["on:tail#1"]);
  });
});

describe("하던 만들기", () => {
  /** 예전 가이드: 카드 한 장에서 안전 테스트와 전지를 함께 했다 */
  const before = (p: LocalProject) => { ensureBuildGuide(p); const g = p.buildGuide!.guide, rest = g.steps.find((s) => s.id === REST)!; rest.repeat = { ...rest.repeat!, battery: true }; g.steps = g.steps.filter((s) => s.id !== POWER); g.basis = "old"; p.buildGuide!.state = emptyState(T); return p.buildGuide!; };
  const did = { status: "done" as const, at: T, by: "person" as const, attempts: 0 };
  it("한 대마다의 표시와 끝낸 단계가 그대로다. 한 일을 다시 시키지 않는다", () => {
    const p = legsProject(), r = before(p); for (const s of r.guide.steps) { if (s.batch !== "first") break; r.state.results[s.id] = did; } r.state.ticks = { "safe:leg#2": T, "made:leg#2": T, "safe:leg#3": T, "made:leg#3": T, "safe:leg#4": T }; Object.assign(r.state.results, Object.fromEntries(["flash@leg#2", "flash@pad", "check:together@pad"].map((id) => [id, did])));
    const v = ready(p), by = new Map(v.sessions.flatMap((s) => s.steps).map((s) => [s.id, s])); expect(v.current!.step.id).toBe(REST); expect(by.get(REST)!.again).toMatchObject({ made: 3, total: 5 }); expect(by.get(POWER)!.again).toMatchObject({ made: 2, total: 5 }); for (const id of ["flash@leg#1", "flash@leg#2", "flash@pad"]) expect(by.get(id)!.status).toBe("done");
  });
  it("다 끝낸 카드는 둘 다 끝난 것이고, 까닭을 적고 건너뛴 카드는 둘 다 건너뛴 것이다", () => {
    const keys = ["leg#2", "leg#3", "leg#4", "tail#1", "tail#2"], a = legsProject(), r = before(a); r.state.results[REST] = did; r.state.ticks = Object.fromEntries(keys.flatMap((k) => [[`safe:${k}`, T], [`made:${k}`, T]])); ready(a); expect(a.buildGuide!.state.results[POWER].status).toBe("done");
    const b = legsProject(); before(b).state.results[REST] = { ...did, status: "skipped", note: "이미 만들었어요" }; ready(b); expect(b.buildGuide!.state.results[POWER]).toMatchObject({ status: "skipped", note: "이미 만들었어요" });
  });
  it("오늘은 둘만: 만든 것의 코드와 전지까지만 하고, 안전 테스트를 안 한 것에는 전지를 시키지 않는다", () => {
    const p = legsProject(); doUntil(p, (id) => id === REST); const r = p.buildGuide!; r.state = planRepeat(r, REST, 2, T); for (const k of ["leg#2", "leg#3"]) r.state = tickStep(r, REST, `safe:${k}`, true, T); r.state = recordStep(r, REST, "done", "person", undefined, T);
    const seen: string[] = []; let s = doUntil(p, (id) => { seen.push(id); return id === POWER; }); expect(seen).toContain("flash@leg#3"); expect(seen).not.toContain("flash@leg#4"); expect(s.again).toMatchObject({ until: 2, made: 0, total: 5 });
    expect(() => tickStep(r, POWER, "made:leg#4", true, T)).toThrow(/안전 테스트를 먼저/); expect(() => tickStep(r, POWER, "safe:leg#4", true, T)).toThrow();
    for (const k of ["leg#2", "leg#3"]) p.buildGuide!.state = tickStep(p.buildGuide!, POWER, `made:${k}`, true, T); p.buildGuide!.state = recordStep(p.buildGuide!, POWER, "done", "person", undefined, T); s = doUntil(p, (id) => id === REST || id === "check:all@link"); expect(s.id).toBe(REST);
  });
});
