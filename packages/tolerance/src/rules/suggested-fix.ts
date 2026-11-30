import type { Rule } from "./context.js";
import { classifySides } from "./context.js";

/** info: how big the shortfall is (message) and what to do about it (fix), for a stack whose worst case fails. */
export const suggestedFix: Rule = {
  info: { id: "suggested-fix", title: "Shortfall and suggested fixes: open/close the gap, tighten the worst contributor, or use a locating/adjustable fit", source: "Arithmetic on the stack (README §3).", assumption: false },
  run(ctx) {
    const sides = classifySides(ctx);
    if (!sides.length) return [];
    const c = { ...ctx, sides };
    const fix = ctx.m.fix(c);
    const p = ctx.plan;
    return [{
      ruleId: "suggested-fix", severity: "info",
      affected: [ctx.a.id, ...(p.adjustableId ? [`${ctx.a.id}.${p.adjustableId}`] : [])],
      message: ctx.m.suggestedFix(c), evidence: ctx.m.suggestedFixEvidence(c), ...(fix ? { fix } : {})
    }];
  }
};
