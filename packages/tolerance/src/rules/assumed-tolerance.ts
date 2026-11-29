import type { Rule } from "./context.js";

/** info: the stack uses tolerances flagged as assumptions, or the caller had to assume things to build it. */
export const assumedTolerance: Rule = {
  info: { id: "assumed-tolerance", title: "Stack uses assumed tolerance values or assumed dimensions", source: "Flags on the presets (README §4) and the stack's `assumed` notes.", assumption: false },
  run(ctx) {
    const cs = ctx.a.contributors.filter((c) => c.assumption);
    const notes = (ctx.locale === "en" ? ctx.stack.assumedEn ?? ctx.stack.assumed : ctx.stack.assumed) ?? [];
    if (!cs.length && !notes.length) return [];
    const items = cs.map((c) => ({ label: ctx.locale === "en" ? c.labelEn : c.label, basis: ctx.m.basisName(c.basis) }));
    return [{
      ruleId: "assumed-tolerance", severity: "info",
      affected: [ctx.a.id, ...cs.map((c) => `${ctx.a.id}.${c.id}`)],
      message: ctx.m.assumed(ctx, cs.length, notes), evidence: ctx.m.assumedEvidence(ctx, items, notes)
    }];
  }
};
