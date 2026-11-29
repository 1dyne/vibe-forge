import type { Ctx, Rule } from "../engine.js";
import { fitNominal } from "../fits.js";
import type { PrintRuleInfo } from "../types.js";

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

export const info: PrintRuleInfo = {
  id: "fit-clearance",
  title: "Fit that cannot assemble or cannot grip, by arithmetic",
  source: "Arithmetic on the input: nominal gap = hole − shaft (or the stated design clearance); worst case = nominal ± 2 × the printer error stated in the input. No external threshold",
  assumption: false,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: "slip/slot: blocked when nominal gap < 0; warning when nominal gap = 0 (line-to-line); warning when the worst case with the STATED printer error is < 0. press: warning when nominal gap ≥ 0 (no interference); warning when the worst case with the stated error crosses 0. Worst-case checks run only when dimensionalErrorMm is given (otherwise see fit-margin)"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["fit-clearance"];
    for (const fit of ctx.input.fits ?? []) {
      const r = fitNominal(ctx, info.id, fit);
      if (!r) continue;
      const ref = r.label, gap = r.gap, tol = r.stated;
      const worst = tol === undefined ? null : { min: r6(gap - 2 * tol), max: r6(gap + 2 * tol) };
      if (fit.kind === "press") {
        if (gap >= 0) ctx.emit(info.id, "warning", r.affected, m.noGrip({ ref, gap }));
        else if (!worst) ctx.skip(info.id, fit.id, ref, ["process.dimensionalErrorMm"]);
        else if (worst.max >= 0) ctx.emit(info.id, "warning", r.affected, m.uncertain({ ref, gap, ...worst, tol: tol!, assumed: false }));
      } else {
        if (gap < 0) ctx.emit(info.id, "blocked", r.affected, m.noRoom({ ref, gap, kind: fit.kind }));
        else if (gap === 0) ctx.emit(info.id, "warning", r.affected, m.zero({ ref, gap, kind: fit.kind }));
        else if (!worst) ctx.skip(info.id, fit.id, ref, ["process.dimensionalErrorMm"]);
        else if (worst.min < 0) ctx.emit(info.id, "warning", r.affected, m.mayNotFit({ ref, gap, ...worst, tol: tol!, assumed: false }));
      }
    }
  }
};
