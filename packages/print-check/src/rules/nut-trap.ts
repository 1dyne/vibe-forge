import { errorOrDefault, featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { NUT_AF_MM, NUT_M_MM, NUT_POCKET_LOOSE_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "nut-trap",
  title: "Hex nut pocket size and depth",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `nut across flats from input, else table (${Object.entries(NUT_AF_MM).map(([k, v]) => `${k} ${v}`).join(", ")} mm). blocked when pocket < nut; warning when worst case (pocket − nut − 2·error) < 0, error stated or the guides' typical default (Prusa ±0.2 mm FDM, Formlabs bands resin); info when pocket − nut > ${NUT_POCKET_LOOSE_MM} mm; warning when depth < nut thickness`,
  verifyAgainst: "ISO 4032 (hexagon regular nuts: s and m dimensions) — iso.org is not an allowed host; none of the guides opened lists nut sizes"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["nut-trap"];
    for (const { part, f, ref, label } of featuresOf(ctx, "screw")) {
      if (f.method !== "nut_trap") continue;
      const af = f.nut?.acrossFlatsMm ?? (f.screw ? NUT_AF_MM[f.screw] : undefined);
      const mm = f.nut?.thicknessMm ?? (f.screw ? NUT_M_MM[f.screw] : undefined);
      const miss = [...missing(f, ["pocketAcrossFlatsMm"]), ...(af === undefined ? ["nut.acrossFlatsMm"] : [])];
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const pocket = f.pocketAcrossFlatsMm!, gap = pocket - af!;
      const { tol, assumed } = errorOrDefault(ctx, f.pocketAcrossFlatsMm, part);
      if (gap < 0) ctx.emit(info.id, "blocked", [ref], m.tooSmall({ ref: label, pocket, af: af! }));
      else if (gap - 2 * tol < 0) ctx.emit(info.id, "warning", [ref], m.tight({ ref: label, pocket, af: af!, min: gap - 2 * tol, tol, assumed }));
      else if (gap > NUT_POCKET_LOOSE_MM) ctx.emit(info.id, "info", [ref], m.loose({ ref: label, pocket, af: af! }));
      if (f.pocketDepthMm === undefined || mm === undefined) ctx.skip(info.id, ref, label, [...missing(f, ["pocketDepthMm"]), ...(mm === undefined ? ["nut.thicknessMm"] : [])]);
      else if (f.pocketDepthMm < mm) ctx.emit(info.id, "warning", [ref], m.shallow({ ref: label, depth: f.pocketDepthMm, m: mm }));
    }
  }
};
