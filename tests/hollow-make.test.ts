import { describe, expect, it, vi } from "vitest";
import { analyzeMesh, parseStl, type IndexedMesh } from "@dalgeurak/print-check";
import { buildBvh, HollowError, makeHollow, planGrid, pointTri2, splitClosed } from "../apps/web/lib/uploads/hollow-make";
import { box, dumbbell, finned, sphere, torus, toStl } from "./hollow-mesh";
import { BOX_FACES } from "./shape-mesh";

// 계산이 무거워 다른 테스트와 함께 돌면 기본 5초를 넘긴다. 느린 컴퓨터에서도 시간 때문에 떨어지지 않게 넉넉히 둔다.
vi.setConfig({ testTimeout: 60_000 });

// 올린 메시의 속을 서버가 비우는 계산(lib/uploads/hollow-make.ts): 닫힘, 부피, 벽 두께, 가르기, 상한.

const closedStl = (stl: Uint8Array) => {
  const r = parseStl(stl);
  if (!r.ok) throw new Error(r.error);
  const s = analyzeMesh(r.mesh);
  return { stats: s, mesh: r.mesh, closed: s.openEdges === 0 && s.nonManifoldEdges === 0 && s.inconsistentEdges === 0 };
};
const fail = async (run: Promise<unknown>) => { try { await run; } catch (error) { if (error instanceof HollowError) return error; throw error; } throw new Error("거절되지 않았어요"); };
/** 삼각형 좌표 9개씩 */
const triangles = (mesh: IndexedMesh) => { const out = new Float64Array(mesh.indices.length * 3); mesh.indices.forEach((v, i) => { for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.fround(mesh.positions[v * 3 + c]); }); return out; };

describe("가장 가까운 삼각형 찾기", () => {
  it("삼각형 묶음 나무로 잰 거리가 하나씩 다 재 본 거리와 같다", async () => {
    const mesh = await torus(30, 10, 48);
    const tri = triangles(mesh), bvh = buildBvh(tri);
    let seed = 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let i = 0; i < 300; i++) {
      const p = [rnd() * 100 - 50, rnd() * 100 - 50, rnd() * 40 - 20];
      let brute = Infinity;
      for (let t = 0; t < tri.length / 9; t++) brute = Math.min(brute, pointTri2(tri, t * 9, p[0], p[1], p[2]));
      expect(bvh.nearest2(p[0], p[1], p[2], Infinity)).toBeCloseTo(brute, 9);
      // 상한을 주면 그보다 먼 것은 상한으로 돌아온다
      expect(bvh.nearest2(p[0], p[1], p[2], 4)).toBeCloseTo(Math.min(brute, 4), 9);
    }
  });
  it("점에서 삼각형까지: 면 위, 모서리 밖, 꼭짓점 밖", () => {
    const t = new Float64Array([0, 0, 0, 4, 0, 0, 0, 4, 0]);
    expect(pointTri2(t, 0, 1, 1, 3)).toBeCloseTo(9);
    expect(pointTri2(t, 0, 2, -2, 0)).toBeCloseTo(4);
    expect(pointTri2(t, 0, -3, -4, 0)).toBeCloseTo(25);
    expect(pointTri2(t, 0, 4, 4, 0)).toBeCloseTo(8);
  });
});

describe("속 비우기: 닫힘·부피·벽 두께", () => {
  it("공: 빈 속이 반지름에서 벽을 뺀 공과 같고, 겉면은 올린 삼각형 그대로다", async () => {
    const mesh = await sphere(20);
    const r = await makeHollow(mesh, { wallMm: 2, split: { axis: "z", atMm: 0 }, needMm: [20, 15, 8] });
    const s = r.summary, whole = closedStl(r.whole);
    expect(whole.closed).toBe(true);
    expect(whole.stats.shells).toHaveLength(2);
    // 겉면: 파일의 앞쪽 삼각형이 올린 삼각형과 좌표까지 같다
    const src = toStl(mesh);
    expect(Buffer.from(r.whole.subarray(84, src.length)).equals(Buffer.from(src.subarray(84)))).toBe(true);
    const ideal = (4 / 3) * Math.PI * 18 ** 3;
    expect(Math.abs(s.cavityMm3 - ideal) / ideal).toBeLessThan(0.04);
    expect(Math.abs(s.cavityMm3 - s.cavityGridMm3) / s.cavityMm3).toBeLessThan(0.02);
    expect(s.shellMm3).toBeCloseTo(s.outerMm3 - s.cavityMm3, 0);
    expect(whole.stats.signedVolume).toBeCloseTo(s.shellMm3, 0);
    // 벽: 다시 잰 가장 얇은 곳이 정한 값 근처다
    expect(s.minWallMm).toBeGreaterThan(1.8);
    expect(s.minWallMm).toBeLessThan(2.4);
    expect(s.wallSamples).toBeGreaterThan(1000);
    expect(s.cavities).toBe(1);
    expect(s.cavityBoxMm.every((v) => Math.abs(v - 36) < 1)).toBe(true);
    expect(s.fit.verdict).toBe("fits");
    // 가른 두 조각: 닫혀 있고, 부피의 합이 가르기 전과 같고, 가른 자리에서 끝난다
    expect(s.split).toMatchObject({ ok: true, axis: "z" });
    const [a, b] = r.halves!.map(closedStl);
    expect(a.closed && b.closed).toBe(true);
    expect(a.stats.shells).toHaveLength(1);
    expect(a.stats.signedVolume + b.stats.signedVolume).toBeCloseTo(s.shellMm3, 0);
    expect(a.stats.bbox.max[2]).toBeCloseTo(0, 1);
    expect(b.stats.bbox.min[2]).toBeCloseTo(0, 1);
    expect(s.pieces.map((p) => p.piece)).toEqual(["whole", "a", "b"]);
    expect(s.pieces.every((p) => p.closed && p.openEdges === 0)).toBe(true);
    // 조각마다 메시 검사를 돌렸다
    expect(s.pieces.every((p) => Array.isArray(p.findings) && p.findings.some((f) => f.ruleId === "mesh-volume-estimate"))).toBe(true);
    expect(s.timing.triangles).toBe(2048);
  });

  it("원환체: 빈 속도 고리 모양이고 부피가 맞다", async () => {
    const r = await makeHollow(await torus(30, 10), { wallMm: 2, split: { axis: "z", atMm: 0 } });
    const s = r.summary;
    const ideal = 2 * Math.PI ** 2 * 30 * 8 ** 2;
    expect(Math.abs(s.cavityMm3 - ideal) / ideal).toBeLessThan(0.05);
    expect(s.cavities).toBe(1);
    expect(s.minWallMm).toBeGreaterThan(1.8);
    expect(closedStl(r.whole).closed).toBe(true);
    // 고리를 가운데에서 가르면 잘린 면이 고리 두 겹이다. 두 조각 모두 닫힌 한 덩어리다
    const halves = r.halves!.map(closedStl);
    expect(halves.every((h) => h.closed && h.stats.shells.length === 1)).toBe(true);
    expect(s.fit.verdict).toBe("no_parts");
  });

  it("오목한 모양(가는 목으로 이은 두 공): 목은 속이 찬 채로 남고 빈 방이 둘 생긴다", async () => {
    const r = await makeHollow(await dumbbell(15, 1.8, 40), { wallMm: 2, split: { axis: "y", atMm: 0 } });
    const s = r.summary;
    expect(s.cavities).toBe(2);
    const whole = closedStl(r.whole);
    expect(whole.closed).toBe(true);
    expect(whole.stats.shells).toHaveLength(3);
    expect(s.minWallMm).toBeGreaterThan(1.8);
    const ideal = 2 * (4 / 3) * Math.PI * 13 ** 3;
    expect(Math.abs(s.cavityMm3 - ideal) / ideal).toBeLessThan(0.05);
    expect(r.halves!.map(closedStl).every((h) => h.closed)).toBe(true);
    // 목이 굵으면 빈 방이 하나로 이어진다
    const joined = await makeHollow(await dumbbell(15, 6, 40), { wallMm: 2 });
    expect(joined.summary.cavities).toBe(1);
    expect(joined.halves).toBeNull();
    expect(joined.summary.split).toBeNull();
    expect(joined.summary.mode).toBe("whole");
  });

  it("얇은 판이 달린 모양: 판은 깨지지 않고 속이 찬 채로 남는다", async () => {
    const mesh = await finned(40, 30, 20, 1.2, 15);
    const r = await makeHollow(mesh, { wallMm: 2, split: { axis: "z", atMm: 10 } });
    const whole = closedStl(r.whole);
    expect(whole.closed).toBe(true);
    // 바깥 상자는 그대로(판 끝까지), 빈 속은 몸통 안에만 있다
    expect(whole.stats.bbox.max[2]).toBeCloseTo(35, 3);
    expect(r.summary.cavityBoxMm[2]).toBeLessThan(16.5);
    expect(r.summary.cavities).toBe(1);
    expect(r.summary.minWallMm).toBeGreaterThan(1.8);
    const ideal = 36 * 26 * 16;
    expect(Math.abs(r.summary.cavityMm3 - ideal) / ideal).toBeLessThan(0.05);
    expect(r.halves!.map(closedStl).every((h) => h.closed)).toBe(true);
  });

  it("상자: 평평한 면을 지나는 가르기도 닫힌 두 조각이 된다", async () => {
    const r = await makeHollow(await box(40, 30, 20), { wallMm: 2, split: { axis: "x", atMm: 20 }, needMm: [50, 20, 10] });
    const [a, b] = r.halves!.map(closedStl);
    expect(a.closed && b.closed).toBe(true);
    expect(a.stats.bbox.max[0]).toBeCloseTo(20, 1);
    expect(a.stats.signedVolume).toBeCloseTo(b.stats.signedVolume, -1);
    // 부품 상자가 빈 속(36 × 26 × 16)보다 길면 안 들어간다
    expect(r.summary.fit.verdict).toBe("short");
    expect(r.summary.fit.text).toContain("찾지 못했어요");
    // 돌려 넣으면 들어가는 상자
    const turned = await makeHollow(await box(40, 30, 20), { wallMm: 2, needMm: [10, 30, 12] });
    expect(turned.summary.fit.verdict).toBe("fits");
    expect(turned.summary.fit.text).toContain("돌려 넣은");
  });

  it("물 빼는 구멍: 값을 줄 때만 뚫고, 빈 속이 밖과 이어진 한 덩어리가 된다", async () => {
    const plain = await makeHollow(await sphere(20), { wallMm: 2 });
    expect(plain.summary.drain).toBeNull();
    const r = await makeHollow(await sphere(20), { wallMm: 2, drain: { diameterMm: 3, count: 2 } });
    const whole = closedStl(r.whole);
    expect(whole.closed).toBe(true);
    expect(whole.stats.shells).toHaveLength(1);
    expect(r.summary.drain).toMatchObject({ diameterMm: 3, holes: 2 });
    expect(r.summary.shellMm3).toBeLessThan(plain.summary.shellMm3);
    expect(r.summary.shellMm3).toBeGreaterThan(plain.summary.shellMm3 - 200);
    // 가르면서 구멍을 뚫으라고 하면 거절한다
    expect((await fail(makeHollow(await sphere(20), { wallMm: 2, split: { axis: "z", atMm: 0 }, drain: { diameterMm: 3, count: 1 } }))).message).toContain("한 덩어리에만");
  });
});

describe("거절", () => {
  it("닫히지 않은 메시, 덩어리가 여럿인 메시, 뒤집힌 메시", async () => {
    const full = await box(20, 20, 20);
    const open: IndexedMesh = { positions: full.positions, indices: full.indices.slice(0, (BOX_FACES.length - 2) * 3) };
    expect((await fail(makeHollow(open, { wallMm: 2 }))).message).toContain("닫힌 면이 아니라서");
    const far = await box(20, 20, 20);
    const two: IndexedMesh = { positions: [...full.positions, ...far.positions.map((v, i) => (i % 3 === 0 ? v + 50 : v))], indices: [...full.indices, ...far.indices.map((i) => i + full.positions.length / 3)] };
    expect((await fail(makeHollow(two, { wallMm: 2 }))).message).toContain("덩어리가 2개");
    const flipped: IndexedMesh = { positions: full.positions, indices: full.indices.flatMap((_, i, all) => (i % 3 === 0 ? [all[i], all[i + 2], all[i + 1]] : [])) };
    expect((await fail(makeHollow(flipped, { wallMm: 2 }))).message).toContain("뒤집혀");
  });
  it("벽이 너무 두껍거나 얇으면 만들지 않고 이유를 말한다", async () => {
    expect((await fail(makeHollow(await sphere(5), { wallMm: 3 }))).message).toMatch(/빈 공간이 (너무 작아요|생기지 않아요)/);
    expect((await fail(makeHollow(await box(40, 30, 3), { wallMm: 2 }))).message).toContain("빈 공간이 생기지 않아요");
    expect((await fail(makeHollow(await sphere(20), { wallMm: 0.3 }))).message).toContain("0.8mm");
    // 빈 방이 너무 작으면 메우고, 남는 방이 없으면 거절
    expect((await fail(makeHollow(await sphere(6), { wallMm: 4 }))).message).toMatch(/빈 공간이 (너무 작아요|생기지 않아요)/);
  });
  it("가르는 자리가 파일 밖이면 거절한다", async () => {
    expect((await fail(makeHollow(await sphere(20), { wallMm: 2, split: { axis: "z", atMm: 60 } }))).message).toContain("파일 밖");
  });
});

describe("상한", () => {
  it("격자 간격은 치수와 벽 두께에서 정하고, 점 수 상한을 넘으면 키운다", () => {
    const small = planGrid([0, 0, 0], [40, 40, 40], 2, 6_000_000);
    expect(small.grid.h).toBe(0.5);
    expect(planGrid([0, 0, 0], [40, 40, 40], 1, 6_000_000).grid.h).toBe(0.4);
    const big = planGrid([0, 0, 0], [150, 150, 150], 2, 6_000_000);
    expect(big.grid.h).toBeGreaterThan(0.5);
    expect(big.grid.h).toBeLessThanOrEqual(1);
    expect(big.grid.total).toBeLessThanOrEqual(6_000_000);
    // 벽 두께의 절반보다 성겨야 하면 거절
    expect(() => planGrid([0, 0, 0], [300, 300, 300], 2, 6_000_000)).toThrow(/격자 상한/);
  });
  it("상한 때문에 간격을 키우면 결과에 적는다", async () => {
    const r = await makeHollow(await sphere(20), { wallMm: 2, limits: { gridNodes: 150_000 } });
    expect(r.summary.grid.cellMm).toBeGreaterThan(r.summary.grid.wantedCellMm);
    expect(r.summary.grid.nodes).toBeLessThanOrEqual(150_000);
    expect(r.summary.notes.join(" ")).toContain("격자 한 칸을");
    expect(closedStl(r.whole).closed).toBe(true);
    expect(r.summary.minWallMm).toBeGreaterThan(1.7);
    const refused = await fail(makeHollow(await sphere(20), { wallMm: 2, limits: { gridNodes: 20_000 } }));
    expect(refused.code).toBe("limit");
  });
  it("안쪽 면의 삼각형이 상한을 넘으면 더 성기게 뽑고 벽을 조금 두껍게 잡는다. 그래도 넘으면 거절한다", async () => {
    const fine = await makeHollow(await sphere(20), { wallMm: 2 });
    const coarse = await makeHollow(await sphere(20), { wallMm: 2, limits: { innerTriangles: 12_000 } });
    expect(coarse.summary.grid.stride).toBeGreaterThan(fine.summary.grid.stride);
    expect(coarse.summary.pieces[0].triangles).toBeLessThan(fine.summary.pieces[0].triangles);
    expect(coarse.summary.pieces[0].triangles - 2048).toBeLessThanOrEqual(12_000);
    expect(coarse.summary.minWallMm).toBeGreaterThan(1.8);
    expect(closedStl(coarse.whole).closed).toBe(true);
    expect((await fail(makeHollow(await sphere(20), { wallMm: 2, limits: { innerTriangles: 500 } }))).code).toBe("limit");
  });
  it("큰 모양(150mm 상자): 격자 간격을 키워서라도 삼각형 상한 안에서 닫힌 껍데기를 낸다", async () => {
    const r = await makeHollow(await box(150, 150, 150), { wallMm: 2, split: { axis: "z", atMm: 75 } });
    expect(r.summary.grid.cellMm).toBeGreaterThan(0.5);
    expect(r.summary.grid.cellMm).toBeLessThanOrEqual(1);
    expect(r.summary.notes.join(" ")).toContain("격자 한 칸을");
    expect(r.summary.pieces.every((p) => p.closed)).toBe(true);
    expect(r.summary.pieces[0].triangles - 12).toBeLessThanOrEqual(160_000);
    expect(r.summary.minWallMm).toBeGreaterThan(1.8);
    const ideal = 146 ** 3;
    expect(Math.abs(r.summary.cavityMm3 - ideal) / ideal).toBeLessThan(0.03);
  }, 60_000);
  it("안쪽 면을 뽑는 두 방식: 사면체 방식으로 다시 뽑아도 닫혀 있고 빈 속이 같다. 삼각형은 더 많다", async () => {
    for (const mesh of [await sphere(20), await dumbbell(15, 1.8, 40)]) {
      const light = await makeHollow(mesh, { wallMm: 2 });
      const tets = await makeHollow(mesh, { wallMm: 2, tetsOnly: true });
      expect(light.summary.notes.join(" ")).not.toContain("사면체");
      expect(tets.summary.notes.join(" ")).toContain("사면체");
      expect(closedStl(tets.whole).closed).toBe(true);
      expect(tets.summary.cavities).toBe(light.summary.cavities);
      expect(tets.summary.pieces[0].triangles).toBeGreaterThan(light.summary.pieces[0].triangles * 2);
      expect(Math.abs(tets.summary.cavityMm3 - light.summary.cavityMm3) / light.summary.cavityMm3).toBeLessThan(0.03);
      expect(tets.summary.minWallMm).toBeGreaterThan(1.8);
    }
  }, 60_000);
  it("시간 상한을 넘으면 멈추고 알린다", async () => {
    const e = await fail(makeHollow(await sphere(30, 256), { wallMm: 2, limits: { timeMs: 30 } }));
    expect(e.code).toBe("limit");
    expect(e.message).toContain("시간 상한");
  });
  it("삼각형이 38만 개인 메시: 시간 상한 안에 끝나고, 도는 동안 다른 일이 끼어들 수 있다", async () => {
    const mesh = await sphere(40, 880);
    expect(mesh.indices.length / 3).toBeGreaterThan(380_000);
    let beats = 0, longest = 0, last = performance.now();
    const beat = setInterval(() => { const t = performance.now(); longest = Math.max(longest, t - last); last = t; beats++; }, 5);
    const stages: string[] = [];
    const started = performance.now();
    const r = await makeHollow(mesh, { wallMm: 2, split: { axis: "z", atMm: 0 }, onProgress: (stage) => { if (stages.at(-1) !== stage) stages.push(stage); } });
    clearInterval(beat);
    const took = performance.now() - started;
    console.info(`[속 비우기 성능] 삼각형 ${mesh.indices.length / 3}개 · ${Math.round(took)}ms · 가장 오래 붙잡은 시간 ${Math.round(longest)}ms · 끼어든 횟수 ${beats} · 격자 ${r.summary.grid.nodes}점 · ${JSON.stringify(r.summary.timing.stages)}`);
    expect(took).toBeLessThan(60_000);
    expect(beats).toBeGreaterThan(50);
    expect(longest).toBeLessThan(6_000);
    expect(stages).toEqual(expect.arrayContaining(["안팎 가리기", "거리 재기", "안쪽 면 뽑기", "검증", "두 쪽으로 가르기", "끝"]));
    expect(r.summary.grid.nodes).toBeLessThanOrEqual(6_000_000);
    expect(r.summary.pieces.every((p) => p.closed)).toBe(true);
    expect(r.summary.minWallMm).toBeGreaterThan(1.8);
    const ideal = (4 / 3) * Math.PI * 38 ** 3;
    expect(Math.abs(r.summary.cavityMm3 - ideal) / ideal).toBeLessThan(0.04);
  }, 120_000);
});

describe("가르기만 따로", () => {
  it("닫힌 메시를 갈라 닫힌 두 조각을 낸다. 부피가 맞지 않으면 내지 않는다", async () => {
    const mesh = await torus(30, 10);
    const stats = analyzeMesh(mesh);
    const done = await splitClosed(mesh, stats.signedVolume, "x", 0, undefined, "고리");
    expect(done.pieces.every((p) => p.closed)).toBe(true);
    expect(done.pieces[0].volumeMm3 + done.pieces[1].volumeMm3).toBeCloseTo(stats.signedVolume, 0);
    expect((await fail(splitClosed(mesh, stats.signedVolume * 2, "x", 0, undefined, "고리"))).code).toBe("verify");
  });
});
