import type { Ctx, Rule } from "../engine.js";
import { fitNumbers } from "../fits.js";
import { PRESS_MAX_INTERFERENCE_MM, SLIP_LOOSE_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "fit-clearance",
  title: "Worst-case clearance of a press, slip or slot fit",
  source: "Worst-case arithmetic: gap = (hole − shaft) ± 2·tolerance, tolerance as stated in the input. Loose / crack limits: assumption",
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `slip/slot: blocked when nominal gap < 0, warning when nominal gap = 0 (line-to-line) or worst-case gap < 0, info when worst-case gap > ${SLIP_LOOSE_MM} mm. press: warning when nominal gap ≥ 0, when the worst-case range crosses 0, or when worst-case interference > ${PRESS_MAX_INTERFERENCE_MM} mm`,
  verifyAgainst: "Prusa Knowledge Base / Protolabs-Hubs FDM guidance on clearance for connecting parts; your printer's measured hole and pin error (print a tolerance test)"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["fit-clearance"];
    for (const fit of ctx.input.fits ?? []) {
      const r = fitNumbers(ctx, fit);
      if (typeof r === "string") { ctx.skip(info.id, r); continue; }
      const ref = fit.id, affected = [fit.id, r.hole.label, r.shaft.label];
      const p = { ref, gap: r.gap, min: r.min, max: r.max, tol: r.tol };
      if (fit.kind === "press") {
        if (r.gap >= 0) ctx.emit(info.id, "warning", affected, m.noGrip({ ref, gap: r.gap }));
        else if (r.max >= 0) ctx.emit(info.id, "warning", affected, m.uncertain(p));
        else if (-r.min > PRESS_MAX_INTERFERENCE_MM) ctx.emit(info.id, "warning", affected, m.crack({ ref, gap: r.gap, min: r.min, limit: PRESS_MAX_INTERFERENCE_MM }));
      } else {
        if (r.gap < 0) ctx.emit(info.id, "blocked", affected, m.noRoom({ ref, gap: r.gap, kind: fit.kind }));
        else if (Math.abs(r.gap) < 1e-9) ctx.emit(info.id, "warning", affected, m.zero({ ...p, kind: fit.kind }));
        else if (r.min < 0) ctx.emit(info.id, "warning", affected, m.mayNotFit(p));
        else if (r.max > SLIP_LOOSE_MM) ctx.emit(info.id, "info", affected, m.loose({ ...p, limit: SLIP_LOOSE_MM }));
      }
    }
  }
};
