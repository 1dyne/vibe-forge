// Fix planning: how much to open/close the gap, how much to tighten the worst contributor,
// and whether an adjustable / locating fit is the better answer.

import type { StackAnalysis } from "./types.js";
import { coef, half } from "./methods/analyze.js";

export type FixPlan = {
  /** Change of the nominal gap (mm, + opens, − closes) that makes the worst case pass. null if no shift alone can. */
  shiftForAll: number | null;
  /** Same, for the RSS (statistical) limits: "most builds". */
  shiftForMost: number | null;
  /** Tightening the biggest contributor (keeping nominals). */
  tighten: { id: string; label: string; labelEn: string; fromHalf: number; toHalf: number; feasible: boolean } | null;
  /** The requirement window is narrower than the worst-case spread: no nominal change can fix it. */
  windowTooNarrow: boolean;
  /** Suggest a fit with adjustment or a locating feature instead of more precision. */
  suggestAdjustable: boolean;
  /** A hand-placed (adjustable) contributor is among the two biggest. */
  handPlaced: boolean;
  adjustableId: string | null;
};

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

function shiftFor(halfWidth: number, mean: number, min: number | undefined, max: number | undefined): number | null {
  const lo = mean - halfWidth, hi = mean + halfWidth;
  if (min != null && max != null) {
    if (max - min < 2 * halfWidth - 1e-12) return null;
    if (lo < min) return r6(min - lo);
    if (hi > max) return r6(max - hi);
    return 0;
  }
  if (min != null) return lo < min ? r6(min - lo) : 0;
  if (max != null) return hi > max ? r6(max - hi) : 0;
  return 0;
}

export function planFix(a: StackAnalysis): FixPlan {
  const q = a.requirement;
  const wcHalf = (a.worstCase.max - a.worstCase.min) / 2;
  const rssHalf = (a.rss.max - a.rss.min) / 2;
  const shiftForAll = q ? shiftFor(wcHalf, a.mean, q.min, q.max) : null;
  const shiftForMost = q ? shiftFor(rssHalf, a.mean, q.min, q.max) : null;
  const windowTooNarrow = q?.min != null && q?.max != null && q.max - q.min < 2 * wcHalf - 1e-12;

  let tighten: FixPlan["tighten"] = null;
  const top = a.contributions[0];
  const topC = top ? a.contributors.find((c) => c.id === top.id) : undefined;
  if (q && topC && top!.worstCaseMm > 0) {
    // Reduction R of the worst-case half-width needed with nominals unchanged.
    const parts: number[] = [];
    if (q.min != null) parts.push(q.min - a.worstCase.min);
    if (q.max != null) parts.push(a.worstCase.max - q.max);
    const meanInside = (q.min == null || a.mean >= q.min) && (q.max == null || a.mean <= q.max);
    const R = Math.max(0, ...parts);
    const k = Math.abs(coef(topC));
    const fromHalf = half(topC);
    const toHalf = fromHalf - R / k;
    tighten = { id: topC.id, label: topC.label, labelEn: topC.labelEn, fromHalf: r6(fromHalf), toHalf: r6(Math.max(0, toHalf)), feasible: meanInside && toHalf > 1e-6 };
  }
  const adjustable = a.contributors.find((c) => c.adjustable && a.contributions.slice(0, 2).some((x) => x.id === c.id));
  const suggestAdjustable = Boolean(adjustable) || (tighten != null && !tighten.feasible);
  return { shiftForAll, shiftForMost, tighten, windowTooNarrow, suggestAdjustable, handPlaced: Boolean(adjustable), adjustableId: adjustable?.id ?? topC?.id ?? null };
}
