import type { Rule } from "./context.js";

/** info: which dimension eats most of the tolerance budget. */
export const topContributor: Rule = {
  info: { id: "top-contributor", title: "Biggest contributor to the gap variation", source: "Arithmetic on the stack: |aᵢ|·hᵢ / Σ|a|·h (README §2).", assumption: false },
  run(ctx) {
    const top = ctx.a.contributions[0];
    if (!top || top.worstCaseMm <= 0) return [];
    return [{ ruleId: "top-contributor", severity: "info", affected: [ctx.a.id, `${ctx.a.id}.${top.id}`], message: ctx.m.topContributor(ctx), evidence: ctx.m.topContributorEvidence(ctx) }];
  }
};
