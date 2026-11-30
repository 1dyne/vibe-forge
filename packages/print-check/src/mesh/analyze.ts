// Mesh topology and geometry measures used by the mesh rules.
import type { IndexedMesh } from "../types.js";

export type MeshStats = {
  triangles: number;
  bbox: { min: [number, number, number]; max: [number, number, number] };
  /** Edges used by exactly one triangle */
  openEdges: number;
  /** Edges used by more than two triangles */
  nonManifoldEdges: number;
  /** Manifold edges whose two triangles traverse it in the same direction (inconsistent winding) */
  inconsistentEdges: number;
  /** Signed volume by the divergence theorem, mm³ (negative = inside out) */
  signedVolume: number;
  degenerate: number;
  /** Connected shells (sharing vertices), each with its signed volume and bbox diagonal */
  shells: Array<{ triangles: number; volume: number; diagonal: number }>;
};

function v(m: IndexedMesh, i: number): [number, number, number] {
  return [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
}

export function triNormalArea(a: number[], b: number[], c: number[]): { nx: number; ny: number; nz: number; area: number } {
  const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
  const wx = c[0]! - a[0]!, wy = c[1]! - a[1]!, wz = c[2]! - a[2]!;
  const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
  const len = Math.hypot(x, y, z);
  return len === 0 ? { nx: 0, ny: 0, nz: 0, area: 0 } : { nx: x / len, ny: y / len, nz: z / len, area: len / 2 };
}

export function analyzeMesh(m: IndexedMesh): MeshStats {
  const nTri = Math.floor(m.indices.length / 3);
  const nV = m.positions.length / 3;
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nV; i++) for (let k = 0; k < 3; k++) { const x = m.positions[i * 3 + k]!; if (x < min[k]!) min[k] = x; if (x > max[k]!) max[k] = x; }

  // edges: key = lo*nV+hi ; value = [count, forwardCount]
  const edges = new Map<number, [number, number]>();
  let degenerate = 0, signedVolume = 0;
  // union-find over vertices for shells
  const parent = new Int32Array(nV).map((_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]!]!; x = parent[x]!; } return x; };
  const unite = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
  const triVol = new Float64Array(nTri);

  for (let t = 0; t < nTri; t++) {
    const ia = m.indices[t * 3]!, ib = m.indices[t * 3 + 1]!, ic = m.indices[t * 3 + 2]!;
    const a = v(m, ia), b = v(m, ib), c = v(m, ic);
    if (ia === ib || ib === ic || ia === ic || triNormalArea(a, b, c).area < 1e-12) degenerate++;
    const vol = (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    triVol[t] = vol; signedVolume += vol;
    unite(ia, ib); unite(ib, ic);
    for (const [p, q] of [[ia, ib], [ib, ic], [ic, ia]] as const) {
      if (p === q) continue;
      const lo = Math.min(p, q), hi = Math.max(p, q), key = lo * nV + hi;
      const e = edges.get(key) ?? [0, 0];
      e[0]++; if (p === lo) e[1]++;
      edges.set(key, e);
    }
  }
  let openEdges = 0, nonManifoldEdges = 0, inconsistentEdges = 0;
  for (const [count, fwd] of edges.values()) {
    if (count === 1) openEdges++;
    else if (count > 2) nonManifoldEdges++;
    else if (fwd !== 1) inconsistentEdges++;
  }
  const shellMap = new Map<number, { triangles: number; volume: number; min: number[]; max: number[] }>();
  for (let t = 0; t < nTri; t++) {
    const ia = m.indices[t * 3]!;
    const r = find(ia);
    let s = shellMap.get(r);
    if (!s) { s = { triangles: 0, volume: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; shellMap.set(r, s); }
    s.triangles++; s.volume += triVol[t]!;
    for (const i of [ia, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!]) for (let k = 0; k < 3; k++) { const x = m.positions[i * 3 + k]!; if (x < s.min[k]!) s.min[k] = x; if (x > s.max[k]!) s.max[k] = x; }
  }
  const shells = [...shellMap.values()].map((s) => ({ triangles: s.triangles, volume: s.volume, diagonal: Math.hypot(s.max[0]! - s.min[0]!, s.max[1]! - s.min[1]!, s.max[2]! - s.min[2]!) }));
  return { triangles: nTri, bbox: { min, max }, openEdges, nonManifoldEdges, inconsistentEdges, signedVolume, degenerate, shells };
}

/**
 * Downward-facing area steeper than `limitDeg` from vertical, excluding faces lying on the bed
 * (all three vertices within `bedEps` of the lowest Z). Angle from vertical = asin(−nz).
 */
export function overhangArea(m: IndexedMesh, limitDeg: number, bedEps = 0.05): number {
  const nTri = Math.floor(m.indices.length / 3);
  let zMin = Infinity;
  for (let i = 2; i < m.positions.length; i += 3) zMin = Math.min(zMin, m.positions[i]!);
  const sinLimit = Math.sin((limitDeg * Math.PI) / 180);
  let area = 0;
  for (let t = 0; t < nTri; t++) {
    const a = v(m, m.indices[t * 3]!), b = v(m, m.indices[t * 3 + 1]!), c = v(m, m.indices[t * 3 + 2]!);
    const { nz, area: A } = triNormalArea(a, b, c);
    if (A === 0 || -nz <= sinLimit + 1e-9) continue;
    if (a[2] - zMin < bedEps && b[2] - zMin < bedEps && c[2] - zMin < bedEps) continue;
    area += A;
  }
  return area;
}
