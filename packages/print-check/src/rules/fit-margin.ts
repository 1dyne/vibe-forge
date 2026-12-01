import { errorOrDefault, type Ctx, type Rule } from "../engine.js";
import { fitNominal } from "../fits.js";
import { DEFAULT_DIM_ERROR_MM, PRESS_MAX_INTERFERENCE_MM, SLIP_LOOSE_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";
import { SRC } from "../sources.js";

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

export const info: PrintRuleInfo = {
  id: "fit-margin",
  title: "Fit margins that rest on assumed numbers: loose, crack, or worst case with an assumed printer error",
  source: `Default printer error: ${SRC.prusa} — "An Original Prusa will be accurate to at least 0.2 mm" (FDM; ${SRC.protolabsFdm} gives ±0.3 mm industrial, ±0.5 mm prototyping — desktop value chosen); ${SRC.formlabs} — typical tolerances "1–30 mm features: ±0.15% (lower limit: ±0.02 mm)", "31–80 mm: ±0.2% (±0.06 mm)", "81–150 mm: ±0.3% (±0.15 mm)" (resin, by feature size). Loose and crack limits: assumption`,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `slip/slot: info when worst-case gap > ${SLIP_LOOSE_MM} mm (loose). press: warning when worst-case interference > ${PRESS_MAX_INTERFERENCE_MM} mm (may crack). When no printer error is given, the worst case uses the guides' typical error: ±${DEFAULT_DIM_ERROR_MM.fdm} mm (FDM, Prusa) / Formlabs size bands (resin, ±${DEFAULT_DIM_ERROR_MM.resin} mm when the size is unknown) and also warns when a slip/slot fit may not go in or a press fit may not grip; the evidence then says the error was assumed. (Split from fit-clearance in v0.2.)`,
  verifyAgainst: "Loose (0.6 mm) and crack (0.3 mm) limits: none of the guides opened gives them. Prusa gives 'at least 0.3 mm' for movable parts, Hubs 0.5 mm for FDM snap-fits, Formlabs 0.4 mm minimum clearance between printed parts — starting clearances, not loose/crack limits"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const mc = ctx.t["fit-clearance"], m = ctx.t["fit-margin"];
    for (const fit of ctx.input.fits ?? []) {
      const r = fitNominal(ctx, info.id, fit);
      if (!r) continue;
      const size = Math.max(r.hole.size ?? 0, r.shaft.size ?? 0) || undefined;
      const { tol, assumed } = errorOrDefault(ctx, size, fit, r.hole.part, r.shaft.part);
      const ref = r.label, gap = r.gap, min = r6(gap - 2 * tol), max = r6(gap + 2 * tol);
      const p = { ref, gap, min, max, tol, assumed };
      if (fit.kind === "press") {
        if (gap >= 0) continue; // fit-clearance says it will not grip
        if (assumed && max >= 0) ctx.emit(info.id, "warning", r.affected, mc.uncertain(p));
        else if (-min > PRESS_MAX_INTERFERENCE_MM) ctx.emit(info.id, "warning", r.affected, m.crack({ ref, gap, min, tol, limit: PRESS_MAX_INTERFERENCE_MM, assumed }));
      } else {
        if (gap <= 0) continue; // fit-clearance already blocked / warned
        if (assumed && min < 0) ctx.emit(info.id, "warning", r.affected, mc.mayNotFit(p));
        else if (max > SLIP_LOOSE_MM) ctx.emit(info.id, "info", r.affected, m.loose({ ...p, limit: SLIP_LOOSE_MM }));
      }
    }
  }
};
