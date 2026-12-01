import type { Ctx, Rule } from "../engine.js";
import { fitLabel, resolveEnd } from "../fits.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "fit-retention",
  title: "Slip or slot fit with nothing holding the part",
  source: "Observed: Samantha scale (1dyne/vibe-forge commit cc4ff63, 2026-11-27) — the pedestal slot fit had to be changed to double-sided tape during assembly",
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: "slip or slot fit whose retention is none or friction: warning (a clearance fit has no reliable friction)",
  verifyAgainst: "Opened Hubs enclosure and snap-fit guides (2026-12-01): they recommend lugs, lips, snap-fits and glue for joining but give no rule about clearance fits without retention; the rule rests on the Samantha observation"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    for (const fit of ctx.input.fits ?? []) {
      if (fit.kind === "press") continue;
      const label = fitLabel(ctx, fit, resolveEnd(ctx, fit.hole, "hole"), resolveEnd(ctx, fit.shaft, "shaft"));
      if (fit.retention === undefined) { ctx.skip(info.id, fit.id, label, [`fits.${fit.id}.retention`]); continue; }
      if (fit.retention === "none" || fit.retention === "friction") ctx.emit(info.id, "warning", [fit.id], ctx.t["fit-retention"].noHold({ ref: label, kind: fit.kind, retention: fit.retention }));
    }
  }
};
