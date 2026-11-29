import type { Rule } from "./context.js";
import { affectedOf, classifySides, joinLabels, worstSeverity } from "./context.js";

/**
 * blocked (must) / warning (should): with every dimension at its nominal value the gap is already
 * outside the requirement, and so is the worst case. Pure arithmetic — no statistical assumption.
 */
export const nominalFails: Rule = {
  info: {
    id: "nominal-fails",
    title: "Does not fit even as designed (nominal gap and worst case both violate the requirement)",
    source: "Arithmetic on the input: gap = Σ direction·sensitivity·nominal, compared with the requirement. No distribution or threshold is involved.",
    assumption: false
  },
  run(ctx) {
    const sides = classifySides(ctx).filter((s) => s.status === "nominal");
    if (!sides.length) return [];
    const c = { ...ctx, reqLabel: joinLabels(sides), sides };
    return [{ ruleId: "nominal-fails", severity: worstSeverity(sides), affected: affectedOf(ctx), message: ctx.m.nominalFails(c), evidence: ctx.m.evidence(c), fix: ctx.m.fix(c) || undefined }];
  }
};
