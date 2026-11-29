import type { Rule } from "./context.js";

/** info: some tolerances in the stack come from presets marked as assumptions. */
export const assumedTolerance: Rule = {
  info: { id: "assumed-tolerance", title: "Stack uses tolerance values that are assumptions", source: null, assumption: false },
  run(ctx) {
    const items = ctx.a.contributors.filter((c) => c.assumption).map((c) => ({ id: c.id, basis: c.basis }));
    if (!items.length) return [];
    return [{
      ruleId: "assumed-tolerance",
      severity: "info",
      affected: [ctx.a.id, ...items.map((i) => `${ctx.a.id}.${i.id}`)],
      message: ctx.m.assumed(ctx, items.map((i) => i.id)),
      evidence: ctx.m.assumedEvidence(ctx, items)
    }];
  }
};
