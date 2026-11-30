import { featureLabel, partLabel, statedError, type Ctx } from "./engine.js";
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

export type ResolvedEnd = { part?: PrintPart; size?: number; id: string; label: string; unknownRef?: string };

export function resolveEnd(ctx: Ctx, end: FitEnd, side: "hole" | "shaft"): ResolvedEnd {
  const part = ctx.input.parts.find((p) => p.id === end.part);
  const id = end.feature ? `${end.part}.${end.feature}` : end.part;
  if (!part) return { id, label: id, unknownRef: end.part };
  let size = end.sizeMm;
  let label = partLabel(ctx, part);
  if (end.feature) {
    const f = (part.features ?? []).find((x) => x.id === end.feature);
    if (!f) return { part, id, label: id, unknownRef: id };
    size ??= featureSize(f, side);
    label = featureLabel(ctx, part, f);
  }
  const r: ResolvedEnd = { part, id, label };
  if (size !== undefined) r.size = size;
  return r;
}

export function fitLabel(ctx: Ctx, fit: Fit, hole: ResolvedEnd, shaft: ResolvedEnd): string {
  return fit.name ?? ctx.t.label.fit(hole.label, shaft.label);
}

export type FitNominal = { gap: number; hole: ResolvedEnd; shaft: ResolvedEnd; label: string; affected: string[]; stated?: number };

/**
 * Nominal diametral gap (hole − shaft), from the two sizes or, when they are not both known, from
 * fit.designClearanceMm. Also returns the printer error stated in the input, if any.
 * When the gap cannot be found, records a skip for `ruleId` and returns null.
 */
export function fitNominal(ctx: Ctx, ruleId: string, fit: Fit): FitNominal | null {
  const hole = resolveEnd(ctx, fit.hole, "hole"), shaft = resolveEnd(ctx, fit.shaft, "shaft");
  const label = fitLabel(ctx, fit, hole, shaft);
  const bad = hole.unknownRef ?? shaft.unknownRef;
  if (bad) { ctx.skip(ruleId, fit.id, fit.name ?? fit.id, [], { kind: "unknownRef", ref: bad }); return null; }
  let gap: number | undefined;
  if (hole.size !== undefined && shaft.size !== undefined) gap = hole.size - shaft.size;
  else if (fit.designClearanceMm !== undefined) gap = fit.designClearanceMm;
  if (gap === undefined) {
    const need = [...(hole.size === undefined ? [`fits.${fit.id}.hole.sizeMm`] : []), ...(shaft.size === undefined ? [`fits.${fit.id}.shaft.sizeMm`] : [])];
    ctx.skip(ruleId, fit.id, label, need);
    return null;
  }
  gap = Math.round(gap * 1e6) / 1e6;
  const r: FitNominal = { gap, hole, shaft, label, affected: [fit.id, hole.id, shaft.id] };
  const stated = statedError(ctx, fit, hole.part, shaft.part);
  if (stated !== undefined) r.stated = stated;
  return r;
}
