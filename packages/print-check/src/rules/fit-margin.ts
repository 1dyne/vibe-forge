import { errorOrDefault, type Ctx, type Rule } from "../engine.js";
import { fitNominal } from "../fits.js";
import { DEFAULT_DIM_ERROR_MM, PRESS_MAX_INTERFERENCE_MM, SLIP_LOOSE_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

export const info: PrintRuleInfo = {
  id: "fit-margin",
  title: "Fit margins that rest on assumed numbers: loose, crack, or worst case with an assumed printer error",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `slip/slot: info when worst-case gap > ${SLIP_LOOSE_MM} mm (loose). press: warning when worst-case interference > ${PRESS_MAX_INTERFERENCE_MM} mm (may crack). When no printer error is given, the worst case uses an assumed default of ±${DEFAULT_DIM_ERROR_MM.fdm} mm (FDM) / ±${DEFAULT_DIM_ERROR_MM.resin} mm (resin) and also warns when a slip/slot fit may not go in or a press fit may not grip; the evidence then says the error was assumed. (Split from fit-clearance in v0.2.)`,
  verifyAgainst: "The printer maker's dimensional accuracy data or a measured test print; Protolabs/Hubs and Prusa Knowledge Base guidance on clearances for connecting parts"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const mc = ctx.t["fit-clearance"], m = ctx.t["fit-margin"];
    for (const fit of ctx.input.fits ?? []) {
      const r = fitNominal(ctx, info.id, fit);
      if (!r) continue;
      const { tol, assumed } = errorOrDefault(ctx, fit, r.hole.part, r.shaft.part);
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
