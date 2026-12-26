import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeMesh, parseStl } from "@dalgeurak/print-check";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import { deriveBuildGuide } from "../apps/web/lib/build-guide/guide";
import { designChecks, designChecksBrief } from "../apps/web/lib/checkers";
import { designNote } from "../apps/web/lib/checkers/tool-hooks";
import { checkHousing, housingFiles } from "../apps/web/lib/housing";
import { bodyProblems, bodyShape, printPieces } from "../apps/web/lib/housing-body";
import { buildRegion, housingMakeSummary } from "../apps/web/lib/housing-solid";
import type { LocalProject } from "../apps/web/lib/project-types";

// 만들기 단계가 말하는 구멍은 파일에 있어야 한다: 조립하는 몸체의 두 쪽·나사·서보·선 구멍과, 만들기 전에 고칠 것.
const load = (name: string): LocalProject => { const raw = JSON.parse(readFileSync(new URL(`./${name}.fixture.json`, import.meta.url), "utf8")); return raw.project ?? raw; };
const robot = load("desk-robot");
/** 검사가 짚은 것을 고친 같은 로봇: 몸통을 넓혀 서보 사이를 떼고, 팔꿈치 서보를 실제 크기로 적고 팔을 키웠다 */
function fixed(): LocalProject {
  const p = structuredClone(robot), f = p.productForm!, shape = (i: number, size: number[], position: number[]) => Object.assign(f.shape[i], { size, position }), inner = (ref: string, position: number[], size?: number[]) => Object.assign(f.internals.find((n) => n.ref === ref)!, { position, ...(size ? { size } : {}) });
  shape(0, [110, 100, 40], [0, 0, 0]); shape(3, [90, 56, 74], [0, 0, 40]); shape(4, [76, 58, 60], [0, 0, 122]);
  shape(5, [18, 18, 36], [59, 0, 72]); shape(6, [16, 16, 32], [59, 0, 42]); shape(7, [40, 18, 46], [-70, 0, 60]); shape(8, [16, 16, 30], [-70, 0, 28]);
  inner("SRV2", [35.5, 0, 78]); inner("SRV3", [-35.5, 0, 78]); inner("SRV1", [0, 0, 90]); inner("SRV4", [-70, 0, 55], [23, 12, 29]); inner("DISP1", [0, 24, 146]);
  f.features.find((x) => x.linkedRef === "DISP1")!.position[2] = 152;
  return p;
}
/** 무게추를 띄우고, 보드를 벽에 세우고, USB 구멍까지 낸 로봇 */
function sound(): LocalProject {
  const p = fixed(), f = p.productForm!, at = (ref: string) => f.internals.find((n) => n.ref === ref)!;
  Object.assign(at("U1"), { size: [14, 52, 28], position: [-45, -20, 8] }); at("BB1").position = [12, 14, 15]; at("C1").position = [12, 14, 26];
  f.features.push({ name: "USB 구멍", kind: "port", facing: "back", position: [-45, -50, 22], size: [14, 10], linkedRef: "U1" });
  return p;
}
const meshOf = (stl: Uint8Array) => { const r = parseStl(stl); if (!r.ok) throw new Error(r.error); return r.mesh; };
/** 파일을 꿰뚫은 구멍의 수: 닫힌 덩어리의 오일러 수에서 */
const throughHoles = (stl: Uint8Array) => { const m = meshOf(stl), id = new Map<string, number>(), at = (i: number) => { const k = [0, 1, 2].map((j) => Math.round(m.positions[i * 3 + j] * 1000)).join(); if (!id.has(k)) id.set(k, id.size); return id.get(k)!; }, edges = new Set<string>(); let faces = 0; for (let i = 0; i < m.indices.length; i += 3) { const t = [0, 1, 2].map((j) => at(m.indices[i + j])); if (new Set(t).size < 3) continue; faces++; for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) edges.add([Math.min(t[a], t[b]), Math.max(t[a], t[b])].join()); } return 1 - (id.size - edges.size + faces) / 2; };
const textOf = (p: LocalProject) => deriveBuildGuide(p).steps.filter((s) => s.phase === "body").flatMap((s) => [s.action, ...(s.lines ?? []), s.mistake ?? "", s.doneLook]).join("\n");

describe("출력 파일에 계획의 구멍을 낸다 (책상 로봇)", () => {
  it("몸통과 머리는 앞뒤 두 쪽, 팔은 다는 조각마다 하나씩 나오고, 구멍 없는 한 덩어리 STL은 함께 두지 않는다", () => {
    const ids = housingFiles(robot).map((f) => f.id);
    expect(ids).toEqual(["housing:base:body-1", "housing:body:body-a", "housing:body:body-b", "housing:head:body-a", "housing:head:body-b", "housing:arm:body-1", "housing:arm:body-2", "housing:arm:body-3"]);
    const own = structuredClone(robot); own.workflow = { ...own.workflow, profile: { ...own.workflow?.profile, printerAccess: "own" } } as never; // 집에서 뽑으면 떼는 단계가 있다
    expect(deriveBuildGuide(own).steps.find((s) => s.kind === "print_collect")!.doneLook).toBe("8조각이 다 있어요.");
  });
  it.each([["그대로", robot], ["고친 뒤", fixed()]])("모든 조각이 닫힌 한 덩어리다: %s", async (_n, p) => {
    for (const r of p.housing!.regions) for (const x of (await buildRegion(p, r.id))!.pieces) { const m = analyzeMesh(meshOf(x.stl)); expect([m.openEdges, m.nonManifoldEdges, m.inconsistentEdges], `${r.name} ${x.label}`).toEqual([0, 0, 0]); expect(x.findings.filter((f) => f.severity === "blocked"), `${r.name} ${x.label}`).toEqual([]); }
    expect((await housingMakeSummary(p)).every((r) => !r.blocked && r.pieces.length)).toBe(true);
  });
  it("꿰뚫은 구멍의 수가 계획과 같다", async () => {
    const p = fixed(), [back, front] = (await buildRegion(p, "body"))!.pieces, base = (await buildRegion(p, "base"))!.pieces[0];
    expect(throughHoles(front.stl)).toBe(4 + 1 + 2); // 두 쪽 나사 4, 거리 센서 창, 받침에 거는 나사 2
    expect(throughHoles(back.stl)).toBe(3 + 3 + 2); // 서보 3, 선 구멍 3(머리·옆·바닥), 받침에 거는 나사 2
    expect(throughHoles(base.stl)).toBe(1); // 전원 단자. 나사 기둥은 막힌 구멍이다
  });
  it("가르는 자리는 서보를 비켜 가고, 나사 기둥과 선 구멍은 부품과 겹치지 않는다", () => {
    for (const p of [robot, fixed()]) {
      const s = bodyShape(p)!, body = s.regions.get("body")!;
      expect(body.seamScrews).toHaveLength(4); expect(s.regions.get("head")!.seamScrews).toHaveLength(2); expect(body.joins.get("base")).toHaveLength(4); expect([...body.ears].sort()).toEqual(["SRV1", "SRV2", "SRV3"]);
      for (const q of s.layout.parts.values()) if (q.region === "body" && q.shaft) expect(q.box.max[1]).toBeLessThan(body.seam!.at);
      for (const q of s.layout.parts.values()) for (const o of s.layout.way(q.region, q)) { expect(o.in.length, o.name).toBeGreaterThan(0); for (const x of s.layout.parts.values()) if (o.in.includes(x.region)) expect([0, 1, 2].every((k) => o.at[k] - o.size[k] / 2 < x.box.max[k] && o.at[k] + o.size[k] / 2 > x.box.min[k]), `${o.name} ${x.name}`).toBe(false); }
    }
  });
});

describe("만들기 전에 고칠 것을 알린다", () => {
  const codes = (p: LocalProject) => bodyProblems(p).map((x) => `${x.code}:${x.refs.join("+")}`);
  it("좁은 팔꿈치, 맞닿은 서보, 넘치는 부품을 짚는다", () => {
    expect(codes(robot)).toEqual(expect.arrayContaining(["body-part-fit:SRV1", "body-part-fit:SRV4", "body-part-fit:C1", "body-parts-touch:SRV1+SRV2", "body-parts-touch:SRV1+SRV3", "body-servo-size:SRV4", "body-screw-blocked:SRV4+SRV3", "body-feature-missing:arm"].map((x) => (x.startsWith("body-screw") ? "body-screw-blocked:SRV3+SRV4" : x))));
  });
  it("형태·하우징을 저장할 때 돌려주는 설계 검사에 함께 나오고, 저장을 막지는 않는다", () => {
    const dc = designChecks(robot); expect(dc.tolerance!.findings.filter((f) => f.ruleId.startsWith("body-")).every((f) => f.severity === "warning" && f.fix)).toBe(true);
    expect(designNote(robot, ["print", "tolerance"])).toMatch(/한 번 봐 주세요.*[\s\S]*이렇게 고쳐요/); expect(designChecksBrief(dc).tolerance!.findings.some((f) => f.text.includes("고개 서보와 왼 어깨 서보가 맞닿아요"))).toBe(true);
    for (const f of bodyProblems(robot)) expect(`${f.text} ${f.fix}`).not.toMatch(/undefined|[a-z]{3,}|\(으\)로/);
  });
  it("쇠 무게추가 보드에 닿을 자리, 핀이 아래인 보드를 눕힌 자리, 막힌 USB 단자를 짚는다", () => {
    expect(codes(fixed())).toEqual(["body-weight-touch:WT1+BB1", "body-board-flat:U1", "body-usb-closed:U1"]);
  });
  it("셋까지 고친 설계에는 할 말이 없다", () => { expect(bodyProblems(sound())).toEqual([]); });
  it("상상하기·준비하기·만들기가 함께 쓰는 조각 이름은 파일과 수가 같다", () => {
    for (const p of [robot, fixed()]) { const names = printPieces(p).map((x) => x.name); expect(names).toEqual(["엉덩이 받침", "몸통 뒤쪽 조각", "몸통 앞쪽 조각", "머리 뒤쪽 조각", "머리 앞쪽 조각", ...names.slice(5)]); expect(names).toHaveLength(8); const first = deriveBuildGuide(p).steps[0]; for (const n of names) expect([first.action, ...(first.lines ?? [])].join(" ")).toContain(n); }
  });
  it("USB 구멍이 있으면 몸을 닫은 뒤의 코드 올리기가 그 구멍을 말한다", () => {
    const flash = (p: LocalProject) => deriveBuildGuide(p).steps.find((s) => s.closed)!.closed!.lines.join(" ");
    expect(flash(sound())).toMatch(/USB 구멍/); expect(flash(fixed())).toMatch(/나사 4개를 풀고 .*떼요/);
  });
  it("몸통에 든 부품을 받침에 안 들어간다고 하지 않는다", () => { expect(checkHousing(robot.housing!, robot).warnings.filter((w) => /엉덩이 받침 안에/.test(w))).toEqual([]); });
});

describe("단계는 파일에 있는 것만 말한다", () => {
  it("구멍이 없으면 막혔어요를 누르라고 하지 않는다", () => { for (const p of [robot, fixed(), load("robot-breadboard")]) expect(textOf(p)).not.toMatch(/막혔어요|안 보이면|구멍이 없(거나|으면)/); });
  it("귀의 나사 구멍이 없는 팔꿈치 서보는 테이프로, 구멍을 낸 설계에서는 나사로 고정한다", () => {
    const step = (p: LocalProject) => deriveBuildGuide(p).steps.find((s) => s.views?.some((v) => v.do === "mount" && v.refs?.includes("SRV4")))!;
    expect(step(robot).lines!.join(" ")).toMatch(/양면테이프/); expect(step(robot).lines!.join(" ")).not.toMatch(/나사/); expect(step(robot).tools).toEqual(["양면테이프"]);
    expect(step(fixed()).lines!.join(" ")).toMatch(/나사를 하나씩, 모두 2개/); expect(step(fixed()).tools).toEqual(["드라이버"]);
  });
  it("나사 구멍을 낼 수 없는 모양이면 나사와 두 쪽을 말하지 않는다", () => {
    const p = structuredClone(robot); p.productForm!.shape[3].primitive = "cylinder";
    expect(bodyProblems(p).some((x) => x.code === "body-feature-missing" && x.refs[0] === "body")).toBe(true);
    const steps = deriveBuildGuide(p).steps.filter((s) => s.regionId === "body"), text = steps.flatMap((s) => [s.action, ...(s.lines ?? [])]).join("\n");
    expect(text).not.toMatch(/출력물에 난 구멍|뒤쪽 조각|앞쪽 조각/); expect(text).toMatch(/양면테이프/);
  });
  it("올린 외형 파일은 무엇이 뚫렸는지 모르므로 '출력물에 난 구멍'이라고 하지 않는다", () => {
    const p = structuredClone(robot); p.uploads = [{ id: "u1", name: "body.stl", regionId: "body", bytes: 1 }] as never;
    expect(bodyShape(p)!.regions.has("body")).toBe(false); expect(deriveBuildGuide(p).steps.filter((s) => s.regionId === "body").flatMap((s) => s.lines ?? []).join(" ")).not.toMatch(/출력물에 난 구멍/);
  });
  it("그림의 나사는 파일의 구멍 자리에 있다", () => {
    const steps = deriveBuildGuide(robot).steps, scene = buildScene(robot, steps), body = bodyShape(robot)!.regions.get("body")!;
    const bolts = (id: string) => scene.steps[id].stage!.lines![1]!.items.filter((i) => i.id.startsWith("bolt-"));
    expect(bolts("housing:body:join:2").map((i) => i.at)).toEqual(body.joins.get("base")!.map((s) => s.at));
    expect(bolts("housing:body:join:3").map((i) => [i.at[0], i.at[2]])).toEqual(body.seamScrews.map((s) => [s.at[0], s.at[2]]));
  });
});
