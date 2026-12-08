import { describe, expect, it } from "vitest";
import { appendFileSync } from "node:fs";
import { analyzeMesh, parseStl, type IndexedMesh } from "@dalgeurak/print-check";
import { loadKernel } from "../apps/web/lib/mockup-stl";
import { hollowedLines, jointLines } from "../apps/web/lib/uploads/hollow";
import { addJoint, JOINT_RULES } from "../apps/web/lib/uploads/hollow-joint";
import { makeHollow, toManifold, type HollowBuild, type HollowOptions } from "../apps/web/lib/uploads/hollow-make";
import type { HollowJoint } from "../apps/web/lib/uploads/types";
import { dumbbell, finned, sphere, torus } from "./hollow-mesh";

// 속을 비워 가른 두 쪽의 맞춤 턱과 핀(lib/uploads/hollow-joint.ts).
// 시험 모양: 공, 원환체, 가는 목으로 이은 두 공, 얇은 판이 달린 상자, 울퉁불퉁한 덩어리.
// 조각은 내보낸 STL 바이트를 다시 읽어, 만든 코드와 따로 도형 엔진으로 맞대 본다.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Lip = Extract<HollowJoint["lip"], { ok: true }>;
type Pins = Extract<HollowJoint["pins"], { ok: true }>;
const FDM = { kind: "fdm" as const, nozzleMm: 0.4 };
const JOINT = { asked: "auto" as const, clearanceMm: 0.2, clearanceFrom: "region" as const };
const K = { x: 0, y: 1, z: 2 } as const;

const read = (stl: Uint8Array) => { const r = parseStl(stl); if (!r.ok) throw new Error(r.error); const s = analyzeMesh(r.mesh); return { mesh: r.mesh, stats: s, closed: s.openEdges === 0 && s.nonManifoldEdges === 0 && s.inconsistentEdges === 0 }; };
const make = (mesh: IndexedMesh, split: NonNullable<HollowOptions["split"]>, more: Partial<HollowOptions> = {}) => makeHollow(mesh, { wallMm: 2, split, joint: JOINT, process: FDM, ...more });

/** 두 조각을 다시 읽어 맞대 본다: 겹친 부피, 옆으로 밀었을 때, 곧게 들었을 때, 반 바퀴 돌렸을 때 */
async function mate(r: HollowBuild, pivot?: [number, number, number]) {
  const split = r.summary.split as { ok: true; axis: "x" | "y" | "z"; atMm: number };
  const k = K[split.axis], a1 = (k + 1) % 3, a2 = (k + 2) % 3;
  const a = read(r.halves![0]), b = read(r.halves![1]);
  const A = await toManifold(a.mesh), B = await toManifold(b.mesh);
  const vol = (x: any) => { const v = x.volume() as number; x.delete(); return v; };
  const move = (d: number[]) => { const moved = B.translate(d); const v = vol(A.intersect(moved)); moved.delete(); return v; };
  const dir = (axis: number, by: number) => { const d = [0, 0, 0]; d[axis] = by; return d; };
  const c = r.summary.joint!.clearanceMm ?? 0.2;
  const out = {
    a, b, at: split.atMm, k,
    /** 조각 a가 가른 자리 위로 올라온 높이, 조각 b가 가른 자리 아래로 내려온 깊이 */
    rise: a.stats.bbox.max[k] - split.atMm, dip: split.atMm - b.stats.bbox.min[k],
    overlap: move([0, 0, 0]),
    sideways: [move(dir(a1, 2 * c)), move(dir(a1, -2 * c)), move(dir(a2, 2 * c)), move(dir(a2, -2 * c))],
    lifted: move(dir(k, 1)),
    flipped: 0
  };
  if (pivot) {
    // 가르는 방향을 축으로 반 바퀴: 축에 수직인 두 좌표를 pivot에 대해 뒤집는다
    const n1 = [0, 0, 0], n2 = [0, 0, 0], shift = [0, 0, 0];
    n1[a1] = 1; n2[a2] = 1; shift[a1] = 2 * pivot[a1]; shift[a2] = 2 * pivot[a2];
    const m1 = B.mirror(n1), m2 = m1.mirror(n2), turned = m2.translate(shift);
    out.flipped = vol(A.intersect(turned)); m1.delete(); m2.delete(); turned.delete();
  }
  A.delete(); B.delete();
  return out;
}
const lipOf = (r: HollowBuild) => { const l = r.summary.joint!.lip; if (!l.ok) throw new Error(`턱이 없어요: ${l.why}`); return l as Lip; };
const pinsOf = (r: HollowBuild) => { const p = r.summary.joint!.pins; if (!p.ok) throw new Error(`핀이 없어요: ${p.why}`); return p as Pins; };
const mid = (p: Pins): [number, number, number] => [0, 1, 2].map((c) => (p.atMm[0][c] + p.atMm[1][c]) / 2) as [number, number, number];
/** 울퉁불퉁한 덩어리: 공의 반지름을 방향마다 다르게 늘였다 (단면이 대칭이 아니다) */
async function lumpy(r: number, segments = 96): Promise<IndexedMesh> {
  const { Manifold: M } = await loadKernel();
  const body = M.sphere(r, segments).warp((v: number[]) => { const th = Math.atan2(v[1], v[0]), s = 1 + 0.12 * Math.sin(3 * th + 0.4) + 0.06 * Math.cos(5 * th) + 0.05 * (v[2] / r); v[0] *= s; v[1] *= s * 0.85; });
  const m = body.getMesh(), positions: number[] = [];
  for (let i = 0; i < m.vertProperties.length / m.numProp; i++) positions.push(m.vertProperties[i * m.numProp], m.vertProperties[i * m.numProp + 1], m.vertProperties[i * m.numProp + 2]);
  return { positions, indices: Array.from(m.triVerts as ArrayLike<number>) };
}

describe("맞춤 턱: 벽 단면의 고리를 따라 한쪽은 돌출, 다른 쪽은 홈", () => {
  it("공: 아래쪽 조각에 턱이 서고 위쪽 조각에 홈이 파인다. 맞대면 겹치지 않고, 옆으로 밀면 걸리고, 곧게는 빠진다", async () => {
    const r = await make(await sphere(20), { axis: "z", atMm: 0 });
    const j = r.summary.joint!, lip = lipOf(r);
    expect(j).toMatchObject({ applied: true, clearanceMm: 0.2, clearanceFrom: "region", fellBack: [] });
    // 벽 2mm = 바깥 벽 0.9 + 끼움 여유 0.2 + 턱 0.9
    expect(lip).toMatchObject({ onPiece: "a", widthMm: 0.9, flankMm: 0.9, thinGaps: 0 });
    expect([2, 4]).toContain(lip.heightMm);
    // 가른 둘레는 반지름 20인 원이고, 핀 자리 말고는 모두 턱이 있다
    expect(lip.seamMm).toBeGreaterThan(2 * Math.PI * 20 * 0.98);
    expect(lip.coveredMm + lip.pinGapMm).toBeGreaterThan(0.97 * lip.seamMm);
    const m = await mate(r, mid(pinsOf(r)));
    expect(m.a.closed && m.b.closed).toBe(true);
    expect(m.a.stats.shells).toHaveLength(1);
    expect(m.b.stats.shells).toHaveLength(1);
    // 턱과 핀이 가른 자리 위로 올라와 있고, 위쪽 조각은 가른 자리 아래로 내려오지 않는다
    expect(m.rise).toBeGreaterThanOrEqual(lip.heightMm - 0.02);
    expect(m.dip).toBeLessThan(0.02);
    expect(m.overlap).toBeLessThan(1e-3);
    for (const v of m.sideways) expect(v).toBeGreaterThan(1e-3);
    expect(m.lifted).toBeLessThan(1e-3);
    // 조각의 기록(다시 읽어 잰 값)이 파일과 같다
    expect(r.summary.pieces.map((p) => p.piece)).toEqual(["whole", "a", "b"]);
    expect(r.summary.pieces[1].volumeMm3).toBeCloseTo(m.a.stats.signedVolume, 0);
    expect(r.summary.pieces[2].volumeMm3).toBeCloseTo(m.b.stats.signedVolume, 0);
    expect(r.summary.pieces.every((p) => p.closed && !p.findings.some((f) => f.severity === "blocked"))).toBe(true);
    // 한 덩어리 파일은 턱 없이 그대로다
    expect(read(r.whole).stats.signedVolume).toBeCloseTo(r.summary.shellMm3, 0);
    expect(j.checks.join(" ")).toContain("홈 바깥의 벽");
    expect(j.checks.join(" ")).toContain("겹친 부피 0mm³");
  }, 60_000);

  it("원환체: 겉 윤곽이 두 개(바깥 원과 가운데 구멍)여도 둘 다 따라간다. 관을 가로지르게 갈라도 된다", async () => {
    const flat = await make(await torus(30, 10), { axis: "z", atMm: 0 });
    const lip = lipOf(flat);
    expect(lip.seamMm).toBeGreaterThan(2 * Math.PI * (40 + 20) * 0.98);
    expect(lip.coveredMm + lip.pinGapMm).toBeGreaterThan(0.95 * lip.seamMm);
    expect(lip.thinGaps).toBe(0);
    const m = await mate(flat);
    expect(m.a.closed && m.b.closed).toBe(true);
    expect(m.overlap).toBeLessThan(1e-3);
    expect(m.sideways.every((v) => v > 1e-3)).toBe(true);
    expect(m.lifted).toBeLessThan(1e-3);
    // 가로 방향으로 가르면 단면이 떨어진 원 두 개다. 가르는 방향이 높이가 아니어도 좌표가 제자리로 돌아온다
    const across = await make(await torus(30, 10), { axis: "x", atMm: 0 });
    const lip2 = lipOf(across), m2 = await mate(across, mid(pinsOf(across)));
    expect(lip2.seamMm).toBeGreaterThan(2 * 2 * Math.PI * 10 * 0.97);
    expect(m2.a.closed && m2.b.closed).toBe(true);
    // 반으로 가른 원환체는 조각마다 한 덩어리(C자 모양)다
    expect(m2.a.stats.shells).toHaveLength(1);
    expect(m2.rise).toBeGreaterThanOrEqual(lip2.heightMm - 0.02);
    expect(m2.a.stats.bbox.min[0]).toBeCloseTo(-40, 0);
    expect(m2.overlap).toBeLessThan(1e-3);
    expect(m2.sideways.every((v) => v > 1e-3)).toBe(true);
    expect(m2.lifted).toBeLessThan(1e-3);
    expect(m2.flipped).toBeGreaterThan(1e-3);
  }, 90_000);

  it("가는 목으로 이은 두 공: 목처럼 벽이 기운 구간은 턱을 끊고, 끊은 곳과 길이를 결과에 적는다", async () => {
    const r = await make(await dumbbell(15, 4, 40), { axis: "z", atMm: 0 });
    const lip = lipOf(r);
    expect(lip.thinGaps).toBeGreaterThanOrEqual(1);
    expect(lip.thinGapMm).toBeGreaterThan(5);
    // 끊긴 곳은 두 공 사이(가로 15~25mm)다
    const thin = lip.gaps.filter((g) => g.why === "thin");
    expect(thin.length).toBe(lip.thinGaps);
    for (const g of thin) { expect(g.atMm[0]).toBeGreaterThan(10); expect(g.atMm[0]).toBeLessThan(30); }
    expect(lip.coveredMm).toBeLessThan(lip.seamMm - lip.thinGapMm + 1);
    const m = await mate(r);
    expect(m.a.closed && m.b.closed).toBe(true);
    expect(m.overlap).toBeLessThan(1e-3);
    const lines = jointLines(r.summary.joint!, "아래쪽 조각", "위쪽 조각").join("\n");
    expect(lines).toContain(`턱을 끊은 구간이 ${lip.thinGaps}곳`);
    expect(hollowedLines({ ...r.summary, id: "x", bytes: 1, sha256: "", madeAt: "", wallFrom: "person" }).join("\n")).toContain("맞춤 턱: 아래쪽 조각의 가른 면에");
    // 목을 가로질러 가르면(지름 8mm) 핀과 덧살이 들어갈 자리가 없다. 넣지 않고 이유를 적는다
    const neck = await make(await dumbbell(15, 4, 40), { axis: "x", atMm: 20 });
    const pins = neck.summary.joint!.pins;
    expect(pins.ok).toBe(false);
    expect(!pins.ok && pins.why).toContain("자리가 두 곳이 안 돼요");
    expect(!pins.ok && pins.why).toContain("5·4·3mm");
    expect(lipOf(neck).coveredMm).toBeGreaterThan(20);
    expect((await mate(neck)).overlap).toBeLessThan(1e-3);
  }, 90_000);

  it("얇은 판이 달린 모양: 판을 따라 가르면 판에는 턱이 서지 못한다. 그 구간은 끊고 몸통에만 턱을 낸다", async () => {
    // 두께 2mm인 판의 가운데(세로 15mm)를 지나게 가른다. 판은 가른 면 양쪽으로 1mm씩이라 턱이 들어갈 깊이가 없다
    const r = await make(await finned(40, 30, 20, 2, 15), { axis: "y", atMm: 15 });
    const lip = lipOf(r);
    const thin = lip.gaps.filter((g) => g.why === "thin");
    expect(lip.thinGaps).toBeGreaterThanOrEqual(1);
    // 판의 둘레(양옆 15mm씩과 윗변 24mm)가 끊긴 구간이다
    expect(thin[0].lengthMm).toBeGreaterThan(45);
    expect(thin[0].atMm[2]).toBeGreaterThan(20);
    expect(lip.coveredMm).toBeGreaterThan(60);
    const m = await mate(r, mid(pinsOf(r)));
    expect(m.a.closed && m.b.closed).toBe(true);
    expect(m.overlap).toBeLessThan(1e-3);
    expect(m.sideways.every((v) => v > 1e-3)).toBe(true);
    expect(m.lifted).toBeLessThan(1e-3);
    // 판 쪽(높이 22mm 위)에는 가른 자리를 넘어온 것이 없다
    const top = m.a.mesh.positions.filter((_, i) => i % 3 === 1 && m.a.mesh.positions[i + 1] > 22);
    expect(Math.max(...top)).toBeLessThan(m.at + 0.02);
  }, 60_000);

  it("벽이 턱을 담기에 얇으면 턱을 넣지 않고 이유와 필요한 벽 두께를 말한다. 노즐을 모르면 확인하지 못했다고 적는다", async () => {
    // 벽 1mm, 끼움 여유 0.3mm: 턱과 바깥 벽이 0.35mm씩이라 노즐 0.4mm의 한 줄(0.45mm)보다 얇다
    const thin = await make(await sphere(20), { axis: "z", atMm: 0 }, { wallMm: 1, joint: { ...JOINT, clearanceMm: 0.3 } });
    const lip = thin.summary.joint!.lip;
    expect(lip.ok).toBe(false);
    expect(!lip.ok && lip.why).toContain("0.35mm");
    expect(!lip.ok && lip.why).toContain("벽을 1.2mm 이상");
    // 벽 2mm에 끼움 여유 0.4mm: 0.8mm씩이라 뽑히지만 두 줄 두께(0.9mm)보다 얇다고 알린다
    const weak = await make(await sphere(20), { axis: "z", atMm: 0 }, { joint: { ...JOINT, clearanceMm: 0.4 } });
    expect(lipOf(weak).weak).toContain("약할 수 있어요");
    expect(lipOf(await make(await sphere(20), { axis: "z", atMm: 0 })).weak).toBeNull();
    // 노즐 지름이 없으면 그 검사를 통과로 치지 않는다
    const unknown = await make(await sphere(20), { axis: "z", atMm: 0 }, { process: { kind: "fdm" } });
    expect(lipOf(unknown).weak).toContain("노즐 지름을 몰라서");
  }, 90_000);
});

describe("맞춤 핀: 두 개 이상, 뒤집어 끼우지 못하게", () => {
  it("공: 벽이 얇아서 안벽에 덧살을 붙여 핀 둘을 세운다. 두 핀의 가운데가 단면의 가운데에서 비켜 있어 반 바퀴 돌리면 걸린다", async () => {
    const r = await make(await sphere(20), { axis: "z", atMm: 0 });
    const pins = pinsOf(r);
    expect(pins).toMatchObject({ count: 2, bosses: 2, flipBlocked: true });
    expect(JOINT_RULES.pinMm).toContain(pins.diameterMm);
    expect(pins.heightMm).toBe(pins.diameterMm);
    expect(pins.holeMm).toBeCloseTo(pins.diameterMm + 2 * 0.2, 5);
    expect(pins.holeDepthMm).toBe(pins.heightMm + JOINT_RULES.holeExtraMm);
    expect(pins.offCenterMm).toBeGreaterThanOrEqual(pins.diameterMm - 0.01);
    // 두 핀은 덧살이 겹치지 않을 만큼 떨어져 있고, 겉면 안에 있다
    const [p, q] = pins.atMm;
    expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThan(pins.bossMm + 1);
    for (const at of pins.atMm) expect(Math.hypot(at[0], at[1]) + pins.diameterMm / 2 + 0.2).toBeLessThan(20 - 0.85 * 2);
    const m = await mate(r, mid(pins));
    // 핀이 턱보다 높이 올라와 있다
    expect(m.rise).toBeCloseTo(Math.max(pins.heightMm, lipOf(r).heightMm), 1);
    expect(m.flipped).toBeGreaterThan(1e-3);
    expect(r.summary.joint!.checks.join(" ")).toContain("끼워지지 않아요");
    expect(jointLines(r.summary.joint!, "아래쪽 조각", "위쪽 조각").join("\n")).toContain("덧살을 2곳");
  }, 60_000);

  it("핀만 넣어도 맞물린다(턱 없이). 핀 구멍 둘레에 벽이 남는지 확인한 기록이 있다", async () => {
    const hollow = await makeHollow(await sphere(20), { wallMm: 2, split: { axis: "z", atMm: 0 }, process: FDM });
    const solid = await sphere(20);
    const made = await addJoint({ solid: { positions: solid.positions.map(Math.fround), indices: solid.indices }, whole: read(hollow.whole).mesh, axis: "z", atMm: (hollow.summary.split as any).atMm, wallMm: 2, clearanceMm: 0.2, flatMm3: [hollow.summary.pieces[1].volumeMm3, hollow.summary.pieces[2].volumeMm3], process: FDM, name: "공", only: "pins" });
    expect(made.joint.lip.ok).toBe(false);
    expect(made.joint.pins.ok).toBe(true);
    expect(made.joint.checks.join(" ")).toContain("핀 구멍 둘레의 벽");
    expect(made.joint.checks.join(" ")).toContain("네 방향 가운데 4곳");
    expect(read(made.halves[0]).closed && read(made.halves[1]).closed).toBe(true);
  }, 60_000);

  it("덧살이 안 부품 자리를 막으면 핀을 줄이거나 빼고 그렇게 적는다", async () => {
    const hollow = await makeHollow(await sphere(20), { wallMm: 2, split: { axis: "z", atMm: 0 }, process: FDM });
    const solid = await sphere(20);
    const seen: number[] = [];
    const made = await addJoint({ solid: { positions: solid.positions.map(Math.fround), indices: solid.indices }, whole: read(hollow.whole).mesh, axis: "z", atMm: (hollow.summary.split as any).atMm, wallMm: 2, clearanceMm: 0.2, flatMm3: [hollow.summary.pieces[1].volumeMm3, hollow.summary.pieces[2].volumeMm3], process: FDM, name: "공", bossesFit: (bosses) => { seen.push(bosses[0].radiusMm); return false; } });
    expect(seen.length).toBe(JOINT_RULES.pinMm.length);
    expect(made.joint.pins.ok).toBe(false);
    expect(!made.joint.pins.ok && made.joint.pins.why).toContain("안 부품 묶음이 들어갈 자리가 없어져요");
    expect(made.joint.lip.ok).toBe(true);
    // 속 비우기에서: 빈 속에 빠듯하게 들어가는 부품 상자가 있으면 덧살을 뺀 빈 속으로 다시 본다
    const roomy = await make(await sphere(20), { axis: "z", atMm: 0 }, { needMm: [10, 8, 6] });
    expect(roomy.summary.fit.verdict).toBe("fits");
    expect(pinsOf(roomy).diameterMm).toBe(5);
    const tight = await make(await sphere(20), { axis: "z", atMm: 0 }, { needMm: [18, 18, 18] });
    expect(tight.summary.fit.verdict).toBe("fits");
    const tp = tight.summary.joint!.pins;
    expect(tp.ok ? tp.diameterMm < 5 : tp.why.includes("안 부품 묶음")).toBe(true);
  }, 90_000);

  it("울퉁불퉁한 덩어리(대칭이 아닌 단면): 턱이 둘레를 따라가고, 핀 둘이 서고, 반 바퀴 돌려서는 끼워지지 않는다", async () => {
    const r = await make(await lumpy(30), { axis: "z", atMm: 2 });
    const lip = lipOf(r), pins = pinsOf(r);
    expect(r.summary.joint!.fellBack).toEqual([]);
    expect(lip.coveredMm + lip.pinGapMm).toBeGreaterThan(0.9 * lip.seamMm);
    expect(pins).toMatchObject({ count: 2, diameterMm: 5, flipBlocked: true });
    const m = await mate(r, mid(pins));
    expect(m.a.closed && m.b.closed).toBe(true);
    expect(m.overlap).toBeLessThan(1e-3);
    expect(m.sideways.every((v) => v > 1e-3)).toBe(true);
    expect(m.lifted).toBeLessThan(1e-3);
    expect(m.flipped).toBeGreaterThan(1e-3);
  }, 60_000);
});

describe("끼움 여유와 내려가기", () => {
  it("끼움 여유를 모르면 지어내지 않는다. 턱과 핀 없이 평평하게 가르고 무엇을 정해야 하는지 묻는다", async () => {
    const r = await makeHollow(await sphere(20), { wallMm: 2, split: { axis: "z", atMm: 0 }, process: FDM });
    const j = r.summary.joint!;
    expect(j).toMatchObject({ asked: "auto", applied: false, clearanceMm: null, clearanceFrom: null });
    expect(!j.lip.ok && j.lip.why).toContain("끼움 여유를 몰라서");
    expect(!j.lip.ok && j.lip.why).toContain("달그락이 대신 고르지 않아요");
    const a = read(r.halves![0]), b = read(r.halves![1]);
    expect(a.stats.bbox.max[2]).toBeLessThan(0.01);
    expect(a.stats.signedVolume + b.stats.signedVolume).toBeCloseTo(r.summary.shellMm3, 0);
    expect(r.summary.notes.join(" ")).toContain("가른 면은 평평하게 막혀 있어요");
    // 0도 값이 아니다(틈이 없으면 끼워지지 않는다)
    const zero = await makeHollow(await sphere(20), { wallMm: 2, split: { axis: "z", atMm: 0 }, joint: { ...JOINT, clearanceMm: 0 } });
    expect(zero.summary.joint).toMatchObject({ applied: false });
  }, 60_000);

  it("사람이 '턱 없이'를 고르면 끼움 여유가 있어도 평평하게 가른다", async () => {
    const r = await makeHollow(await sphere(20), { wallMm: 2, split: { axis: "z", atMm: 0 }, joint: { ...JOINT, asked: "none" }, process: FDM });
    expect(r.summary.joint).toMatchObject({ asked: "none", applied: false });
    expect(read(r.halves![0]).stats.bbox.max[2]).toBeLessThan(0.01);
    expect(jointLines(r.summary.joint!, "아래쪽 조각", "위쪽 조각")[0]).toContain("'턱 없이'를 골라서");
    // 가르지 않으면 턱 이야기가 없다
    expect((await makeHollow(await sphere(20), { wallMm: 2, joint: JOINT })).summary.joint).toBeUndefined();
  }, 60_000);

  it("턱과 핀을 넣은 조각이 검증에서 떨어지면 평평하게 가른 조각으로 내려가고, 떨어진 이유를 결과에 적는다", async () => {
    // 시험용으로 위쪽 조각에 홈과 구멍을 파지 않아 맞대면 겹치게 만든다
    const r = await makeHollow(await sphere(20), { wallMm: 2, split: { axis: "z", atMm: 0 }, joint: { ...JOINT, breakVerify: true }, process: FDM });
    const j = r.summary.joint!;
    expect(j.applied).toBe(false);
    expect(!j.lip.ok && j.lip.why).toContain("검증에서 떨어져서 평평하게 가른 조각을 냈어요");
    expect(!j.lip.ok && j.lip.why).toContain("겹치는 곳이 있어요");
    expect(j.fellBack.length).toBeGreaterThan(0);
    // 파일은 그래도 나온다: 닫힌 평평한 두 조각
    const a = read(r.halves![0]), b = read(r.halves![1]);
    expect(a.closed && b.closed).toBe(true);
    expect(a.stats.bbox.max[2]).toBeLessThan(0.01);
    expect(a.stats.signedVolume + b.stats.signedVolume).toBeCloseTo(r.summary.shellMm3, 0);
    expect(r.summary.split).toMatchObject({ ok: true });
    expect(jointLines(j, "아래쪽 조각", "위쪽 조각").join("\n")).toContain("검증에서 떨어진 것");
  }, 60_000);
});

describe("성능", () => {
  it("삼각형이 38만 개인 메시에 턱과 핀: 시간 상한 안에 끝나고, 도는 동안 다른 일이 끼어들 수 있다", async () => {
    const mesh = await sphere(40, 880);
    const rss0 = process.memoryUsage().rss;
    let longest = 0, last = performance.now(), peak = rss0;
    const beat = setInterval(() => { const t = performance.now(); longest = Math.max(longest, t - last); last = t; peak = Math.max(peak, process.memoryUsage().rss); }, 5);
    const started = performance.now();
    const r = await make(mesh, { axis: "z", atMm: 0 });
    clearInterval(beat);
    const took = performance.now() - started, stage = (name: string) => r.summary.timing.stages.find((s) => s.stage === name)?.ms ?? 0;
    peak = Math.max(peak, process.memoryUsage().rss);
    const line = `[맞춤 턱과 핀 성능] 삼각형 ${mesh.indices.length / 3}개 · 전체 ${Math.round(took)}ms · 평평하게 가르기 ${stage("두 쪽으로 가르기")}ms · 턱과 핀 ${stage("맞춤 턱과 핀")}ms · 가장 오래 붙잡은 시간 ${Math.round(longest)}ms · 메모리(RSS) 시작 ${Math.round(rss0 / 1e6)}MB, 가장 높을 때 ${Math.round(peak / 1e6)}MB · 조각 a ${r.summary.pieces[1].triangles}개(${(r.summary.pieces[1].bytes / 1e6).toFixed(1)}MB), b ${r.summary.pieces[2].triangles}개(${(r.summary.pieces[2].bytes / 1e6).toFixed(1)}MB)`;
    console.info(line);
    if (process.env.JOINT_PERF_OUT) appendFileSync(process.env.JOINT_PERF_OUT, line + "\n");
    expect(took).toBeLessThan(60_000);
    expect(lipOf(r).coveredMm + lipOf(r).pinGapMm).toBeGreaterThan(0.97 * lipOf(r).seamMm);
    expect(pinsOf(r)).toMatchObject({ count: 2, diameterMm: 5, flipBlocked: true });
    expect(r.summary.pieces.every((p) => p.closed)).toBe(true);
    // 턱과 핀이 조각의 삼각형을 크게 늘리지 않는다
    expect(r.summary.pieces[1].triangles).toBeLessThan(mesh.indices.length / 3);
  }, 180_000);
});
