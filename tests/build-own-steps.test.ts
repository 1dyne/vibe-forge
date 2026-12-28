// 달그락이 만들기 가이드를 고치는 일: 더하기 · 옮기기 · 빼기 · 고쳐 쓰기 · 그대로 두기.
// 거절하지 않고 저장한 뒤 검사 결과를 사람에게 보인다. 설계가 바뀌어 가이드를 새로 만들어도 남는다.
import { describe, expect, it } from "vitest";
import { deriveBuildGuide, editSteps, effectiveSteps, emptyState, ensureBuildGuide, guideBrief, recordStep, serverSteps, stepDiagram, symptomsFor, viewBuildGuide, type EditInput } from "../apps/web/lib/build-guide";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import type { LocalProject } from "../apps/web/lib/project-types";
import { bandProject, samProject } from "./build-guide-fixtures";
import deskFixture from "./desk-robot.fixture.json";

const desk = () => structuredClone(deskFixture) as unknown as LocalProject;
let n = 0;
const edit = (p: LocalProject, ...edits: EditInput[]) => { ensureBuildGuide(p); const r = editSteps(p, serverSteps(p), p.buildGuide!.state, edits, () => `t${++n}`); p.buildGuide!.state = r.state; ensureBuildGuide(p); return r; };
const steps = (p: LocalProject) => effectiveSteps(p.buildGuide!.guide, p.buildGuide!.state);
const ids = (p: LocalProject) => steps(p).map((s) => s.id);
const codes = (p: LocalProject) => (p.buildGuide!.guide.findings ?? []).map((f) => f.code);
const inSessions = (p: LocalProject) => expect(p.buildGuide!.guide.sessions.flatMap((s) => s.stepIds)).toEqual(p.buildGuide!.guide.steps.map((s) => s.id));

describe("단계 더하기·옮기기", () => {
  it("종류를 자유롭게 적은 단계를 제자리에 넣고, 화면이 비지 않는다", () => {
    const p = samProject(); ensureBuildGuide(p);
    const first = ids(p)[1];
    const r = edit(p, { op: "add", key: "grease", after: first, step: { title: "베어링에 윤활유 바르기", action: "베어링 두 개에 윤활유를 한 방울씩 떨어뜨려요.", lines: Array.from({ length: 12 }, (_, i) => `${i + 1}번째로 할 일이에요. ${"자세한 설명 ".repeat(10)}`), kind: "윤활하기", tools: ["윤활유"] } }, { op: "add", after: first, step: { title: "닦기", action: "남은 것을 닦아요." } });
    expect(r.added.map((a) => a.id)[0]).toBe("own:grease"); expect(r.missed).toEqual([]);
    const at = ids(p).indexOf(first);
    expect(ids(p).slice(at + 1, at + 3)).toEqual(r.added.map((a) => a.id));
    const s = steps(p)[at + 1];
    expect(s).toMatchObject({ kind: "윤활하기", keep: true }); expect(s.lines).toHaveLength(12);
    expect(stepDiagram(s)).toContain("<path"); expect(symptomsFor(s).length).toBeGreaterThan(0);
    const scene = buildScene(p as never, steps(p) as never)!; expect(scene.steps["own:grease"]).toBeTruthy();
    inSessions(p); expect(steps(p).find((x) => x.id === "prepare")!.tools).toContain("윤활유");
    expect(viewBuildGuide(p).state).toBe("ready"); expect(codes(p)).toEqual([]);
    p.buildGuide!.state = recordStep(p.buildGuide!, "own:grease", "done", "person"); expect(p.buildGuide!.state.results["own:grease"].status).toBe("done");
  });
  it("더한 배선 단계의 핀은 회로에서 읽고, 회로에 없는 선은 저장하고 꼭 볼 것으로 알린다", () => {
    const p = samProject(), net = p.build!.blueprint.nets.find((x) => x.members.length > 1)!;
    const other = p.build!.blueprint.nets.find((x) => x !== net)!;
    edit(p, { op: "add", key: "ok", step: { title: "선 한 번 더", action: "선을 이어요.", kind: "wire", wires: [{ from: net.members[0], to: net.members[1] }] } });
    expect(steps(p).find((s) => s.id === "own:ok")!.connections[0].net).toBe(net.name); expect(codes(p)).not.toContain("wire_not_in_circuit");
    edit(p, { op: "add", key: "bad", step: { title: "없는 선", action: "선을 이어요.", kind: "wire", wires: [{ from: net.members[0], to: other.members[1] }, { from: "ZZ9.A", to: other.members[1] }] } });
    const f = p.buildGuide!.guide.findings!.find((x) => x.code === "wire_not_in_circuit")!;
    expect(f).toMatchObject({ level: "must", stepId: "own:bad" }); expect(f.message).toContain("회로에 없어요");
    const view = viewBuildGuide(p); expect(view.state === "ready" && view.findings?.length).toBeGreaterThan(0); expect(guideBrief(p)).toContain("꼭 볼 것");
  });
  it("전원을 넣은 뒤로 옮긴 합선 확인은 옮긴 대로 두고 알린다", () => {
    const p = samProject({ withAssembly: true, unprepared: true }); ensureBuildGuide(p);
    const short = ids(p).find((x) => x.startsWith("check:short"))!, on = steps(p).find((s) => s.check?.how === "power_on")!.id;
    expect(short && on, ids(p).join()).toBeTruthy();
    edit(p, { op: "move", id: short, after: on });
    expect(ids(p).indexOf(short)).toBe(ids(p).indexOf(on) + 1); expect(codes(p)).toContain("check_after_power"); inSessions(p);
    edit(p, { op: "restore", id: short }); expect(codes(p)).toEqual([]); expect(p.buildGuide!.state.edits).toBeUndefined();
  });
});

describe("빼기: 안전 단계는 뺀 대로 두고 꼭 알린다", () => {
  it("전원 넣기 전 확인을 빼면 사람 화면에 보이고 되돌릴 수 있다", () => {
    const p = desk(); ensureBuildGuide(p); const before = JSON.stringify(steps(p)), short = ids(p).find((x) => x.startsWith("check:short"))!;
    edit(p, { op: "remove", id: short, why: "이미 했어요" });
    expect(ids(p)).not.toContain(short);
    expect(p.buildGuide!.guide.findings![0]).toMatchObject({ code: "safety_step_removed", level: "must", restore: short });
    expect(viewBuildGuide(p).state).toBe("ready");
    edit(p, { op: "restore", id: "all" }); expect(JSON.stringify(steps(p))).toBe(before); expect(p.buildGuide!.guide.findings).toBeUndefined();
  });
  it("자르기 전에 전원을 빼라는 말을 지우면 알린다", () => {
    const p = desk(); ensureBuildGuide(p);
    const cut = steps(p).find((s) => (s.lines ?? []).some((l) => /콘센트에서|USB를 뽑|전원을 (빼|다)/.test(l)) && s.kind !== "check")!;
    edit(p, { op: "rewrite", id: cut.id, step: { action: "니퍼로 날개를 잘라요." } });
    const now = steps(p).find((s) => s.id === cut.id)!; expect(now.action).toBe("니퍼로 날개를 잘라요."); expect(now.lines).toBeUndefined();
    expect(codes(p)).toContain("unplug_dropped");
  });
  it("확인 단계를 모두 빼도 화면이 비지 않는다", () => {
    const p = samProject(); ensureBuildGuide(p);
    edit(p, ...steps(p).filter((s) => s.kind === "check").map((s) => ({ op: "remove" as const, id: s.id })));
    expect(steps(p).some((s) => s.kind === "check")).toBe(false); expect(viewBuildGuide(p).state).toBe("ready"); expect(codes(p)).toContain("safety_step_removed");
  });
  it("배선 단계를 빼면 이어지지 않은 선을 알려 준다. 새 단계가 이으면 사라진다", () => {
    const p = samProject(); ensureBuildGuide(p); const w = steps(p).find((s) => s.kind === "wire" || s.kind === "solder")!;
    edit(p, { op: "remove", id: w.id }); expect(codes(p)).toContain("wire_missing");
    edit(p, { op: "add", before: ids(p).find((x) => x.startsWith("check:"))!, step: { title: "한 번에 잇기", action: "선을 이어요.", kind: w.kind, wires: w.connections.map((c) => ({ from: `${c.from.ref}.${c.from.pin}`, to: `${c.to.ref}.${c.to.pin}` })) } });
    expect(codes(p)).not.toContain("wire_missing"); expect(codes(p)).not.toContain("wire_not_in_circuit");
  });
  it("안 되는 한 가지가 나머지를 막지 않고, 마지막 단계는 남긴다", () => {
    const p = samProject(); const r = edit(p, { op: "remove", id: "없는 단계" }, { op: "rewrite", id: "prepare", step: { title: "준비물 모으기" } });
    expect(r.missed).toHaveLength(1); expect(r.done).toHaveLength(1); expect(steps(p)[0].title).toBe("준비물 모으기");
    edit(p, ...ids(p).map((id) => ({ op: "remove" as const, id }))); expect(steps(p)).toHaveLength(1);
  });
});

describe("다시 만들어도 남는다", () => {
  it("회로가 바뀌어 가이드를 새로 만들어도 고친 것이 남고, 옆 단계가 사라지면 그다음 자리에 선다", () => {
    const p = samProject(); ensureBuildGuide(p); const w = steps(p).filter((s) => s.connections.length);
    edit(p, { op: "add", key: "mine", after: w[1].id, step: { title: "선 묶기", action: "선을 케이블타이로 묶어요.", kind: "묶기" } }, { op: "keep", id: w[0].id }, { op: "rewrite", id: w[0].id, step: { title: "내가 쓴 이름" } });
    const gone = w[1].connections[0].to; const basis = p.buildGuide!.guide.basis;
    p.build!.blueprint.nets = p.build!.blueprint.nets.map((x) => ({ ...x, members: x.members.filter((m) => m !== `${gone.ref}.${gone.pin}`) }));
    ensureBuildGuide(p);
    expect(p.buildGuide!.guide.basis).not.toBe(basis); expect(ids(p)).not.toContain(w[1].id);
    expect(ids(p)[ids(p).indexOf("own:mine") - 1]).toBe(w[0].id); expect(steps(p).find((s) => s.id === w[0].id)).toMatchObject({ title: "내가 쓴 이름", keep: true }); inSessions(p);
  });
  it("그대로 둔 단계는 회로에서 그 선이 사라져도 남고, 회로에 없다고 알린다", () => {
    const p = samProject(); ensureBuildGuide(p); const w = steps(p).find((s) => s.connections.length === 1)!, c = w.connections[0].to;
    edit(p, { op: "keep", id: w.id });
    p.build!.blueprint.nets = p.build!.blueprint.nets.map((x) => ({ ...x, members: x.members.filter((m) => m !== `${c.ref}.${c.pin}`) })); ensureBuildGuide(p);
    expect(ids(p)).toContain(w.id); expect(codes(p)).toContain("wire_not_in_circuit");
  });
  it("고친 것이 없으면 가이드에 자리도 없고 지문도 그대로다", () => {
    for (const make of [samProject, bandProject, desk]) { const p = make(), plain = deriveBuildGuide(p, {}, "t"); p.buildGuide = { guide: plain, state: emptyState() }; const again = deriveBuildGuide(p, {}, "t"); expect(again).toEqual(plain); expect("findings" in again).toBe(false); }
  });
});

describe("조립 가이드의 '그대로 두기'", () => {
  const all = (p: LocalProject) => { ensureBuildGuide(p); return steps(p); };
  it("서버가 배선 단계를 한 가닥씩 나누거나 글을 바꾸지 않는다", () => {
    const p = desk(), i = p.assembly!.steps.findIndex((s) => s.wires.length >= 2 && !s.prepared); expect(i).toBeGreaterThanOrEqual(0);
    const s = p.assembly!.steps[i], title = "내가 정한 순서로 화면과 센서 선을 한꺼번에 잇는 단계", action = "네 가닥을 색끼리 묶어 한 번에 꽂아요."; Object.assign(s, { title, action, easy: undefined, keep: true });
    const mine = all(p).find((x) => x.id === `asm:${i + 1}`)!;
    expect(mine).toMatchObject({ title, action, keep: true }); expect(mine.connections.length).toBe(s.wires.filter((w) => w.from.split(".")[0] !== w.to.split(".")[0]).length);
    expect(all(p).filter((x) => x.id.startsWith(`asm:${i + 1}:`))).toEqual([]);
    expect(viewBuildGuide(p).state).toBe("ready"); expect(all(p).some((x) => x.id.startsWith("check:short"))).toBe(true);
  });
  it("모든 단계를 그대로 두면 쓴 제목이 모두 쓴 순서로 나온다", () => {
    for (const make of [desk, () => samProject({ withAssembly: true, unprepared: true })]) {
      const p = make(); for (const s of p.assembly!.steps) s.keep = true;
      const got = all(p).filter((x) => /^asm:\d+$/.test(x.id)).map((x) => Number(x.id.slice(4))), titles = all(p).map((x) => x.title);
      for (const s of p.assembly!.steps) expect(titles, s.title).toContain(s.title);
      expect(got.length).toBe(p.assembly!.steps.length); expect(viewBuildGuide(p).state).toBe("ready");
      buildScene(p as never, all(p) as never);
    }
  });
});
