import type { Rule } from "./context.js";
import { affectedOf, classifySides, joinLabels, worstSeverity } from "./context.js";

/** blocked (must) / warning (should): the nominal fits, but the worst case violates the requirement by more than the stated uncertainty AND the RSS limit fails too. */
export const fitFails: Rule = {
  info: {
    id: "fit-fails",
    title: "Fit fails statistically (worst case and RSS both violate the requirement; nominal fits)",
    source: "Worst-case and RSS stack-up methods as described in the README (Methods). Treating an RSS failure at the stated sigma as 'cannot be built' is this package's own policy.",
    assumption: true
  },
  run(ctx) {
    const sides = classifySides(ctx).filter((s) => s.status === "fails");
    if (!sides.length) return [];
    const c = { ...ctx, reqLabel: joinLabels(sides), sides };
    return [{ ruleId: "fit-fails", severity: worstSeverity(sides), affected: affectedOf(ctx), message: ctx.m.fitFails(c), evidence: ctx.m.evidence(c), fix: ctx.m.fix(c) || undefined }];
  }
};
