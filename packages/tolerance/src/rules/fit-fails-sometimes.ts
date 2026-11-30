import type { Rule } from "./context.js";
import { affectedOf, classifySides, joinLabels, worstSeverity } from "./context.js";

/** warning (must) / info (should): worst case violates the requirement but RSS passes — most builds fit, some will not. */
export const fitFailsSometimes: Rule = {
  info: {
    id: "fit-fails-sometimes",
    title: "Most builds fit, some will not (worst case fails, RSS passes)",
    source: "Worst-case vs RSS stack-up methods as described in the README (Methods). The severity mapping is this package's own policy.",
    assumption: true
  },
  run(ctx) {
    const sides = classifySides(ctx).filter((s) => s.status === "sometimes");
    if (!sides.length) return [];
    const c = { ...ctx, reqLabel: joinLabels(sides), sides, rssOk: sides.every((s) => s.rssViolation <= 1e-9) };
    return [{ ruleId: "fit-fails-sometimes", severity: worstSeverity(sides), affected: affectedOf(ctx), message: ctx.m.fitFailsSometimes(c), evidence: ctx.m.evidence(c), fix: ctx.m.fix(c) || undefined }];
  }
};
