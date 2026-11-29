import { partTolerance, type Ctx } from "./engine.js";
import type { Feature, Fit, FitEnd, PrintPart } from "./types.js";

function featureSize(f: Feature, side: "hole" | "shaft"): number | undefined {
  if (side === "hole") {
    if (f.type === "hole") return f.diameterMm;
    if (f.type === "slot") return f.widthMm;
    if (f.type === "screw") return f.holeDiameterMm;
    if (f.type === "boss") return f.holeDiameterMm;
  } else {
    if (f.type === "pin") return f.diameterMm;
    if (f.type === "tab") return f.thicknessMm;
    if (f.type === "boss") return f.outerDiameterMm;
    if (f.type === "wall") return f.thicknessMm;
  }
  return undefined;
}

export type ResolvedEnd = { part?: PrintPart; size?: number; label: string; unknownRef?: string };

export function resolveEnd(ctx: Ctx, end: FitEnd, side: "hole" | "shaft"): ResolvedEnd {
  const part = ctx.input.parts.find((p) => p.id === end.part);
  const label = end.feature ? `${end.part}.${end.feature}` : end.part;
  if (!part) return { label, unknownRef: end.part };
  let size = end.sizeMm;
  if (end.feature) {
    const f = (part.features ?? []).find((x) => x.id === end.feature);
    if (!f) return { part, label, unknownRef: label };
    size ??= featureSize(f, side);
  }
  const r: ResolvedEnd = { part, label };
  if (size !== undefined) r.size = size;
  return r;
}

export type FitNumbers = { gap: number; tol: number; min: number; max: number; hole: ResolvedEnd; shaft: ResolvedEnd };

/**
 * Worst-case diametral gap. Each printed dimension may be off by ±tol, so
 * gap ranges from (hole − shaft) − 2·tol to (hole − shaft) + 2·tol.
 * Returns a skip reason (string) when data is missing.
 */
export function fitNumbers(ctx: Ctx, fit: Fit): FitNumbers | string {
  const hole = resolveEnd(ctx, fit.hole, "hole"), shaft = resolveEnd(ctx, fit.shaft, "shaft");
  if (hole.unknownRef) return ctx.t.unknownRef(fit.id, hole.unknownRef);
  if (shaft.unknownRef) return ctx.t.unknownRef(fit.id, shaft.unknownRef);
  const tol = fit.toleranceMm ?? partTolerance(ctx, hole.part) ?? partTolerance(ctx, shaft.part);
  const miss = [...(hole.size === undefined ? [`hole.sizeMm (${hole.label})`] : []), ...(shaft.size === undefined ? [`shaft.sizeMm (${shaft.label})`] : []), ...(tol === undefined ? ["toleranceMm"] : [])];
  if (miss.length) return ctx.t.skip(fit.id, miss);
  const gap = hole.size! - shaft.size!;
  return { gap, tol: tol!, min: gap - 2 * tol!, max: gap + 2 * tol!, hole, shaft };
}
