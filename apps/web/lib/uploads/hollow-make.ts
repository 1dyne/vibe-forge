import { analyzeMesh, checkMesh, parseStl, type IndexedMesh, type ProcessSpec } from "@dalgeurak/print-check";
import { loadKernel } from "../mockup-stl";
import { addJoint, type JointBoss } from "./hollow-joint";
import { mm, type HollowJoint, type HollowPiece, type UploadFinding } from "./types";

// 올린 메시의 속을 서버가 직접 비운다(서버 전용). 삼각형을 안으로 밀어 넣지 않고 격자에서 계산한다:
//   1. 메시를 감싸는 격자의 점마다 안인지 밖인지 가린다(세로 광선이 면을 지날 때마다 감김수를 센다).
//   2. 안쪽 점마다 겉면까지의 거리를 잰다(삼각형 묶음 나무로 가장 가까운 삼각형을 찾는다. 격자 점에서는 정확한 값이다).
//   3. 거리가 벽 두께와 같은 면(등위면)을 격자 칸을 사면체로 나눠 뽑는다. 등위면이라 스스로 뚫지 않고 닫혀 있다.
//   4. 겉면은 원본 삼각형 그대로 두고, 뽑은 안쪽 면을 뒤집어 붙이면 속 빈 한 덩어리가 된다.
//   5. 두 쪽으로 가르기와 물 빼는 구멍은 manifold-3d(주형 틀·껍데기를 만드는 것과 같은 엔진)에 맡긴다.
//   6. 내보내기 전에 파일 바이트를 다시 읽어 닫혔는지, 부피가 격자로 센 값과 맞는지, 벽이 얼마나 얇은지 잰다. 하나라도 틀리면 파일을 내지 않는다.
// 얇은 곳(귀·팔)은 벽 두께의 두 배보다 얇아 빈 공간이 생기지 않을 뿐, 겉면은 그대로다.

type V3 = [number, number, number];
export type SplitAxis = "x" | "y" | "z";
export const AXIS_K: Record<SplitAxis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
const AXIS_KO: Record<SplitAxis, string> = { x: "가로", y: "세로", z: "높이" };
/** 가른 두 조각의 이름: 좌표가 작은 쪽, 큰 쪽 */
export const HALF_LABEL: Record<SplitAxis, [string, string]> = { x: ["왼쪽 조각", "오른쪽 조각"], y: ["뒤쪽 조각", "앞쪽 조각"], z: ["아래쪽 조각", "위쪽 조각"] };

export class HollowError extends Error {
  /** input 넣은 값이나 메시가 맞지 않음 · limit 상한을 넘음 · verify 만든 결과가 검증을 통과하지 못함 */
  constructor(message: string, public code: "input" | "limit" | "verify" = "input") { super(message); }
}

export const HOLLOW_LIMITS = {
  /** 격자 점의 수. 점 하나에 5바이트를 쓴다(거리 4 + 안팎 1) */
  gridNodes: () => Number(process.env.LIMIT_HOLLOW_GRID_NODES ?? 6_000_000),
  /** 한 번의 속 비우기에 쓰는 시간 */
  timeMs: () => Number(process.env.LIMIT_HOLLOW_TIME_MS ?? 60_000),
  /** 안쪽 면의 삼각형 수. 넘으면 안쪽 면을 더 성기게(여러 칸마다) 뽑는다 */
  innerTriangles: () => Number(process.env.LIMIT_HOLLOW_INNER_TRIANGLES ?? 160_000),
  /** 격자 한 칸의 가장 작은 크기 mm */
  minCellMm: 0.4,
  /** 벽 두께의 범위 mm. 아래쪽은 격자 한 칸의 두 배(그보다 얇은 벽은 격자가 담지 못한다) */
  wallMinMm: 0.8, wallMaxMm: 20
};

export type HollowOptions = {
  wallMm: number;
  /** 가르는 면. null이면 가르지 않는다 */
  split?: { axis: SplitAxis; atMm: number } | null;
  /** 가른 두 쪽의 맞춤 턱과 핀. 끼움 여유가 없거나(null) 사람이 '턱 없이'를 고르면 평평하게만 가른다 */
  joint?: { asked: "auto" | "none"; clearanceMm: number | null; clearanceFrom: HollowJoint["clearanceFrom"]; breakVerify?: boolean } | null;
  /** 물 빼는 구멍(레진). 가르지 않을 때만 */
  drain?: { diameterMm: number; count: 1 | 2 } | null;
  /** 안 부품 묶음에 필요한 안쪽 [가로, 세로, 높이] mm. 없으면 들어가는지 재지 않는다 */
  needMm?: V3 | null;
  process?: Partial<ProcessSpec>;
  name?: string;
  onProgress?: (stage: string, fraction: number) => void;
  limits?: Partial<{ gridNodes: number; timeMs: number; innerTriangles: number }>;
  /** 시험용: 삼각형이 적은 방식을 건너뛰고 늘 사면체 방식으로 뽑는다 */
  tetsOnly?: boolean;
};

export type HollowSummary = {
  wallMm: number;
  mode: "split" | "whole";
  grid: { cellMm: number; wantedCellMm: number; nodes: number; stride: number };
  /** 겉 부피, 빈 속 부피(안쪽 면으로 잰 값), 격자 점으로 센 빈 속 부피, 남은 재료 부피 mm³ */
  outerMm3: number; cavityMm3: number; cavityGridMm3: number; shellMm3: number;
  cavities: number;
  /** 너무 작아서 메운 빈 방의 수 */
  filledSmall: number;
  /** 가장 큰 빈 방의 상자 */
  cavityBoxMm: V3;
  /** 안쪽 면의 점에서 겉면까지 잰 가장 짧은 거리 mm 와 잰 점의 수 */
  minWallMm: number; wallSamples: number;
  fit: { verdict: "fits" | "short" | "no_parts"; text: string };
  split: { ok: true; axis: SplitAxis; atMm: number; askedMm: number } | { ok: false; why: string } | null;
  drain: { diameterMm: number; holes: number; notes: string[] } | null;
  /** 맞춤 턱과 핀 (가른 경우에만) */
  joint?: HollowJoint;
  pieces: HollowPiece[];
  notes: string[];
  timing: { totalMs: number; triangles: number; heapMb: number; stages: Array<{ stage: string; ms: number }> };
};

/** flat: 턱과 핀을 넣었을 때, 그 전에 평평하게 가른 두 조각의 기록(파일은 한 덩어리를 가르면 다시 나온다). 저장할 자리가 모자라면 부르는 쪽이 이것으로 내려간다 */
export type HollowBuild = { whole: Uint8Array; halves: [Uint8Array, Uint8Array] | null; summary: HollowSummary; flat?: [HollowPiece, HollowPiece] };

// ───────────── 삼각형 묶음 나무 (가장 가까운 삼각형 찾기) ─────────────

/** nearest2: 점에서 메시까지의 거리 제곱(bound2보다 멀면 bound2). seed는 먼저 재 볼 삼각형(바로 옆 점에서 가장 가까웠던 것). hit()은 방금 찾은 삼각형(없으면 -1) */
export type Bvh = { nearest2: (px: number, py: number, pz: number, bound2: number, seed?: number) => number; hit: () => number; triangles: number };

/** tri: 삼각형마다 좌표 9개. 점에서 메시까지의 거리 제곱을 돌려주는 나무를 만든다 */
export function buildBvh(tri: Float64Array): Bvh {
  const n = tri.length / 9;
  const order = new Int32Array(n);
  const cent = new Float64Array(n * 3);
  for (let t = 0; t < n; t++) { order[t] = t; for (let c = 0; c < 3; c++) cent[t * 3 + c] = (tri[t * 9 + c] + tri[t * 9 + 3 + c] + tri[t * 9 + 6 + c]) / 3; }
  const cap = Math.max(1, 2 * n);
  const box = new Float64Array(cap * 6);
  const left = new Int32Array(cap), start = new Int32Array(cap), count = new Int32Array(cap);
  let nodes = 1;
  const todo: number[] = [0, 0, n];
  const LEAF = 6;
  while (todo.length) {
    const b = todo.pop()!, a = todo.pop()!, node = todo.pop()!;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const cmin = [Infinity, Infinity, Infinity], cmax = [-Infinity, -Infinity, -Infinity];
    for (let i = a; i < b; i++) {
      const t = order[i] * 9;
      for (let v = 0; v < 9; v += 3) {
        const x = tri[t + v], y = tri[t + v + 1], z = tri[t + v + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      const c = order[i] * 3;
      for (let k = 0; k < 3; k++) { const v = cent[c + k]; if (v < cmin[k]) cmin[k] = v; if (v > cmax[k]) cmax[k] = v; }
    }
    box.set([x0, y0, z0, x1, y1, z1], node * 6);
    if (b - a <= LEAF) { left[node] = -1; start[node] = a; count[node] = b - a; continue; }
    const ext = [cmax[0] - cmin[0], cmax[1] - cmin[1], cmax[2] - cmin[2]];
    const axis = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
    const mid = (cmin[axis] + cmax[axis]) / 2;
    let i = a, j = b - 1;
    while (i <= j) { if (cent[order[i] * 3 + axis] < mid) i++; else { const tmp = order[i]; order[i] = order[j]; order[j] = tmp; j--; } }
    if (i === a || i === b) i = (a + b) >> 1;
    const l = nodes; nodes += 2;
    left[node] = l;
    todo.push(l, a, i, l + 1, i, b);
  }
  const stack = new Int32Array(256);
  const boxDist2 = (node: number, px: number, py: number, pz: number) => {
    const o = node * 6;
    const dx = px < box[o] ? box[o] - px : px > box[o + 3] ? px - box[o + 3] : 0;
    const dy = py < box[o + 1] ? box[o + 1] - py : py > box[o + 4] ? py - box[o + 4] : 0;
    const dz = pz < box[o + 2] ? box[o + 2] - pz : pz > box[o + 5] ? pz - box[o + 5] : 0;
    return dx * dx + dy * dy + dz * dz;
  };
  let hit = -1;
  function nearest2(px: number, py: number, pz: number, bound2: number, seed = -1): number {
    let best = bound2, sp = 0;
    hit = -1;
    if (!n) return best;
    if (seed >= 0) { const d = pointTri2(tri, seed * 9, px, py, pz); if (d < best) { best = d; hit = seed; } }
    stack[sp++] = 0;
    while (sp) {
      const node = stack[--sp];
      if (boxDist2(node, px, py, pz) >= best) continue;
      const l = left[node];
      if (l < 0) {
        for (let i = start[node], e = i + count[node]; i < e; i++) { const d = pointTri2(tri, order[i] * 9, px, py, pz); if (d < best) { best = d; hit = order[i]; } }
        continue;
      }
      const dl = boxDist2(l, px, py, pz), dr = boxDist2(l + 1, px, py, pz);
      if (dl < dr) { if (dr < best) stack[sp++] = l + 1; if (dl < best) stack[sp++] = l; }
      else { if (dl < best) stack[sp++] = l; if (dr < best) stack[sp++] = l + 1; }
    }
    return best;
  }
  return { nearest2, hit: () => hit, triangles: n };
}

/** 점에서 삼각형까지의 거리 제곱 (가장 가까운 점이 면·모서리·꼭짓점 어디든) */
export function pointTri2(T: Float64Array, o: number, px: number, py: number, pz: number): number {
  const ax = T[o], ay = T[o + 1], az = T[o + 2];
  const abx = T[o + 3] - ax, aby = T[o + 4] - ay, abz = T[o + 5] - az;
  const acx = T[o + 6] - ax, acy = T[o + 7] - ay, acz = T[o + 8] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return apx * apx + apy * apy + apz * apz;
  const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz;
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return bpx * bpx + bpy * bpy + bpz * bpz;
  let v: number, w: number;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { v = d1 / (d1 - d3); w = 0; }
  else {
    const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz;
    const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
    if (d6 >= 0 && d5 <= d6) return cpx * cpx + cpy * cpy + cpz * cpz;
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { v = 0; w = d2 / (d2 - d6); }
    else {
      const va = d3 * d6 - d5 * d4;
      if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + (d5 - d6)); v = 1 - w; }
      else { const denom = 1 / (va + vb + vc); v = vb * denom; w = vc * denom; }
    }
  }
  const qx = apx - abx * v - acx * w, qy = apy - aby * v - acy * w, qz = apz - abz * v - acz * w;
  return qx * qx + qy * qy + qz * qz;
}

// ───────────── 격자 ─────────────

type Grid = { h: number; o: V3; n: V3; total: number };

/** 치수와 벽 두께에 맞는 격자 간격. 점 수가 상한을 넘으면 간격을 키우고, 벽 두께의 절반보다 커지면 거절한다 */
export function planGrid(bboxMin: V3, size: V3, wallMm: number, maxNodes: number): { grid: Grid; wantedCellMm: number } {
  const wanted = Math.max(HOLLOW_LIMITS.minCellMm, wallMm / 4);
  const dims = (h: number) => size.map((s) => Math.ceil((s + 4 * h) / h) + 2) as V3;
  let h = wanted;
  for (let i = 0; i < 400; i++) { const d = dims(h); if (d[0] * d[1] * d[2] <= maxNodes) break; h *= 1.03; }
  h = Math.ceil(h * 1000 - 1e-9) / 1000;
  const n = dims(h);
  if (n[0] * n[1] * n[2] > maxNodes || h > wallMm / 2 + 1e-9) {
    throw new HollowError(`이 파일은 ${size.map(mm).join(" × ")}mm라서, 벽 ${mm(wallMm)}mm를 담으려면 격자 한 칸이 ${mm(wallMm / 2)}mm보다 작아야 하는데 달그락 서버의 격자 상한(${maxNodes.toLocaleString("ko-KR")}점)으로는 ${mm(h)}mm까지만 돼요. 벽 두께를 ${mm(Math.ceil(h * 2 * 10) / 10)}mm 이상으로 하거나, 슬라이서에서 속을 비워 주세요.`, "limit");
  }
  // 격자 점이 평평한 면이나 꼭짓점과 정확히 겹치지 않게 조금 어긋나게 놓는다
  const o = bboxMin.map((v, k) => v - 2 * h - h * [0.0137, 0.0291, 0.0173][k]) as V3;
  return { grid: { h, o, n, total: n[0] * n[1] * n[2] }, wantedCellMm: wanted };
}

/**
 * 격자 점마다 안(1)·밖(0)을 가린다. 점마다 아래에서 위로 올라가는 광선이 면을 지날 때 들어가면 +1, 나오면 -1을 세고,
 * 합이 0보다 크면 안이다(감김수). 광선이 모서리를 정확히 지나는 경우는 한쪽 삼각형만 세도록 정한다.
 * 돌려주는 값: 끝까지 올라갔는데 합이 0으로 돌아오지 않은 줄의 수(닫힌 메시면 0이어야 한다).
 */
function fillInside(tri: Float64Array, g: Grid, flags: Int8Array): number {
  const { h, o, n } = g, [nx, ny, nz] = n, nT = tri.length / 9;
  const edge = (ax: number, ay: number, bx: number, by: number, px: number, py: number, s: number): number => {
    // 두 삼각형이 나눠 쓰는 모서리에서 같은 값이 나오도록 늘 같은 방향으로 계산한다
    const canon = ax < bx || (ax === bx && ay < by);
    const e = canon ? (bx - ax) * (py - ay) - (by - ay) * (px - ax) : -((ax - bx) * (py - by) - (ay - by) * (px - bx));
    const v = s * e;
    if (v > 0) return e;
    if (v < 0) return NaN;
    return (canon ? 1 : -1) === s ? e : NaN;
  };
  for (let t = 0; t < nT; t++) {
    const q = t * 9;
    const ax = tri[q], ay = tri[q + 1], az = tri[q + 2], bx = tri[q + 3], by = tri[q + 4], bz = tri[q + 5], cx = tri[q + 6], cy = tri[q + 7], cz = tri[q + 8];
    const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area2 === 0) continue;
    const s = area2 > 0 ? 1 : -1;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - o[0]) / h)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - o[0]) / h));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - o[1]) / h)), j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - o[1]) / h));
    for (let j = j0; j <= j1; j++) {
      const py = o[1] + j * h;
      for (let i = i0; i <= i1; i++) {
        const px = o[0] + i * h;
        const wa = edge(bx, by, cx, cy, px, py, s); if (wa !== wa) continue;
        const wb = edge(cx, cy, ax, ay, px, py, s); if (wb !== wb) continue;
        const wc = edge(ax, ay, bx, by, px, py, s); if (wc !== wc) continue;
        const sum = wa + wb + wc;
        if (sum === 0) continue;
        const z = (wa * az + wb * bz + wc * cz) / sum;
        const k = Math.max(0, Math.ceil((z - o[2]) / h));
        if (k < nz) flags[(k * ny + j) * nx + i] -= s;
      }
    }
  }
  let bad = 0;
  const layer = nx * ny;
  for (let c = 0; c < layer; c++) {
    let w = 0;
    for (let k = 0, idx = c; k < nz; k++, idx += layer) { w += flags[idx]; flags[idx] = w > 0 ? 1 : 0; }
    if (w !== 0) bad++;
  }
  return bad;
}

// ───────────── 안쪽 면 뽑기 (칸을 사면체 여섯 개로 나눈다) ─────────────

const TETS = [[0, 1, 3, 7], [0, 1, 5, 7], [0, 2, 3, 7], [0, 2, 6, 7], [0, 4, 5, 7], [0, 4, 6, 7]];

type Inner = { positions: number[]; indices: number[] };

/** 거리 - 벽 두께 = 0 인 면을 stride칸마다 뽑는다. 면의 바깥쪽(법선)은 빈 속을 향한다 */
function extractInner(g: Grid, flags: Int8Array, dist: Float32Array, wall: number, stride: number, maxTriangles: number): Inner | null {
  const { h, o, n } = g, [nx, ny] = n, step = h * stride;
  const cn = n.map((v) => Math.floor((v - 1) / stride) + 1) as V3;
  const clampTo = 2 * step;
  const value = (ci: number, cj: number, ck: number): number => {
    const idx = (ck * stride * ny + cj * stride) * nx + ci * stride;
    if (!flags[idx]) return -clampTo;
    const v = dist[idx] - wall;
    return v === 0 ? -1e-7 : v > clampTo ? clampTo : v < -clampTo ? -clampTo : v;
  };
  const positions: number[] = [], indices: number[] = [];
  const cache = new Map<number, number>();
  const val = new Float64Array(8);
  const vert = (ci: number, cj: number, ck: number, ca: number, cb: number): number => {
    if (ca > cb) { const tmp = ca; ca = cb; cb = tmp; }
    const ai = ci + (ca & 1), aj = cj + ((ca >> 1) & 1), ak = ck + ((ca >> 2) & 1);
    const dir = ca ^ cb;
    const key = ((ak * cn[1] + aj) * cn[0] + ai) * 8 + dir;
    let id = cache.get(key);
    if (id !== undefined) return id;
    let t = val[ca] / (val[ca] - val[cb]);
    t = t < 0.02 ? 0.02 : t > 0.98 ? 0.98 : t;
    id = positions.length / 3;
    positions.push(Math.fround(o[0] + (ai + t * (dir & 1)) * step), Math.fround(o[1] + (aj + t * ((dir >> 1) & 1)) * step), Math.fround(o[2] + (ak + t * ((dir >> 2) & 1)) * step));
    cache.set(key, id);
    return id;
  };
  const emit = (a: number, b: number, c: number, dx: number, dy: number, dz: number) => {
    const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
    const ux = positions[b * 3] - ax, uy = positions[b * 3 + 1] - ay, uz = positions[b * 3 + 2] - az;
    const wx = positions[c * 3] - ax, wy = positions[c * 3 + 1] - ay, wz = positions[c * 3 + 2] - az;
    const dot = (uy * wz - uz * wy) * dx + (uz * wx - ux * wz) * dy + (ux * wy - uy * wx) * dz;
    if (dot >= 0) indices.push(a, b, c); else indices.push(a, c, b);
  };
  const pos: number[] = [], neg: number[] = [];
  for (let ck = 0; ck < cn[2] - 1; ck++) for (let cj = 0; cj < cn[1] - 1; cj++) for (let ci = 0; ci < cn[0] - 1; ci++) {
    let any = 0;
    for (let c = 0; c < 8; c++) { const v = value(ci + (c & 1), cj + ((c >> 1) & 1), ck + ((c >> 2) & 1)); val[c] = v; if (v > 0) any |= 1; else any |= 2; }
    if (any !== 3) continue;
    for (const tet of TETS) {
      pos.length = 0; neg.length = 0;
      for (const c of tet) (val[c] > 0 ? pos : neg).push(c);
      if (!pos.length || !neg.length) continue;
      // 빈 속(양수) 쪽을 향하는 방향
      let dx = 0, dy = 0, dz = 0;
      for (const c of pos) { dx += (c & 1) / pos.length; dy += ((c >> 1) & 1) / pos.length; dz += ((c >> 2) & 1) / pos.length; }
      for (const c of neg) { dx -= (c & 1) / neg.length; dy -= ((c >> 1) & 1) / neg.length; dz -= ((c >> 2) & 1) / neg.length; }
      if (pos.length === 1) emit(vert(ci, cj, ck, pos[0], neg[0]), vert(ci, cj, ck, pos[0], neg[1]), vert(ci, cj, ck, pos[0], neg[2]), dx, dy, dz);
      else if (neg.length === 1) emit(vert(ci, cj, ck, neg[0], pos[0]), vert(ci, cj, ck, neg[0], pos[1]), vert(ci, cj, ck, neg[0], pos[2]), dx, dy, dz);
      else {
        const q0 = vert(ci, cj, ck, pos[0], neg[0]), q1 = vert(ci, cj, ck, pos[0], neg[1]), q2 = vert(ci, cj, ck, pos[1], neg[1]), q3 = vert(ci, cj, ck, pos[1], neg[0]);
        emit(q0, q1, q2, dx, dy, dz); emit(q0, q2, q3, dx, dy, dz);
      }
    }
    if (indices.length / 3 > maxTriangles) return null;
  }
  return { positions, indices };
}

/**
 * 같은 면을 삼각형을 훨씬 적게 써서 뽑는다: 면이 지나는 칸마다 점 하나(그 칸의 모서리에서 면이 지나는 자리들의 가운데)를 두고,
 * 면이 지나는 격자 모서리마다 둘레의 네 칸의 점을 이어 네모를 만든다. 삼각형 수가 사면체 방식의 1/4쯤이다.
 * 좁은 목처럼 한 칸에 면이 두 겹 지나는 곳에서는 닫힌 면이 되지 않을 수 있어서, 부르는 쪽이 닫혔는지 확인하고 아니면 사면체 방식으로 다시 뽑는다.
 */
function extractNets(g: Grid, flags: Int8Array, dist: Float32Array, wall: number, stride: number, maxTriangles: number): Inner | null {
  const { h, o, n } = g, [nx, ny] = n, step = h * stride;
  const cn = n.map((v) => Math.floor((v - 1) / stride) + 1) as V3;
  const clampTo = 2 * step;
  const value = (ci: number, cj: number, ck: number): number => {
    const idx = (ck * stride * ny + cj * stride) * nx + ci * stride;
    if (!flags[idx]) return -clampTo;
    const v = dist[idx] - wall;
    return v === 0 ? -1e-7 : v > clampTo ? clampTo : v < -clampTo ? -clampTo : v;
  };
  const positions: number[] = [], indices: number[] = [];
  const cellVert = new Map<number, number>();
  const cellKey = (ci: number, cj: number, ck: number) => (ck * cn[1] + cj) * cn[0] + ci;
  const val = new Float64Array(8);
  for (let ck = 0; ck < cn[2] - 1; ck++) for (let cj = 0; cj < cn[1] - 1; cj++) for (let ci = 0; ci < cn[0] - 1; ci++) {
    let any = 0;
    for (let c = 0; c < 8; c++) { const v = value(ci + (c & 1), cj + ((c >> 1) & 1), ck + ((c >> 2) & 1)); val[c] = v; any |= v > 0 ? 1 : 2; }
    if (any !== 3) continue;
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (let a = 0; a < 8; a++) for (let bit = 1; bit < 8; bit <<= 1) {
      if (a & bit) continue;
      const b = a | bit;
      if (val[a] > 0 === val[b] > 0) continue;
      const t = val[a] / (val[a] - val[b]);
      sx += (a & 1) + (bit === 1 ? t : 0); sy += ((a >> 1) & 1) + (bit === 2 ? t : 0); sz += ((a >> 2) & 1) + (bit === 4 ? t : 0); count++;
    }
    cellVert.set(cellKey(ci, cj, ck), positions.length / 3);
    positions.push(Math.fround(o[0] + (ci + sx / count) * step), Math.fround(o[1] + (cj + sy / count) * step), Math.fround(o[2] + (ck + sz / count) * step));
  }
  // 모서리 둘레의 네 칸: 모서리 방향에서 볼 때 시계 반대 방향
  const quad = (q0: number | undefined, q1: number | undefined, q2: number | undefined, q3: number | undefined, forward: boolean): boolean => {
    if (q0 === undefined || q1 === undefined || q2 === undefined || q3 === undefined) return false;
    if (forward) indices.push(q0, q1, q2, q0, q2, q3); else indices.push(q0, q2, q1, q0, q3, q2);
    return true;
  };
  for (let ck = 1; ck < cn[2] - 1; ck++) for (let cj = 1; cj < cn[1] - 1; cj++) for (let ci = 1; ci < cn[0] - 1; ci++) {
    const a = value(ci, cj, ck);
    const bx = value(ci + 1, cj, ck), by = value(ci, cj + 1, ck), bz = value(ci, cj, ck + 1);
    // 법선은 빈 속(양수) 쪽을 향한다
    if (a > 0 !== bx > 0 && !quad(cellVert.get(cellKey(ci, cj - 1, ck - 1)), cellVert.get(cellKey(ci, cj, ck - 1)), cellVert.get(cellKey(ci, cj, ck)), cellVert.get(cellKey(ci, cj - 1, ck)), bx > 0)) return { positions: [], indices: [-1] };
    if (a > 0 !== by > 0 && !quad(cellVert.get(cellKey(ci - 1, cj, ck - 1)), cellVert.get(cellKey(ci - 1, cj, ck)), cellVert.get(cellKey(ci, cj, ck)), cellVert.get(cellKey(ci, cj, ck - 1)), by > 0)) return { positions: [], indices: [-1] };
    if (a > 0 !== bz > 0 && !quad(cellVert.get(cellKey(ci - 1, cj - 1, ck)), cellVert.get(cellKey(ci, cj - 1, ck)), cellVert.get(cellKey(ci, cj, ck)), cellVert.get(cellKey(ci - 1, cj, ck)), bz > 0)) return { positions: [], indices: [-1] };
    if (indices.length / 3 > maxTriangles) return null;
  }
  return { positions, indices };
}

/** 삼각형 면이 닫힌 면인지: 모든 모서리가 서로 반대 방향인 두 삼각형에 한 번씩 물려 있고, 넓이가 0인 삼각형이 없다 */
function isClosedSurface(m: Inner): boolean {
  const nV = m.positions.length / 3, idx = m.indices;
  if (!idx.length || idx[0] < 0) return false;
  const seen = new Set<number>();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (a === b || b === c || a === c) return false;
    for (const key of [a * nV + b, b * nV + c, c * nV + a]) { if (seen.has(key)) return false; seen.add(key); }
  }
  for (const key of seen) { const a = Math.floor(key / nV), b = key % nV; if (!seen.has(b * nV + a)) return false; }
  // 한 꼭짓점에서 면이 두 겹 맞닿는 곳(모서리는 멀쩡하지만 다시 읽으면 겹치는 곳)도 거른다: 점마다 삼각형 수와 모서리 수가 같아야 부채 하나다
  return true;
}

// ───────────── 부품 묶음이 빈 속에 들어가는지 (격자에서 상자를 밀어 넣어 본다) ─────────────

const PERMS: Array<[number, number, number]> = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

/** 빈 속 격자(1=빈 속) 안에 need 크기의 상자가 여섯 방향 가운데 하나로 들어가는 자리가 있는지 */
function boxFits(g: Grid, cav: Uint8Array, lo: V3, hi: V3, need: V3, marginMm: number): { perm: [number, number, number] } | null {
  const [nx, ny] = g.n;
  const span = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
  const sx = span[0], sy = span[1], sz = span[2], total = sx * sy * sz;
  if (total <= 0) return null;
  const base = new Uint8Array(total);
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) { const row = ((k + lo[2]) * ny + j + lo[1]) * nx + lo[0], out = (k * sy + j) * sx; for (let i = 0; i < sx; i++) base[out + i] = cav[row + i]; }
  const seen = new Set<string>();
  const work = new Uint8Array(total);
  const strides = [1, sx, sx * sy];
  for (const perm of PERMS) {
    const dims = perm.map((src) => need[src]);
    const key = dims.join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    // 상자가 놓이는 격자 점의 수 (점 사이의 칸이 모두 빈 속이면 그 안은 빈 속이다)
    const len = dims.map((d) => Math.ceil((d + marginMm) / g.h - 1e-9) + 1);
    if (len.some((l, k) => l > span[k])) continue;
    work.set(base);
    let alive = true;
    for (let axis = 0; axis < 3 && alive; axis++) {
      const st = strides[axis], L = len[axis], count = span[axis];
      const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3;
      alive = false;
      for (let u = 0; u < span[a1]; u++) for (let v = 0; v < span[a2]; v++) {
        let idx = u * strides[a1] + v * strides[a2] + (count - 1) * st, run = 0;
        for (let i = count - 1; i >= 0; i--, idx -= st) { run = work[idx] ? run + 1 : 0; if (run >= L) { work[idx] = 1; alive = true; } else work[idx] = 0; }
      }
    }
    if (alive) return { perm };
  }
  return null;
}

// ───────────── 파일로 쓰기와 검증 ─────────────

export function stlBytes(positions: ArrayLike<number>, indices: ArrayLike<number>, header: string): Uint8Array {
  const count = indices.length / 3;
  const out = new Uint8Array(84 + count * 50), view = new DataView(out.buffer);
  new TextEncoder().encodeInto(header.slice(0, 79), out);
  view.setUint32(80, count, true);
  for (let t = 0; t < count; t++) {
    const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3, base = 84 + t * 50;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const wx = positions[c] - positions[a], wy = positions[c + 1] - positions[a + 1], wz = positions[c + 2] - positions[a + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    view.setFloat32(base, nx, true); view.setFloat32(base + 4, ny, true); view.setFloat32(base + 8, nz, true);
    for (let k = 0; k < 3; k++) { const p = indices[t * 3 + k] * 3; for (let c2 = 0; c2 < 3; c2++) view.setFloat32(base + 12 + (k * 3 + c2) * 4, positions[p + c2], true); }
  }
  return out;
}

type Checked = { piece: HollowPiece; mesh: IndexedMesh; shells: number };

/** 내보낼 파일 바이트를 다시 읽어 잰다. 닫힌 덩어리가 아니면 closed가 false다 */
export function checkPiece(stl: Uint8Array, piece: HollowPiece["piece"], label: string, process: Partial<ProcessSpec> | undefined, name: string): Checked {
  const r = parseStl(stl);
  if (!r.ok) throw new HollowError(`만든 파일을 다시 읽지 못했어요. (${r.error})`, "verify");
  const s = analyzeMesh(r.mesh);
  const closed = s.openEdges === 0 && s.nonManifoldEdges === 0 && s.inconsistentEdges === 0 && s.triangles > 0;
  const result = checkMesh({ process: { kind: "fdm", ...process }, parts: [{ id: piece, name, mesh: r.mesh }] }, { locale: "ko" });
  const findings: UploadFinding[] = result.findings.map((f) => ({ ruleId: f.ruleId, severity: f.severity, message: f.message, evidence: f.evidence, ...(f.fix ? { fix: f.fix } : {}) }));
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    mesh: r.mesh, shells: s.shells.length,
    piece: { piece, label, triangles: s.triangles, bytes: stl.length, sizeMm: [0, 1, 2].map((k) => r2(s.bbox.max[k] - s.bbox.min[k])) as V3, volumeMm3: r2(s.signedVolume), closed, openEdges: s.openEdges + s.nonManifoldEdges + s.inconsistentEdges, findings, skipped: result.skipped.map((x) => x.why) }
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function toManifold(mesh: IndexedMesh): Promise<any> {
  const { Manifold, Mesh } = await loadKernel();
  const body = new Manifold(new Mesh({ numProp: 3, vertProperties: Float32Array.from(mesh.positions), triVerts: Uint32Array.from(mesh.indices) }));
  const status = body.status();
  if (status !== "NoError" && status?.value !== 0 && status !== 0) { body.delete?.(); throw new HollowError(`도형 엔진이 이 메시를 닫힌 덩어리로 받지 않았어요(${String(status?.constructor?.name === "Object" ? JSON.stringify(status) : status)}).`, "verify"); }
  return body;
}
/** turnedK: 가르는 방향을 높이로 돌려 놓고 만든 덩어리면 그 방향(0·1). 좌표를 파일의 방향으로 되돌려 쓴다 */
export function fromManifold(body: any, header: string, turnedK: 0 | 1 | 2 = 2): Uint8Array {
  const m = body.getMesh();
  const stride = m.numProp, v = m.vertProperties as Float32Array, tri = m.triVerts as Uint32Array;
  const positions = new Float32Array((v.length / stride) * 3);
  const c0 = (turnedK + 1) % 3, c1 = (turnedK + 2) % 3;
  for (let i = 0; i < v.length / stride; i++) { positions[i * 3 + c0] = v[i * stride]; positions[i * 3 + c1] = v[i * stride + 1]; positions[i * 3 + turnedK] = v[i * stride + 2]; }
  // 다시 읽을 때 0.0001mm 안의 점은 한 점이 된다. 그래서 그런 점을 여기서 미리 합치고, 그 바람에 납작해진 삼각형은 뺀다
  const key = new Map<string, number>(), remap = new Uint32Array(v.length / stride);
  for (let i = 0; i < remap.length; i++) { const kx = `${Math.round(positions[i * 3] / 1e-4)},${Math.round(positions[i * 3 + 1] / 1e-4)},${Math.round(positions[i * 3 + 2] / 1e-4)}`; let id = key.get(kx); if (id === undefined) { id = i; key.set(kx, id); } remap[i] = id; }
  const kept: number[] = [];
  for (let t = 0; t < tri.length; t += 3) { const a = remap[tri[t]], b = remap[tri[t + 1]], c = remap[tri[t + 2]]; if (a !== b && b !== c && a !== c) kept.push(a, b, c); }
  return stlBytes(positions, kept, header);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** 가르는 자리를 꼭짓점과 겹치지 않게 아주 조금 옮긴다(겹치면 잘린 면에 바늘 같은 삼각형이 생긴다) */
function clearOfVertices(positions: ArrayLike<number>, k: number, at: number): number {
  const window = 0.05;
  const near: number[] = [at - window, at + window];
  for (let i = k; i < positions.length; i += 3) { const v = positions[i]; if (v > at - window && v < at + window) near.push(v); }
  near.sort((p, q) => p - q);
  // 원래 자리에서 가장 가까우면서 양옆 꼭짓점과 0.002mm 넘게 떨어진 틈의 가운데
  let best = at, bestCost = Infinity;
  for (let i = 0; i + 1 < near.length; i++) {
    const gap = near[i + 1] - near[i];
    if (gap < 0.004) continue;
    const lo = near[i] + 0.002, hi = near[i + 1] - 0.002;
    const c = at < lo ? lo : at > hi ? hi : at, cost = Math.abs(c - at);
    if (cost < bestCost) { bestCost = cost; best = c; }
  }
  return best;
}

export type SplitResult = { halves: [Uint8Array, Uint8Array]; pieces: [HollowPiece, HollowPiece]; atMm: number };

/**
 * 닫힌 메시를 평면으로 갈라 두 조각을 낸다. 잘린 면은 막혀서 조각마다 닫힌 덩어리다(manifold-3d).
 * 두 조각이 닫혔는지, 두 조각의 부피 합이 원래와 같은지 파일 바이트를 다시 읽어 확인하고, 틀리면 HollowError(verify).
 */
export async function splitClosed(mesh: IndexedMesh, wholeMm3: number, axis: SplitAxis, askedMm: number, process: Partial<ProcessSpec> | undefined, name: string): Promise<SplitResult> {
  const k = AXIS_K[axis];
  const atMm = clearOfVertices(mesh.positions, k, askedMm);
  const body = await toManifold(mesh);
  let parts: unknown[] = [];
  try {
    const normal: V3 = [0, 0, 0]; normal[k] = 1;
    // 첫째는 법선 쪽(좌표가 큰 쪽), 둘째는 반대쪽
    const [high, low] = body.splitByPlane(normal, atMm);
    parts = [high, low];
    const labels = HALF_LABEL[axis];
    const stlLow = fromManifold(low, `dalgrak forge hollow ${axis}-low`), stlHigh = fromManifold(high, `dalgrak forge hollow ${axis}-high`);
    const a = checkPiece(stlLow, "a", labels[0], process, `${name} ${labels[0]}`), b = checkPiece(stlHigh, "b", labels[1], process, `${name} ${labels[1]}`);
    if (!a.piece.triangles || !b.piece.triangles) throw new HollowError(`${AXIS_KO[axis]} 방향 ${mm(askedMm)}mm 자리는 파일 밖이라 한쪽 조각이 비어요. 가르는 자리를 파일 안으로 옮겨 주세요.`, "input");
    if (!a.piece.closed || !b.piece.closed) throw new HollowError(`가른 조각이 닫힌 덩어리로 나오지 않았어요(열린 모서리 ${a.piece.openEdges + b.piece.openEdges}개).`, "verify");
    const sum = a.piece.volumeMm3 + b.piece.volumeMm3;
    if (Math.abs(sum - wholeMm3) > Math.max(1, Math.abs(wholeMm3) * 2e-3)) throw new HollowError(`가른 두 조각의 부피 합(${mm(sum)}mm³)이 가르기 전(${mm(wholeMm3)}mm³)과 달라요.`, "verify");
    return { halves: [stlLow, stlHigh], pieces: [a.piece, b.piece], atMm: Math.round(atMm * 1000) / 1000 };
  } finally {
    for (const p of parts) (p as { delete?: () => void }).delete?.();
    body.delete?.();
  }
}

// ───────────── 속 비우기 ─────────────

const now = () => performance.now();

export async function makeHollow(source: IndexedMesh, opts: HollowOptions): Promise<HollowBuild> {
  const t0 = now();
  const limits = { gridNodes: HOLLOW_LIMITS.gridNodes(), timeMs: HOLLOW_LIMITS.timeMs(), innerTriangles: HOLLOW_LIMITS.innerTriangles(), ...opts.limits };
  const deadline = t0 + limits.timeMs;
  const wall = opts.wallMm, name = opts.name ?? "속 빈 파일";
  if (!(wall >= HOLLOW_LIMITS.wallMinMm && wall <= HOLLOW_LIMITS.wallMaxMm)) throw new HollowError(`벽 두께는 ${HOLLOW_LIMITS.wallMinMm}mm에서 ${HOLLOW_LIMITS.wallMaxMm}mm 사이로 정해 주세요. 달그락의 격자는 ${HOLLOW_LIMITS.wallMinMm}mm보다 얇은 벽을 담지 못해요.`);
  if (opts.split && opts.drain) throw new HollowError("물 빼는 구멍은 가르지 않는 한 덩어리에만 뚫어요. 가른 조각은 열려 있어서 구멍이 필요 없어요.");
  const stages: Array<{ stage: string; ms: number }> = [];
  let stageName = "", stageAt = t0, lastYield = t0;
  const begin = (stage: string) => { const t = now(); if (stageName) stages.push({ stage: stageName, ms: Math.round(t - stageAt) }); stageName = stage; stageAt = t; opts.onProgress?.(stage, 0); };
  /** 시간 상한을 보고, 오래 붙잡고 있었으면 다른 요청이 돌 수 있게 잠깐 놓는다 */
  const tick = async (fraction: number) => {
    const t = now();
    if (t > deadline) throw new HollowError(`속 비우기가 시간 상한(${Math.round(limits.timeMs / 1000)}초)을 넘어서 멈췄어요. 삼각형 수를 줄이거나(단순화) 벽 두께를 키워 다시 해 주세요.`, "limit");
    if (t - lastYield > 20) { opts.onProgress?.(stageName, fraction); await new Promise<void>((resolve) => setImmediate(resolve)); lastYield = now(); }
  };

  // 0. 원본: 내보낼 때의 정밀도(32비트)로 맞춘 좌표를 쓴다
  begin("메시 읽기");
  const nV = source.positions.length / 3, nT = Math.floor(source.indices.length / 3);
  const positions = new Float32Array(nV * 3);
  for (let i = 0; i < nV * 3; i++) positions[i] = source.positions[i];
  const before = analyzeMesh({ positions: Array.from(positions), indices: source.indices });
  if (before.openEdges || before.nonManifoldEdges || before.inconsistentEdges) throw new HollowError("닫힌 면이 아니라서 속을 비울 수 없어요. 슬라이서나 CAD에서 메시를 고친 뒤 다시 올려 주세요.");
  if (before.shells.length !== 1) throw new HollowError(`덩어리가 ${before.shells.length}개인 파일이에요. 속 비우기는 닫힌 덩어리 하나일 때만 해요. CAD에서 한 덩어리로 합치거나 따로 내보내 올려 주세요.`);
  if (before.signedVolume <= 0) throw new HollowError("면의 방향이 뒤집혀 있어 속을 비울 수 없어요. 슬라이서나 CAD에서 메시를 고친 뒤 다시 올려 주세요.");
  const bmin = before.bbox.min, size = [0, 1, 2].map((k) => before.bbox.max[k] - bmin[k]) as V3;
  if (Math.min(...size) <= 2 * wall) throw new HollowError(`가장 짧은 방향이 ${mm(Math.min(...size))}mm라서 벽 ${mm(wall)}mm를 양쪽에 남기면 빈 공간이 생기지 않아요.`);
  const tri = new Float64Array(nT * 9);
  for (let t = 0; t < nT; t++) for (let v = 0; v < 3; v++) { const p = source.indices[t * 3 + v] * 3; tri[t * 9 + v * 3] = positions[p]; tri[t * 9 + v * 3 + 1] = positions[p + 1]; tri[t * 9 + v * 3 + 2] = positions[p + 2]; }
  await tick(1);

  // 1. 격자와 안팎
  begin("안팎 가리기");
  const { grid, wantedCellMm } = planGrid(bmin, size, wall, limits.gridNodes);
  const { h, o, n } = grid, [nx, ny, nz] = n;
  const flags = new Int8Array(grid.total);
  let bad = fillInside(tri, grid, flags);
  if (bad) {
    // 격자를 조금 옮겨 한 번 더 해 본다
    flags.fill(0); grid.o = o.map((v, k) => v - h * [0.211, 0.173, 0][k]) as V3;
    bad = fillInside(tri, grid, flags);
    if (bad) throw new HollowError(`안팎을 가리지 못한 줄이 ${bad}개 있어요. 면이 겹치거나 뒤집힌 곳이 있을 수 있어요. 슬라이서나 CAD에서 메시를 고친 뒤 다시 올려 주세요.`, "verify");
  }
  const [ox, oy, oz] = grid.o;
  await tick(1);

  // 2. 안쪽 점의 거리 (벽 두께 근처까지만 정확히 재고, 더 깊은 곳은 '깊다'로 둔다)
  begin("삼각형 묶기");
  const bvh = buildBvh(tri);
  await tick(1);
  begin("거리 재기");
  // 안쪽 면을 몇 칸마다 뽑을지 먼저 어림한다: 삼각형 수는 겉넓이 ÷ 걸음² 의 아홉 배쯤이다(사면체로 뽑을 때).
  // 처음에는 한 걸음이 벽 두께의 절반쯤 되게 한다(안쪽 면은 보이지 않는 면이라 더 촘촘할 필요가 없고, 파일이 가벼워진다)
  let area = 0;
  for (let t = 0; t < nT; t++) { const q = t * 9; const ux = tri[q + 3] - tri[q], uy = tri[q + 4] - tri[q + 1], uz = tri[q + 5] - tri[q + 2], wx = tri[q + 6] - tri[q], wy = tri[q + 7] - tri[q + 1], wz = tri[q + 8] - tri[q + 2]; area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2; }
  const maxStride = Math.max(1, Math.floor(wall / h + 1e-9));
  let stride = Math.min(maxStride, Math.max(1, Math.floor(wall / 2 / h + 1e-9)));
  const firstStride = stride;
  while (stride < maxStride && (2.4 * area) / (h * stride) ** 2 > limits.innerTriangles) stride++;
  const levelOf = (s: number) => wall + 0.25 * h * (s - 1);
  /** s칸마다 뽑을 때 면 둘레의 점이 모두 정확한 값을 갖는 데 필요한 거리 */
  const bandOf = (s: number) => levelOf(s) + 1.8 * s * h + h;
  const dist = new Float32Array(grid.total);
  const B = 4, bn = n.map((v) => Math.ceil(v / B)) as V3;
  const deep = new Uint8Array(bn[0] * bn[1] * bn[2]);
  let maxDepth = 0, band = 0;
  /** 안쪽 점마다 겉면까지의 거리를 잰다. band보다 깊은 곳은 band로 둔다 */
  const measure = async (upTo: number) => {
    band = upTo; maxDepth = 0;
    const band2 = band * band;
    // 네 칸짜리 덩이의 가운데가 겉면에서 멀면 그 덩이는 통째로 깊은 곳이다
    deep.fill(0);
    const reach = band + 1.5 * Math.sqrt(3) * h + 1e-6, reach2 = reach * reach;
    for (let bk = 0; bk < bn[2]; bk++) {
      for (let bj = 0; bj < bn[1]; bj++) for (let bi = 0; bi < bn[0]; bi++) {
        const ci = Math.min(nx - 1, bi * B + 1), cj = Math.min(ny - 1, bj * B + 1), ck = Math.min(nz - 1, bk * B + 1);
        if (!flags[(ck * ny + cj) * nx + ci]) continue;
        if (bvh.nearest2(ox + (bi * B + 1.5) * h, oy + (bj * B + 1.5) * h, oz + (bk * B + 1.5) * h, reach2) >= reach2) deep[(bk * bn[1] + bj) * bn[0] + bi] = 1;
      }
      await tick(0.1 * (bk / bn[2]));
    }
    for (let k = 0; k < nz; k++) {
      const pz = oz + k * h, bk = (k / B) | 0;
      for (let j = 0; j < ny; j++) {
        const py = oy + j * h, row = (k * ny + j) * nx, brow = (bk * bn[1] + ((j / B) | 0)) * bn[0];
        let prev = band, seed = -1;
        for (let i = 0; i < nx; i++) {
          if (!flags[row + i]) { prev = 0; seed = -1; continue; }
          let d: number;
          if (deep[brow + ((i / B) | 0)]) { d = band; seed = -1; }
          else {
            // 옆 점보다 한 칸 넘게 멀 수 없다. 옆 점에서 가장 가까웠던 삼각형부터 재 본다
            const bound = Math.min(band, prev + h + 1e-9);
            d = Math.sqrt(bvh.nearest2(ox + i * h, py, pz, bound === band ? band2 : bound * bound, seed));
            seed = bvh.hit();
          }
          dist[row + i] = d; prev = d;
          if (d > maxDepth) maxDepth = d;
        }
      }
      await tick(0.1 + 0.9 * (k / nz));
    }
  };
  await measure(bandOf(Math.min(maxStride, stride + 1)));
  if (maxDepth <= wall) throw new HollowError(`빈 공간이 생기지 않아요. 가장 깊은 곳도 겉면에서 ${mm(maxDepth)}mm라서 벽 ${mm(wall)}mm를 남기면 속이 다 차요. 벽 두께를 줄이거나 파일을 키워 주세요.`);

  // 3. 안쪽 면
  begin("안쪽 면 뽑기");
  const notes: string[] = [];
  if (h > wantedCellMm + 1e-9) notes.push(`파일이 커서 격자 한 칸을 ${mm(wantedCellMm)}mm에서 ${h}mm로 키웠어요(격자 상한 ${limits.gridNodes.toLocaleString("ko-KR")}점). 안쪽 면이 그만큼 거칠어요.`);
  // 삼각형이 상한을 넘으면 더 성기게 뽑는다(한 걸음은 벽 두께까지). 성기게 뽑을수록 면이 덜 정확해서, 그만큼 벽을 두껍게 잡는다
  let inner: Inner | null = null, level = wall, method: "nets" | "tets" = "nets";
  const ensureBand = async () => { if (bandOf(stride) > band + 1e-9) { begin("거리 다시 재기"); await measure(bandOf(stride)); begin("안쪽 면 뽑기"); } };
  // 먼저 삼각형이 적게 나오는 방식으로 뽑고, 닫힌 면이 아니면(좁은 목 같은 곳) 늘 닫힌 면이 나오는 사면체 방식으로 다시 뽑는다
  for (; ; stride++) {
    await ensureBand();
    level = levelOf(stride);
    inner = extractNets(grid, flags, dist, level, stride, limits.innerTriangles);
    await tick(Math.min(1, stride / 4));
    if (inner || stride >= maxStride) break;
  }
  if (opts.tetsOnly || !inner || !isClosedSurface(inner)) {
    method = "tets";
    stride = firstStride;
    while (stride < maxStride && (9 * area) / (h * stride) ** 2 > limits.innerTriangles) stride++;
    for (; ; stride++) {
      await ensureBand();
      level = levelOf(stride);
      inner = extractInner(grid, flags, dist, level, stride, limits.innerTriangles);
      await tick(Math.min(1, stride / 4));
      if (inner || stride >= maxStride) break;
    }
  }
  if (!inner) throw new HollowError(`안쪽 면의 삼각형이 상한(${limits.innerTriangles.toLocaleString("ko-KR")}개)을 넘어요. 벽 두께를 키우면 안쪽 면을 더 성기게 뽑을 수 있어요. 아니면 슬라이서에서 속을 비워 주세요.`, "limit");
  if (method === "tets") notes.push("안쪽 면이 좁게 맞닿는 곳이 있어서 삼각형이 더 많이 나오는 방식(칸을 사면체로 나눠 뽑기)으로 뽑았어요.");
  if (stride > 1) notes.push(`안쪽 면은 격자 ${stride}칸마다(${mm(h * stride)}mm) 뽑았어요. 그만큼 면이 덜 정확해서 벽을 ${mm(level)}mm로 조금 두껍게 잡았어요.`);
  let cavityNodes = 0;
  for (let i = 0; i < grid.total; i++) if (flags[i] && dist[i] > level) cavityNodes++;
  if (!cavityNodes || !inner.indices.length) throw new HollowError(`빈 공간이 생기지 않아요. 가장 깊은 곳도 겉면에서 ${mm(maxDepth)}mm라서 벽 ${mm(wall)}mm를 남기면 속이 다 차요. 벽 두께를 줄이거나 파일을 키워 주세요.`);
  const step = h * stride;

  // 빈 방마다 부피와 상자. 너무 작은 방은 메운다(부품이 못 들어가고, 레진은 안에 갇힌다)
  const iV = inner.positions.length / 3, iT = inner.indices.length / 3;
  const parent = new Int32Array(iV).map((_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < iT; t++) { const a = find(inner.indices[t * 3]), b = find(inner.indices[t * 3 + 1]); if (a !== b) parent[a] = b; const c = find(inner.indices[t * 3 + 2]), b2 = find(b); if (c !== b2) parent[c] = b2; }
  type Room = { volume: number; area: number; min: V3; max: V3; lowest: number };
  const rooms = new Map<number, Room>();
  const ip = inner.positions;
  for (let t = 0; t < iT; t++) {
    const ia = inner.indices[t * 3] * 3, ib = inner.indices[t * 3 + 1] * 3, ic = inner.indices[t * 3 + 2] * 3;
    const root = find(inner.indices[t * 3]);
    let r = rooms.get(root);
    if (!r) { r = { volume: 0, area: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], lowest: inner.indices[t * 3] }; rooms.set(root, r); }
    r.volume += (ip[ia] * (ip[ib + 1] * ip[ic + 2] - ip[ib + 2] * ip[ic + 1]) - ip[ia + 1] * (ip[ib] * ip[ic + 2] - ip[ib + 2] * ip[ic]) + ip[ia + 2] * (ip[ib] * ip[ic + 1] - ip[ib + 1] * ip[ic])) / 6;
    const ux = ip[ib] - ip[ia], uy = ip[ib + 1] - ip[ia + 1], uz = ip[ib + 2] - ip[ia + 2], wx = ip[ic] - ip[ia], wy = ip[ic + 1] - ip[ia + 1], wz = ip[ic + 2] - ip[ia + 2];
    r.area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    for (const p of [ia, ib, ic]) { for (let c = 0; c < 3; c++) { if (ip[p + c] < r.min[c]) r.min[c] = ip[p + c]; if (ip[p + c] > r.max[c]) r.max[c] = ip[p + c]; } if (ip[p + 2] < ip[r.lowest * 3 + 2]) r.lowest = p / 3; }
  }
  // 안쪽 면의 법선은 빈 속을 향하므로 방마다 부피가 음수다
  const allCavity = [...rooms.values()].reduce((sum, r) => sum + Math.max(0, -r.volume), 0), allArea = [...rooms.values()].reduce((sum, r) => sum + r.area, 0);
  const minRoom = Math.max(50, (4 * step) ** 3);
  const kept = new Set<number>();
  let filledSmall = 0;
  for (const [root, r] of rooms) { if (-r.volume >= minRoom) kept.add(root); else filledSmall++; }
  if (!kept.size) throw new HollowError(`빈 공간이 너무 작아요(가장 큰 방도 ${mm(Math.max(0, ...[...rooms.values()].map((r) => -r.volume)))}mm³). 벽 ${mm(wall)}mm를 남기면 쓸 만한 속이 생기지 않아요. 벽 두께를 줄이거나 파일을 키워 주세요.`);
  if (filledSmall) notes.push(`${mm(minRoom)}mm³보다 작은 빈 방 ${filledSmall}개는 메웠어요.`);
  const keptRooms = [...kept].map((root) => rooms.get(root)!).sort((p, q) => p.volume - q.volume);
  const innerIdx: number[] = [];
  for (let t = 0; t < iT; t++) if (kept.has(find(inner.indices[t * 3]))) innerIdx.push(inner.indices[t * 3], inner.indices[t * 3 + 1], inner.indices[t * 3 + 2]);
  const cavityMm3 = keptRooms.reduce((sum, r) => sum - r.volume, 0);
  await tick(1);

  // 4. 검증: 부피(격자로 센 값과 안쪽 면으로 잰 값), 벽 두께
  begin("검증");
  const cavityGridMm3 = cavityNodes * h ** 3;
  const volumeTol = 0.02 * cavityGridMm3 + 0.35 * allArea * step;
  if (Math.abs(allCavity - cavityGridMm3) > volumeTol) throw new HollowError(`빈 속의 부피가 두 가지 계산에서 달라요(안쪽 면으로 ${mm(allCavity)}mm³, 격자로 ${mm(cavityGridMm3)}mm³). 파일을 내지 않았어요.`, "verify");
  // 벽: 안쪽 면의 꼭짓점과 삼각형 가운데에서 원본 겉면까지 다시 잰다
  const SAMPLES = 40_000;
  const far2 = (wall * 4 + 10) ** 2;
  let minWall2 = Infinity, wallSamples = 0;
  const keptVert = new Uint8Array(iV);
  for (const i of innerIdx) keptVert[i] = 1;
  const vStep = Math.max(1, Math.floor(iV / SAMPLES));
  for (let i = 0; i < iV; i += vStep) { if (!keptVert[i]) continue; const d = bvh.nearest2(ip[i * 3], ip[i * 3 + 1], ip[i * 3 + 2], far2); if (d < minWall2) minWall2 = d; wallSamples++; if ((wallSamples & 1023) === 0) await tick(0.3 * (i / iV)); }
  const tStep = Math.max(1, Math.floor(innerIdx.length / 3 / SAMPLES));
  for (let t = 0; t < innerIdx.length / 3; t += tStep) {
    const a = innerIdx[t * 3] * 3, b = innerIdx[t * 3 + 1] * 3, c = innerIdx[t * 3 + 2] * 3;
    const d = bvh.nearest2((ip[a] + ip[b] + ip[c]) / 3, (ip[a + 1] + ip[b + 1] + ip[c + 1]) / 3, (ip[a + 2] + ip[b + 2] + ip[c + 2]) / 3, far2);
    if (d < minWall2) minWall2 = d; wallSamples++;
    if ((wallSamples & 1023) === 0) await tick(0.3 + 0.3 * (t / (innerIdx.length / 3)));
  }
  const minWallMm = Math.sqrt(minWall2);
  if (minWallMm < 0.85 * wall) throw new HollowError(`벽이 정한 값보다 얇게 나온 곳이 있어요(가장 얇은 곳 ${mm(minWallMm)}mm, 정한 벽 ${mm(wall)}mm). 파일을 내지 않았어요.`, "verify");

  // 5. 한 덩어리: 겉면(원본 그대로) + 안쪽 면
  const outPos = new Float32Array(nV * 3 + iV * 3);
  outPos.set(positions); outPos.set(ip, nV * 3);
  const outIdx = new Uint32Array(nT * 3 + innerIdx.length);
  for (let i = 0; i < nT * 3; i++) outIdx[i] = source.indices[i];
  for (let i = 0; i < innerIdx.length; i++) outIdx[nT * 3 + i] = innerIdx[i] + nV;
  let whole = stlBytes(outPos, outIdx, "dalgrak forge hollow");
  await tick(0.7);
  let wholeCheck = checkPiece(whole, "whole", "속 빈 한 덩어리", opts.process, name);
  const verifyWhole = (c: Checked, what: string) => { if (!c.piece.closed) throw new HollowError(`${what}이 닫힌 덩어리로 나오지 않았어요(열린 모서리 ${c.piece.openEdges}개). 파일을 내지 않았어요.`, "verify"); };
  verifyWhole(wholeCheck, "속 빈 파일");
  if (wholeCheck.shells !== 1 + keptRooms.length) throw new HollowError(`속 빈 파일의 덩어리 수가 맞지 않아요(겉 1개와 빈 방 ${keptRooms.length}개여야 하는데 ${wholeCheck.shells}개). 파일을 내지 않았어요.`, "verify");
  const outerMm3 = before.signedVolume, shellMm3 = outerMm3 - cavityMm3;
  if (Math.abs(wholeCheck.piece.volumeMm3 - shellMm3) > Math.max(1, shellMm3 * 1e-3)) throw new HollowError(`속 빈 파일의 부피(${mm(wholeCheck.piece.volumeMm3)}mm³)가 겉 부피에서 빈 속을 뺀 값(${mm(shellMm3)}mm³)과 달라요. 파일을 내지 않았어요.`, "verify");
  await tick(1);

  // 6. 부품 묶음이 들어가는지
  begin("부품 자리 보기");
  const big = keptRooms[0];
  const cavityBoxMm = [0, 1, 2].map((k) => Math.round((big.max[k] - big.min[k]) * 10) / 10) as V3;
  let fit: HollowSummary["fit"];
  /** 덧살(가르는 방향으로 선 원기둥)을 빈 속에서 뺀 뒤에도 부품 상자가 들어가는지. 부품이 없거나 처음부터 안 들어가면 따지지 않는다 */
  let bossesFit: (bosses: JointBoss[]) => boolean = () => true;
  if (!opts.needMm) fit = { verdict: "no_parts", text: "안에 들어갈 부품 배치가 아직 없어서 들어가는지 재지 못했어요." };
  else {
    const cav = new Uint8Array(grid.total);
    const lo: V3 = [nx, ny, nz], hi: V3 = [0, 0, 0];
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const row = (k * ny + j) * nx; for (let i = 0; i < nx; i++) if (flags[row + i] && dist[row + i] > level) { cav[row + i] = 1; if (i < lo[0]) lo[0] = i; if (i > hi[0]) hi[0] = i; if (j < lo[1]) lo[1] = j; if (j > hi[1]) hi[1] = j; if (k < lo[2]) lo[2] = k; if (k > hi[2]) hi[2] = k; } }
    await tick(0.3);
    const found = boxFits(grid, cav, lo, hi, opts.needMm, step - h);
    const need = opts.needMm, origin: V3 = [ox, oy, oz];
    if (found) bossesFit = (bosses) => {
      const k = opts.split ? AXIS_K[opts.split.axis] : 2, a1 = (k + 1) % 3, a2 = (k + 2) % 3;
      const left = cav.slice();
      for (const b of bosses) {
        const r = b.radiusMm + h, from: V3 = [0, 0, 0], to: V3 = [0, 0, 0];
        for (const c of [0, 1, 2]) { const half = c === k ? b.halfMm + h : r; from[c] = Math.max(0, Math.floor((b.centerMm[c] - half - origin[c]) / h)); to[c] = Math.min(n[c] - 1, Math.ceil((b.centerMm[c] + half - origin[c]) / h)); }
        for (let kk = from[2]; kk <= to[2]; kk++) for (let j = from[1]; j <= to[1]; j++) for (let i = from[0]; i <= to[0]; i++) {
          const p = [origin[0] + i * h, origin[1] + j * h, origin[2] + kk * h];
          if (Math.hypot(p[a1] - b.centerMm[a1], p[a2] - b.centerMm[a2]) <= r) left[(kk * ny + j) * nx + i] = 0;
        }
      }
      return !!boxFits(grid, left, lo, hi, need, step - h);
    };
    const needText = opts.needMm.map(mm).join(" × ");
    const turned = found && found.perm.join("") !== "012" ? ` 부품 묶음을 돌려 넣은 경우예요(부품의 ${found.perm.map((src, k) => `${AXIS_KO[(["x", "y", "z"] as const)[src]]}를 파일의 ${AXIS_KO[(["x", "y", "z"] as const)[k]]} 방향으로`).join(", ")}).` : "";
    fit = found
      ? { verdict: "fits", text: `부품 묶음에 필요한 상자(${needText}mm)가 빈 속 안에 들어가는 자리가 있어요.${turned} 격자 ${mm(h)}mm로 본 값이에요. 전선과 튀어나온 단자는 들어 있지 않고, 갈라서 넣는 길은 보지 않았어요.` }
      : { verdict: "short", text: `부품 묶음에 필요한 상자(${needText}mm)가 빈 속 안에 들어가는 자리를 찾지 못했어요. 가장 큰 빈 방의 상자는 ${cavityBoxMm.map(mm).join(" × ")}mm예요. 여섯 방향으로 돌려 봤어요. 벽을 줄이거나 파일을 키우거나 부품을 줄여야 해요.` };
  }
  await tick(1);

  // 7. 물 빼는 구멍 (가르지 않을 때만)
  let drain: HollowSummary["drain"] = null;
  if (opts.drain) {
    begin("물 빼는 구멍");
    const d = opts.drain.diameterMm, r = d / 2;
    const dnotes: string[] = [];
    const spots: V3[] = [];
    for (const room of keptRooms) {
      const lowest: V3 = [ip[room.lowest * 3], ip[room.lowest * 3 + 1], ip[room.lowest * 3 + 2]];
      spots.push(lowest);
      if (opts.drain.count === 2) {
        // 둘째 구멍(공기가 들어갈 길): 같은 방의 아래쪽에서 첫째와 가장 먼 곳
        const zTop = room.min[2] + 0.2 * (room.max[2] - room.min[2]);
        let bestD = 0, best = -1;
        const root = find(room.lowest);
        for (let i = 0; i < iV; i++) { if (!keptVert[i] || ip[i * 3 + 2] > zTop || find(i) !== root) continue; const dd = Math.hypot(ip[i * 3] - lowest[0], ip[i * 3 + 1] - lowest[1]); if (dd > bestD) { bestD = dd; best = i; } }
        if (best >= 0 && bestD >= 2 * d) spots.push([ip[best * 3], ip[best * 3 + 1], ip[best * 3 + 2]]);
        else dnotes.push("둘째 구멍을 뚫을 만큼 떨어진 자리를 찾지 못한 빈 방이 있어요. 그 방에는 구멍을 하나만 뚫었어요.");
      }
    }
    const { Manifold } = await loadKernel();
    let body = await toManifold(wholeCheck.mesh);
    try {
      for (const s of spots) {
        // 빈 속의 낮은 곳에서 아래로 곧게, 파일의 바닥 밖까지
        const top = s[2] + Math.max(d, 2 * step), bottom = bmin[2] - 1;
        const tool = Manifold.cylinder(top - bottom, r, r, 32).translate([s[0], s[1], bottom]);
        const next = body.subtract(tool);
        tool.delete?.(); body.delete?.(); body = next;
      }
      whole = fromManifold(body, "dalgrak forge hollow drained");
    } finally { body.delete?.(); }
    const drained = checkPiece(whole, "whole", "속 빈 한 덩어리 (물 빼는 구멍)", opts.process, name);
    verifyWhole(drained, "구멍을 뚫은 파일");
    const removedMax = spots.length * Math.PI * r * r * (size[2] + 2);
    if (drained.piece.volumeMm3 > shellMm3 + 1 || drained.piece.volumeMm3 < shellMm3 - removedMax - 1) throw new HollowError(`구멍을 뚫은 파일의 부피(${mm(drained.piece.volumeMm3)}mm³)가 계산 범위를 벗어났어요. 파일을 내지 않았어요.`, "verify");
    if (drained.shells !== 1) dnotes.push(`구멍을 뚫은 뒤에도 덩어리가 ${drained.shells}개예요. 밖과 이어지지 않은 빈 방이 남아 있을 수 있어요.`);
    dnotes.push("구멍은 빈 방마다 가장 낮은 곳에서 아래(높이 방향)로 곧게 뚫었어요. 그 아래에 다른 부분이 있으면 그것도 지나가요. 뽑는 방향이 다르면 슬라이서에서 구멍을 다시 내 주세요.");
    wholeCheck = drained;
    drain = { diameterMm: d, holes: spots.length, notes: dnotes };
    await tick(1);
  }

  // 8. 두 쪽으로 가르기
  let split: HollowSummary["split"] = null, halves: [Uint8Array, Uint8Array] | null = null, joint: HollowJoint | undefined, flat: [HollowPiece, HollowPiece] | undefined;
  const pieces: HollowPiece[] = [wholeCheck.piece];
  if (opts.split) {
    begin("두 쪽으로 가르기");
    await tick(0);
    try {
      const done = await splitClosed(wholeCheck.mesh, wholeCheck.piece.volumeMm3, opts.split.axis, opts.split.atMm, opts.process, name);
      halves = done.halves; pieces.push(...done.pieces);
      split = { ok: true, axis: opts.split.axis, atMm: done.atMm, askedMm: opts.split.atMm };
      if (Math.abs(done.atMm - opts.split.atMm) > 1e-6) notes.push(`가르는 자리가 꼭짓점과 겹쳐서 ${mm(Math.abs(done.atMm - opts.split.atMm) * 1000)}µm 옮겼어요.`);
      // 맞춤 턱과 핀: 끼움 여유가 있을 때만. 계획이나 검증에서 떨어지면 방금 만든 평평한 조각을 그대로 낸다
      const asked = opts.joint ?? { asked: "auto" as const, clearanceMm: null, clearanceFrom: null };
      const none = (why: string): HollowJoint => ({ asked: asked.asked, clearanceMm: asked.clearanceMm, clearanceFrom: asked.clearanceFrom, applied: false, lip: { ok: false, why }, pins: { ok: false, why }, checks: [], fellBack: [] });
      if (asked.asked === "none") joint = none("'턱 없이'를 골라서 넣지 않았어요.");
      else if (asked.clearanceMm == null) joint = none("끼움 여유를 몰라서 넣지 않았어요. 이은 하우징 부위의 끼움 공차(toleranceMm)나 프린터 오차(printer.printToleranceMm)를 정하거나, 화면에 끼움 여유를 적어 주세요. 달그락이 대신 고르지 않아요.");
      else if (!(asked.clearanceMm > 0)) joint = none("끼움 여유가 0이라 넣지 않았어요. 턱과 홈, 핀과 구멍 사이에는 틈이 있어야 끼워져요.");
      else {
        begin("맞춤 턱과 핀");
        await tick(0);
        try {
          const made = await addJoint({
            solid: { positions: Array.from(positions), indices: source.indices }, whole: wholeCheck.mesh, axis: opts.split.axis, atMm: done.atMm, wallMm: wall, clearanceMm: asked.clearanceMm,
            flatMm3: [done.pieces[0].volumeMm3, done.pieces[1].volumeMm3], process: opts.process, name, bossesFit, tick: () => tick(0.5), breakVerify: asked.breakVerify
          });
          flat = done.pieces; halves = made.halves; pieces.splice(1, 2, ...made.pieces);
          joint = { asked: "auto", clearanceMm: asked.clearanceMm, clearanceFrom: asked.clearanceFrom, applied: true, ...made.joint };
        } catch (error) {
          if (!(error instanceof HollowError) || error.code === "limit") throw error;
          joint = none(error.code === "verify" ? `턱과 핀을 넣은 조각이 검증에서 떨어져서 평평하게 가른 조각을 냈어요. (${error.message})` : error.message);
          if (error.code === "verify") joint.fellBack = [error.message];
        }
      }
      if (!joint.applied) notes.push("가른 면은 평평하게 막혀 있어요. 두 쪽을 맞추는 턱이나 핀이 없어서, 접착제나 테이프로 붙이거나 슬라이서의 자르기 기능에서 맞춤 핀을 넣어야 해요.");
    } catch (error) {
      if (!(error instanceof HollowError) || error.code === "input") throw error;
      split = { ok: false, why: `${error.message} 한 덩어리 파일만 냈어요. 슬라이서의 자르기(Cut) 기능으로 ${AXIS_KO[opts.split.axis]} 방향 ${mm(opts.split.atMm)}mm 자리에서 갈라 주세요.` };
    }
  }
  begin("끝");
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const summary: HollowSummary = {
    wallMm: wall, mode: opts.split ? "split" : "whole",
    grid: { cellMm: h, wantedCellMm, nodes: grid.total, stride },
    outerMm3: r2(outerMm3), cavityMm3: r2(cavityMm3), cavityGridMm3: r2(cavityGridMm3), shellMm3: r2(wholeCheck.piece.volumeMm3),
    cavities: keptRooms.length, filledSmall, cavityBoxMm, minWallMm: r2(minWallMm), wallSamples,
    fit, split, drain, ...(joint ? { joint } : {}), pieces, notes,
    timing: { totalMs: Math.round(now() - t0), triangles: nT, heapMb: Math.round(process.memoryUsage().rss / 1e6), stages }
  };
  opts.onProgress?.("끝", 1);
  return { whole, halves, summary, ...(flat ? { flat } : {}) };
}
