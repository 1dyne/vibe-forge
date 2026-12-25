import { describe, expect, it } from "vitest";
import { partStl } from "../apps/web/lib/mockup-stl";
import { BEDS, bedFit, durationText, estimatePrint, measureMesh, measureShellPieces, printTotals, readBinaryStl, shapePrintFacts } from "../apps/web/lib/shape/print-estimate";
import { ShapeRecordInput, bodyHousingParts, buildShapeRecord } from "../apps/web/lib/shape/record";

// 알려진 메시로 재는 값과 어림 모델을 확인한다.

/** 축에 나란한 상자 메시(바깥을 보는 삼각형 12개) */
function boxMesh(x: number, y: number, z: number, at: [number, number, number] = [0, 0, 0]) {
  const p = [[0, 0, 0], [x, 0, 0], [x, y, 0], [0, y, 0], [0, 0, z], [x, 0, z], [x, y, z], [0, y, z]].map((v) => v.map((n, k) => n + at[k]));
  const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  return { positions: p.flat(), indices: quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]) };
}
/** 위도·경도로 쪼갠 공. 바닥이 z=0에 닿는다 */
function sphereMesh(r: number, n = 48) {
  const positions: number[] = [], indices: number[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const t = (i / n) * Math.PI, f = (j / n) * 2 * Math.PI; positions.push(r * Math.sin(t) * Math.cos(f), r * Math.sin(t) * Math.sin(f), r * Math.cos(t) + r); }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, b = a + n + 1; indices.push(a, b, a + 1, a + 1, b, b + 1); }
  return { positions, indices };
}

describe("메시에서 재기", () => {
  it("20mm 정육면체: 부피 8000mm³, 겉넓이 2400mm², 받침 없음", () => {
    const m = measureMesh(boxMesh(20, 20, 20, [5, -3, 0]));
    expect(m.volumeMm3).toBeCloseTo(8000, 6);
    expect(m.areaMm2).toBeCloseTo(2400, 6);
    expect(m.sizeMm).toEqual([20, 20, 20]);
    expect(m.overhangMm3).toBe(0);
  });
  it("공: 부피·겉넓이가 공식과 1% 안에서 맞고, 아랫면은 받침이 필요하다", () => {
    const m = measureMesh(sphereMesh(15));
    expect(m.volumeMm3 / ((4 / 3) * Math.PI * 15 ** 3)).toBeCloseTo(1, 2);
    expect(m.areaMm2 / (4 * Math.PI * 15 ** 2)).toBeCloseTo(1, 2);
    expect(m.overhangMm3).toBeGreaterThan(0);
    // 작은 공은 받침 없이 뽑히는 것으로 보고, 큰 공은 받침이 필요하다
    expect(estimatePrint(m).supports).toBe(false);
    expect(estimatePrint(measureMesh(sphereMesh(40))).supports).toBe(true);
  });
  it("공중에 뜬 판(탁자 모양)은 판 아래 기둥만큼 받침 부피가 잡힌다", () => {
    // 다리 10×10×30 위에 판 40×40×4: 판 아랫면 가운데 다리 자리를 뺀 1500mm²가 30mm 높이에 떠 있다
    const leg = boxMesh(10, 10, 30, [15, 15, 0]), top = boxMesh(40, 40, 4, [0, 0, 30]);
    const mesh = { positions: [...leg.positions, ...top.positions], indices: [...leg.indices, ...top.indices.map((i) => i + 8)] };
    const m = measureMesh(mesh);
    // 판 아랫면 전체(1600mm² × 30mm). 다리와 겹친 100mm²는 메시를 합치지 않아 함께 세어진다
    expect(m.overhangMm3).toBeCloseTo(1600 * 30, 3);
    expect(estimatePrint(m).supports).toBe(true);
  });
  it("이진 STL을 읽어 잰 값이 깎은 덩어리의 부피와 같다", async () => {
    const record = buildShapeRecord(ShapeRecordInput.parse({ bodies: [{ id: "b", name: "상자", shell: { kind: "box", size: [80, 50, 30], wall: 2, floor: 2, lid: 2 }, openings: [{ id: "o", name: "USB", wall: "front", offset: 0, bottom: 4, width: 12, height: 6 }] }] }), "2026-12-25T00:00:00.000Z").record!;
    const [shell, lid] = bodyHousingParts(record.bodies[0]);
    const built = await partStl(shell);
    const m = measureMesh(readBinaryStl(built.stl)!);
    expect(m.volumeMm3).toBeCloseTo(built.volumeMm3, 0);
    // 치수에서 어림한 값과의 차이는 구멍 하나(12×6×2 = 144mm³)
    const [byShape] = measureShellPieces(record.bodies[0]);
    expect(byShape.measure.volumeMm3 - m.volumeMm3).toBeCloseTo(144, 0);
    expect(m.sizeMm.map((v) => Math.round(v))).toEqual([80, 50, 28]);
    const lidM = measureMesh(readBinaryStl((await partStl(lid)).stl)!);
    expect(lidM.volumeMm3).toBeCloseTo(80 * 50 * 2, 0);
    expect(readBinaryStl(new Uint8Array(10))).toBeNull();
  });
});

describe("어림 모델", () => {
  it("20mm 정육면체: 흔히 알려진 값(약 4g, 30분 안팎)의 범위 안에 든다", () => {
    const e = estimatePrint(measureMesh(boxMesh(20, 20, 20)));
    // 껍질 2400×0.85 = 2040mm³, 속 (8000−2040)×0.15 = 894mm³ → 2.934cm³ × 1.24 + 0.3 = 3.94g
    expect(e.grams.mid).toBeCloseTo(3.9, 1);
    expect(e.grams.low).toBeLessThan(4);
    expect(e.grams.high).toBeGreaterThan(4);
    expect(e.layers).toBe(100);
    expect(e.minutes.low).toBeLessThanOrEqual(30);
    expect(e.minutes.high).toBeGreaterThanOrEqual(30);
    expect(e.fastMinutes).toBeLessThan(e.minutes.mid);
    expect(e.supports).toBe(false);
  });
  it("얇은 벽은 거의 꽉 찬 것으로 센다(속 채움 비율을 곱하지 않는다)", () => {
    // 2mm 판 100×100: 겉넓이×0.85가 부피의 85%를 넘는다
    const e = estimatePrint(measureMesh(boxMesh(100, 100, 2)));
    const solid = (100 * 100 * 2 / 1000) * 1.24;
    expect(e.grams.mid).toBeGreaterThan(solid * 0.85);
    expect(e.grams.mid).toBeLessThan(solid * 1.05);
  });
  it("같은 모양을 두 배로 키우면 무게는 4~8배, 시간도 늘어난다", () => {
    const a = estimatePrint(measureMesh(boxMesh(40, 40, 40))), b = estimatePrint(measureMesh(boxMesh(80, 80, 80)));
    expect(b.grams.mid / a.grams.mid).toBeGreaterThan(4);
    expect(b.grams.mid / a.grams.mid).toBeLessThan(8);
    expect(b.minutes.mid).toBeGreaterThan(a.minutes.mid * 3);
  });
  it("판에 올라가는지: 그대로 · 눕히면 · 안 됨", () => {
    const [small, big] = BEDS.map((b) => b.size);
    expect(bedFit([200, 100, 50], small)).toBe("flat");
    expect(bedFit([100, 220, 250], small)).toBe("flat");
    // 높이 240은 되지만 가로 240은 220 판에 안 올라간다. 세우면 된다
    expect(bedFit([240, 100, 50], small)).toBe("turn");
    expect(bedFit([240, 100, 50], big)).toBe("flat");
    expect(bedFit([267, 104, 137], small)).toBe("no");
    expect(bedFit([267, 104, 137], big)).toBe("no");
    expect(bedFit([300, 300, 10], big)).toBe("no");
  });
  it("몸체마다 조각을 내고 합계를 낸다. 뽑지 않는 몸체는 뺀다", () => {
    const record = buildShapeRecord(ShapeRecordInput.parse({ bodies: [
      { id: "a", name: "리모컨", shell: { kind: "box", size: [60, 40, 20], wall: 2, floor: 2, lid: 2 }, count: 2 },
      { id: "b", name: "통", shell: { kind: "cylinder", diameter: 60, height: 80, wall: 2, floor: 2, lid: 0 } },
      { id: "c", name: "기성품 통", shell: { kind: "box", size: [100, 100, 50], wall: 2, floor: 2, lid: 0 }, printable: false }
    ] }), "2026-12-25T00:00:00.000Z").record!;
    const facts = shapePrintFacts(record.bodies);
    expect(facts.map((f) => f.id)).toEqual(["a:shell", "a:lid", "b:shell"]);
    expect(facts.every((f) => f.source === "shape")).toBe(true);
    // 원통 몸통: π(30²×80 − 28²×78)
    expect(facts[2].volumeMm3).toBe(Math.round(Math.PI * (30 * 30 * 80 - 28 * 28 * 78)));
    const t = printTotals(facts);
    expect(t.pieces).toBe(5);
    expect(t.grams.mid).toBeCloseTo(2 * (facts[0].grams.mid + facts[1].grams.mid) + facts[2].grams.mid, 0);
    expect(t.worstBed).toEqual({ "220": "flat", "256": "flat" });
  });
  it("시간을 짧게 적는다", () => {
    expect([12, 44, 60, 95, 130, 700].map(durationText)).toEqual(["10분", "45분", "1시간", "1.5시간", "2시간", "12시간"]);
  });
});
