import { outerSize, type ShapeBody, type Vec3 } from "./record";

// 출력 정보: 메이커스페이스를 예약하기 전에 알아야 하는 것(크기, 판에 올라가는지, 필라멘트 무게, 걸리는 시간).
//
// 슬라이서를 돌리지 않고 부피·겉넓이·높이에서 어림한다. 가정과 오차는 아래에 적고, 화면에도 범위로 보인다.
//
// 어림 모델 (FDM, PLA)
//   가정: 노즐 0.4mm · 선 폭 0.45mm · 층 높이 0.2mm · 벽 2줄(0.9mm) · 위아래 4층(0.8mm) · 속 채움 15% · PLA 1.24g/cm³
//   무게: 껍질 부피 = min(부피, 겉넓이 × 0.85mm), 속 = (부피 − 껍질) × 15%, 받침 = 아래를 보는 면(45° 넘게 기운 면)의
//         바닥까지 기둥 부피 × 10%. 셋을 더해 밀도를 곱하고, 첫 줄·청소에 0.3g을 더한다.
//   시간: 껍질의 절반은 바깥벽 속도, 절반은 안벽 속도, 속·받침은 속 채움 속도로 짠다. 속도 × 선 단면(0.45×0.2mm²)이 1초에
//         나오는 부피다. 가감속 때문에 실제 평균은 그보다 느려서 효율을 곱하고, 층마다 옮겨 가는 시간과 데우는 5분을 더한다.
//         보통 프린터: 바깥벽 30 · 안벽 60 · 속 80mm/s, 효율 0.7, 층마다 6초
//         빠른 프린터: 바깥벽 120 · 안벽 200mm/s · 속 20mm³/s(녹이는 한계), 효율 0.45, 층마다 3초
//   오차: 무게 ±20%, 시간 −25% ~ +40%. 슬라이서 설정(속 채움, 벽 수, 받침)과 프린터에 따라 달라진다.
//   견준 값: 20mm 정육면체(흔히 약 4g, 보통 프린터 30분 안팎)에서 3.9g · 31분이 나온다(tests/print-estimate.test.ts).
//         이 환경에는 슬라이서가 없어 슬라이서 결과와 맞춰 본 값이 아니다. 오차 범위는 그만큼 넉넉히 잡았다.
// 이 파일은 브라우저도 읽는다(node 모듈을 쓰지 않는다).

export const PRINT_MODEL = {
  nozzleMm: 0.4, lineMm: 0.45, layerMm: 0.2, shellMm: 0.85, infill: 0.15, supportDensity: 0.1, overhangDeg: 45,
  densityGcm3: 1.24, primeG: 0.3, heatMin: 5,
  gramsError: 0.2, timeLow: 0.75, timeHigh: 1.4,
  standard: { outer: 30, inner: 60, fillMm3s: 80 * 0.45 * 0.2, efficiency: 0.7, layerS: 6 },
  fast: { outer: 120, inner: 200, fillMm3s: 20, efficiency: 0.45, layerS: 3 }
} as const;

/** 흔한 프린터 판 [x, y, z] mm */
export const BEDS = [
  { id: "220", name: "220", size: [220, 220, 250] as Vec3 },
  { id: "256", name: "256", size: [256, 256, 256] as Vec3 }
] as const;
export type BedId = (typeof BEDS)[number]["id"];
/** flat = 그대로 올라간다 · turn = 다른 면으로 눕히면 올라간다 · no = 안 올라간다(나눠 뽑아야 한다) */
export type BedFit = "flat" | "turn" | "no";

export function bedFit(size: Vec3, bed: Vec3): BedFit {
  const ok = (a: number, b: number, c: number) => c <= bed[2] && ((a <= bed[0] && b <= bed[1]) || (b <= bed[0] && a <= bed[1]));
  if (ok(size[0], size[1], size[2])) return "flat";
  return ok(size[0], size[2], size[1]) || ok(size[1], size[2], size[0]) ? "turn" : "no";
}

export type PrintMeasure = {
  /** 놓인 그대로의 감싸는 크기 */
  sizeMm: Vec3; volumeMm3: number; areaMm2: number;
  /** 받침이 채워야 할 기둥 부피(밀도를 곱하기 전) */
  overhangMm3: number;
};

type Mesh = { positions: ArrayLike<number>; indices: ArrayLike<number> };

/** 메시에서 재는 값. 부피는 발산 정리, 받침은 아래를 보는 면에서 바닥까지의 기둥 */
export function measureMesh(mesh: Mesh): PrintMeasure {
  const P = mesh.positions, I = mesh.indices;
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { const v = P[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  const limit = -Math.cos((PRINT_MODEL.overhangDeg * Math.PI) / 180);
  let volume = 0, area = 0, overhang = 0;
  for (let t = 0; t + 2 < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ax = P[a], ay = P[a + 1], az = P[a + 2], bx = P[b], by = P[b + 1], bz = P[b + 2], cx = P[c], cy = P[c + 1], cz = P[c + 2];
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 0)) continue;
    area += len / 2;
    const lift = (az + bz + cz) / 3 - min[2];
    if (nz / len < limit && lift > 0.3) overhang += (-nz / 2) * lift;
  }
  // 겉과 속이 뒤집힌 메시(부피가 음수)에서는 아래를 보는 면도 거꾸로 세어진다. 받침은 믿을 수 없어 0으로 둔다.
  return { sizeMm: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], volumeMm3: Math.abs(volume), areaMm2: area, overhangMm3: volume < 0 ? 0 : overhang };
}

/** 이진 STL을 재려고 읽는다(꼭짓점을 합치지 않는다. 재는 데는 필요 없다) */
export function readBinaryStl(bytes: Uint8Array): Mesh | null {
  if (bytes.byteLength < 84) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  if (count === 0 || 84 + count * 50 !== bytes.byteLength) return null;
  const positions = new Float64Array(count * 9); const indices = new Uint32Array(count * 3);
  for (let i = 0; i < count; i++) { for (let k = 0; k < 9; k++) positions[i * 9 + k] = view.getFloat32(84 + i * 50 + 12 + k * 4, true); indices.set([i * 3, i * 3 + 1, i * 3 + 2], i * 3); }
  return { positions, indices };
}

/** 뽑을 조각 하나: 치수에서 바로 잰다(메시가 없을 때). 속이 빈 상자·원통의 몸통과 뚜껑 */
export function measureShellPieces(body: ShapeBody): Array<{ piece: "shell" | "lid"; measure: PrintMeasure }> {
  const s = body.shell;
  if (s.kind === "mesh") return [];
  const [x, y, z] = outerSize(s);
  const h = z - s.lid;
  const out: Array<{ piece: "shell" | "lid"; measure: PrintMeasure }> = [];
  if (s.kind === "box") {
    const [ix, iy, ih] = [x - 2 * s.wall, y - 2 * s.wall, h - s.floor];
    const hollow = ix > 0 && iy > 0 && ih > 0;
    const volume = x * y * h - (hollow ? ix * iy * ih : 0);
    const area = 2 * x * y + 2 * (x + y) * h + (hollow ? 2 * (ix + iy) * ih : 0);
    out.push({ piece: "shell", measure: { sizeMm: [x, y, h], volumeMm3: volume, areaMm2: area, overhangMm3: 0 } });
    if (s.lid > 0) out.push({ piece: "lid", measure: { sizeMm: [x, y, s.lid], volumeMm3: x * y * s.lid, areaMm2: 2 * x * y + 2 * (x + y) * s.lid, overhangMm3: 0 } });
  } else {
    const R = s.diameter / 2, r = R - s.wall, ih = h - s.floor;
    const hollow = r > 0 && ih > 0;
    out.push({ piece: "shell", measure: { sizeMm: [s.diameter, s.diameter, h], volumeMm3: Math.PI * R * R * h - (hollow ? Math.PI * r * r * ih : 0), areaMm2: 2 * Math.PI * R * R + 2 * Math.PI * R * h + (hollow ? 2 * Math.PI * r * ih : 0), overhangMm3: 0 } });
    if (s.lid > 0) out.push({ piece: "lid", measure: { sizeMm: [s.diameter, s.diameter, s.lid], volumeMm3: Math.PI * R * R * s.lid, areaMm2: 2 * Math.PI * R * R + 2 * Math.PI * R * s.lid, overhangMm3: 0 } });
  }
  return out;
}

export type Range = { mid: number; low: number; high: number };
export type PrintEstimate = {
  grams: Range;
  /** 보통 프린터 기준(분) */
  minutes: Range;
  /** 빠른 프린터 기준(분) */
  fastMinutes: number;
  supports: boolean;
  layers: number;
  beds: Array<{ id: BedId; name: string; fit: BedFit }>;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function estimatePrint(m: PrintMeasure): PrintEstimate {
  const M = PRINT_MODEL;
  const shell = Math.min(m.volumeMm3, m.areaMm2 * M.shellMm);
  const fill = (m.volumeMm3 - shell) * M.infill;
  const support = m.overhangMm3 * M.supportDensity;
  const grams = ((shell + fill + support) / 1000) * M.densityGcm3 + M.primeG;
  const layers = Math.max(1, Math.ceil(m.sizeMm[2] / M.layerMm));
  const section = M.lineMm * M.layerMm;
  const time = (p: { outer: number; inner: number; fillMm3s: number; efficiency: number; layerS: number }) =>
    ((shell / 2 / (p.outer * section) + shell / 2 / (p.inner * section) + (fill + support) / p.fillMm3s) / p.efficiency + layers * p.layerS) / 60 + M.heatMin;
  const std = time(M.standard);
  return {
    grams: { mid: round1(grams), low: round1(grams * (1 - M.gramsError)), high: round1(grams * (1 + M.gramsError)) },
    minutes: { mid: Math.round(std), low: Math.round(std * M.timeLow), high: Math.round(std * M.timeHigh) },
    fastMinutes: Math.round(time(M.fast)),
    // 받침 0.2cm³ 미만은 작은 턱이라 받침 없이 뽑히는 것으로 본다
    supports: support > 200,
    layers,
    beds: BEDS.map((b) => ({ id: b.id, name: b.name, fit: bedFit(m.sizeMm, b.size) }))
  };
}

export type PrintFact = PrintEstimate & {
  id: string; bodyId: string; name: string;
  /** mesh = 실제 제작 파일에서 쟀다 · shape = 치수에서 어림했다 */
  source: "mesh" | "shape";
  sizeMm: Vec3; volumeMm3: number; count: number;
};
/** 출력 정보를 재면서 함께 모으는 제작 파일(판에 놓은 STL). 색별 파일이 쓴다. lib/filament */
export type PieceFiles = Map<string, Uint8Array>;

export function printFact(input: { id: string; bodyId: string; name: string; source: PrintFact["source"]; measure: PrintMeasure; count?: number }): PrintFact {
  return { id: input.id, bodyId: input.bodyId, name: input.name, source: input.source, sizeMm: input.measure.sizeMm.map(round1) as Vec3, volumeMm3: Math.round(input.measure.volumeMm3), count: input.count ?? 1, ...estimatePrint(input.measure) };
}

/** 치수에서 바로 내는 출력 정보(메시 없이). 화면이 서버를 기다리지 않고 먼저 보여 줄 때도 쓴다 */
export function shapePrintFacts(bodies: ShapeBody[]): PrintFact[] {
  return bodies.filter((b) => b.printable).flatMap((b) => measureShellPieces(b).map(({ piece, measure }) => printFact({ id: `${b.id}:${piece}`, bodyId: b.id, name: `${b.name} ${piece === "lid" ? "뚜껑" : "몸통"}`, source: "shape", measure, count: b.count })));
}

export type PrintTotals = { pieces: number; grams: Range; minutes: Range; fastMinutes: number; supports: boolean; worstBed: Record<BedId, BedFit> };
/** 조각을 다 더한 값(같은 것을 여러 개 만들면 그만큼 곱한다). 시간은 한 대로 차례로 뽑을 때 */
export function printTotals(facts: PrintFact[]): PrintTotals {
  const sum = (pick: (f: PrintFact) => number) => facts.reduce((s, f) => s + pick(f) * f.count, 0);
  const rank: Record<BedFit, number> = { flat: 0, turn: 1, no: 2 };
  const worst = (id: BedId) => facts.map((f) => f.beds.find((b) => b.id === id)!.fit).reduce<BedFit>((a, b) => (rank[b] > rank[a] ? b : a), "flat");
  return {
    pieces: sum(() => 1),
    grams: { mid: round1(sum((f) => f.grams.mid)), low: round1(sum((f) => f.grams.low)), high: round1(sum((f) => f.grams.high)) },
    minutes: { mid: sum((f) => f.minutes.mid), low: sum((f) => f.minutes.low), high: sum((f) => f.minutes.high) },
    fastMinutes: sum((f) => f.fastMinutes), supports: facts.some((f) => f.supports),
    worstBed: { "220": worst("220"), "256": worst("256") }
  };
}

/** 분을 짧게: 45분 · 1.5시간 · 12시간 */
export function durationText(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes / 5) * 5)}분`;
  const h = minutes / 60;
  return `${h < 10 ? Math.round(h * 2) / 2 : Math.round(h)}시간`;
}
export const gramsText = (g: number) => (g >= 1000 ? `${round1(g / 1000)}kg` : `${g < 10 ? round1(g) : Math.round(g)}g`);
