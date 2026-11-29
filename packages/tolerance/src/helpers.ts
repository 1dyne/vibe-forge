// Builders for common fits, so callers do not hand-write loops.
// Every helper returns plain Stack objects (JSON-serialisable) that go into checkTolerances.

import { josa, particle } from "./messages/particle.js";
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

/**
 * First answer from sparse data. Needs only:
 *  - the part size,
 *  - the space size, or the outer size and wall thickness of the box around it,
 *  - one process preset (e.g. "fdm-desktop") or a ± tolerance for the space (e.g. a housing region's toleranceMm).
 * Whatever is filled in by default is written to the stack's `assumed` / `assumedEn` notes, which the
 * assumed-tolerance rule reports. Without any tolerance for the space the stack is built with a missing
 * tolerance, so it is skipped — never passed.
 */
export type QuickFitInput = {
  id: string;
  title?: string; titleEn?: string;
  /** pocket: part between two walls (width/depth). hole: round part in a round hole (diameters). lid: height of the part under a lid. */
  kind: "pocket" | "hole" | "lid";
  part: { sizeMm: number; toleranceMm?: number; preset?: string; label?: string; labelEn?: string };
  space: { sizeMm: number; label?: string; labelEn?: string } | { outerMm: number; wallMm: number; walls?: number; label?: string; labelEn?: string };
  /** ± tolerance of every made dimension of the space (outer size, wall). */
  spaceToleranceMm?: number;
  /** Process preset for the space, used when spaceToleranceMm is absent. */
  spacePreset?: string;
  minClearance?: number;
  maxPlay?: number;
};

export function quickFit(o: QuickFitInput): Stack {
  const assumed: string[] = [];
  const assumedEn: string[] = [];
  const tol = (_nominal: number): Pick<Dim, "tolerance" | "preset"> =>
    o.spaceToleranceMm != null ? { tolerance: o.spaceToleranceMm } : o.spacePreset != null ? { preset: o.spacePreset } : {};
  if (o.spaceToleranceMm == null && o.spacePreset == null) {
    assumed.push("자리 쪽 공차가 없어서 계산하지 못했어요. 만드는 방법(예: fdm-desktop)이나 ±공차를 알려 주세요");
    assumedEn.push("no tolerance for the space was given, so the stack cannot be computed; give a process preset or a ± tolerance");
  }
  const spaceLabel = o.space.label ?? (o.kind === "lid" ? "뚜껑 안쪽 높이" : o.kind === "hole" ? "구멍 지름" : "자리 폭");
  const spaceLabelEn = o.space.labelEn ?? (o.kind === "lid" ? "inner height under the lid" : o.kind === "hole" ? "hole diameter" : "pocket width");
  const space: Dim[] = [];
  const minus: Dim[] = [];
  if ("sizeMm" in o.space) {
    space.push({ id: "space", label: spaceLabel, nominal: o.space.sizeMm, ...tol(o.space.sizeMm) });
  } else {
    const n = o.space.walls ?? (o.kind === "lid" ? 1 : 2);
    space.push({ id: "outer", label: `바깥 크기 (${spaceLabel} 계산용)`, nominal: o.space.outerMm, ...tol(o.space.outerMm) });
    for (let i = 0; i < n; i++) minus.push({ id: `wall-${i + 1}`, label: n > 1 ? `벽 두께 ${i + 1}` : "벽 두께", nominal: o.space.wallMm, ...tol(o.space.wallMm) });
    assumed.push(`${josa(spaceLabel, "을/를")} 바깥 크기 ${o.space.outerMm}mm에서 벽 ${o.space.wallMm}mm × ${n}${particle(String(n), "을/를")} 빼서 구했어요`);
    assumedEn.push(`${spaceLabelEn} taken as outer size ${o.space.outerMm} mm minus ${n} × ${o.space.wallMm} mm wall`);
  }
  const partLabel = o.part.label ?? "부품 크기";
  let part: Dim;
  if (o.part.toleranceMm != null) part = { id: "part", label: partLabel, nominal: o.part.sizeMm, tolerance: o.part.toleranceMm };
  else if (o.part.preset != null) part = { id: "part", label: partLabel, nominal: o.part.sizeMm, preset: o.part.preset };
  else {
    part = { id: "part", label: partLabel, nominal: o.part.sizeMm, preset: "module-outline" };
    assumed.push("부품 크기의 공차를 몰라서 사서 쓰는 모듈의 일반값으로 가정했어요");
    assumedEn.push("part tolerance unknown: the generic bought-module value was assumed");
  }
  if (o.spacePreset != null && o.spaceToleranceMm == null) {
    assumed.push("자리 쪽 공차는 만드는 방법의 일반값으로 가정했어요. 실제 출력물을 재 보면 더 정확해요");
    assumedEn.push("space tolerance taken from the generic process preset; measuring a real print is more accurate");
  }
  const label = o.kind === "lid" ? "뚜껑이 닫혀야 해요" : o.kind === "hole" ? "구멍에 들어가야 해요" : "부품이 자리에 들어가야 해요";
  const labelEn = o.kind === "lid" ? "lid must close" : o.kind === "hole" ? "must go into the hole" : "part must slide into the pocket";
  const r: Requirement = { min: o.minClearance ?? 0, label, labelEn };
  if (o.maxPlay != null) { r.max = o.maxPlay; r.maxLabel = "덜컹거리지 않아야 해요"; r.maxLabelEn = "must not rattle"; r.maxKind = "should"; }
  const contributors: Contributor[] = [...space.map((d) => dim(d, 1)), ...minus.map((d) => dim(d, -1)), dim(part, -1)];
  const s: Stack = { id: o.id, title: o.title ?? `${partLabel} 맞춤 (대략 계산)`, titleEn: o.titleEn ?? `${o.part.labelEn ?? "part"} fit (rough)`, contributors, requirement: r, assumed, assumedEn };
  return s;
}
