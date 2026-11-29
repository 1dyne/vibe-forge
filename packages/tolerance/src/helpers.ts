// Builders for common fits, so callers do not hand-write loops.
// Every helper returns plain Stack objects (JSON-serialisable) that go into checkTolerances.

import type { Contributor, DimensionContributor, Distribution, Requirement, Stack, ThermalContributor, Tolerance } from "./types.js";

/** A dimension without direction: helpers decide the direction. */
export type Dim = {
  id: string;
  label?: string;
  nominal: number;
  tolerance?: Tolerance;
  preset?: string;
  distribution?: Distribution;
  adjustable?: boolean;
  sensitivity?: number;
  note?: string;
};

type Common = { id: string; title?: string; titleEn?: string; requirement?: Partial<Requirement>; uncertaintyMm?: number; extra?: Contributor[] };

const dim = (d: Dim, direction: 1 | -1, sensitivity?: number): DimensionContributor => {
  const out: DimensionContributor = { id: d.id, nominal: d.nominal, direction };
  if (d.label != null) out.label = d.label;
  if (d.tolerance != null) out.tolerance = d.tolerance;
  if (d.preset != null) out.preset = d.preset;
  if (d.distribution != null) out.distribution = d.distribution;
  if (d.adjustable != null) out.adjustable = d.adjustable;
  const s = (d.sensitivity ?? 1) * (sensitivity ?? 1);
  if (s !== 1) out.sensitivity = s;
  if (d.note != null) out.note = d.note;
  return out;
};

const req = (r: Partial<Requirement> | undefined, dflt: Requirement): Requirement => ({ ...dflt, ...r });

const stack = (c: Common, title: string, contributors: Contributor[], requirement: Requirement): Stack => {
  const s: Stack = { id: c.id, title: c.title ?? title, contributors: [...contributors, ...(c.extra ?? [])], requirement };
  if (c.titleEn != null) s.titleEn = c.titleEn;
  if (c.uncertaintyMm != null) s.uncertaintyMm = c.uncertaintyMm;
  return s;
};

/** Shaft in a hole. Gap = hole diameter − shaft diameter (diametral clearance). */
export function shaftInHole(o: Common & { hole: Dim; shaft: Dim; minClearance?: number; maxClearance?: number }): Stack {
  const r: Requirement = { min: o.minClearance ?? 0, label: "축이 구멍에 들어가야 해요", labelEn: "shaft must go into the hole" };
  if (o.maxClearance != null) { r.max = o.maxClearance; r.maxLabel = "축이 덜컹거리지 않아야 해요"; r.maxLabelEn = "shaft must not wobble"; r.maxKind = "should"; }
  return stack(o, "축-구멍 끼움", [dim(o.hole, 1), dim(o.shaft, -1)], req(o.requirement, r));
}

/**
 * A part in a pocket between two walls.
 * Give `pocket` (the pocket width as one dimension) or `walls` (positions of wall A and wall B from a common datum, B beyond A).
 * Gap = pocket − part (total play, both sides together).
 */
export function partInPocket(o: Common & { part: Dim; pocket?: Dim; walls?: [Dim, Dim]; minClearance?: number; maxPlay?: number }): Stack {
  const loop: Contributor[] = o.pocket ? [dim(o.pocket, 1)] : o.walls ? [dim(o.walls[1], 1), dim(o.walls[0], -1)] : [];
  loop.push(dim(o.part, -1));
  const r: Requirement = { min: o.minClearance ?? 0, label: "부품이 자리에 들어가야 해요", labelEn: "part must slide into the pocket" };
  if (o.maxPlay != null) { r.max = o.maxPlay; r.maxLabel = "부품이 덜컹거리지 않아야 해요"; r.maxLabelEn = "part must not rattle"; r.maxKind = "should"; }
  return stack(o, "부품-자리 끼움", loop, req(o.requirement, r));
}

/** Stacked heights under a lid. Gap = lid inner height − Σ part heights. */
export function stackUnderLid(o: Common & { lid: Dim; parts: Dim[]; minClearance?: number; maxClearance?: number }): Stack {
  const r: Requirement = { min: o.minClearance ?? 0, label: "뚜껑이 닫혀야 해요", labelEn: "lid must close" };
  if (o.maxClearance != null) { r.max = o.maxClearance; r.maxLabel = "안의 부품이 덜컹거리지 않아야 해요"; r.maxLabelEn = "parts must not rattle under the lid"; r.maxKind = "should"; }
  return stack(o, "쌓은 높이와 뚜껑", [dim(o.lid, 1), ...o.parts.map((p) => dim(p, -1))], req(o.requirement, r));
}

/**
 * Opening in a wall aligned to a connector, along one axis (e.g. height).
 * openingCenter and connectorCenter are positions from the same datum; connectorCenter may be a chain
 * (floor + bracket + connector height on the board), summed.
 * Returns two stacks: clearance on the low side and on the high side of the opening.
 *   low  = (connCenter − connSize/2) − (openCenter − openSize/2)
 *   high = (openCenter + openSize/2) − (connCenter + connSize/2)
 */
export function openingToConnector(o: { id: string; title?: string; titleEn?: string; axisLabel?: string; openingCenter: Dim | Dim[]; openingSize: Dim; connectorCenter: Dim | Dim[]; connectorSize: Dim; minClearance?: number; requirement?: Partial<Requirement>; uncertaintyMm?: number }): [Stack, Stack] {
  const oc = Array.isArray(o.openingCenter) ? o.openingCenter : [o.openingCenter];
  const cc = Array.isArray(o.connectorCenter) ? o.connectorCenter : [o.connectorCenter];
  const axis = o.axisLabel ?? "";
  const r: Requirement = { min: o.minClearance ?? 0, label: "커넥터(플러그)가 구멍에 걸리지 않고 들어가야 해요", labelEn: "plug must pass through the opening without catching" };
  const low = [...cc.map((d) => dim(d, 1)), dim(o.connectorSize, -1, 0.5), ...oc.map((d) => dim(d, -1)), dim(o.openingSize, 1, 0.5)];
  const high = [...oc.map((d) => dim(d, 1)), dim(o.openingSize, 1, 0.5), ...cc.map((d) => dim(d, -1)), dim(o.connectorSize, -1, 0.5)];
  const base = { title: o.title ?? "구멍-커넥터 정렬", ...(o.titleEn != null ? { titleEn: o.titleEn } : {}), ...(o.uncertaintyMm != null ? { uncertaintyMm: o.uncertaintyMm } : {}) };
  return [
    { id: `${o.id}-low`, ...base, title: `${base.title} (${axis}아래·왼쪽 여유)`, ...(o.titleEn != null ? { titleEn: `${o.titleEn} (low side)` } : {}), contributors: low, requirement: req(o.requirement, r) },
    { id: `${o.id}-high`, ...base, title: `${base.title} (${axis}위·오른쪽 여유)`, ...(o.titleEn != null ? { titleEn: `${o.titleEn} (high side)` } : {}), contributors: high, requirement: req(o.requirement, r) }
  ];
}

/** Thermal growth contributor (α · L · ΔT). */
export function thermal(o: Omit<ThermalContributor, "kind">): ThermalContributor {
  return { kind: "thermal", ...o };
}
