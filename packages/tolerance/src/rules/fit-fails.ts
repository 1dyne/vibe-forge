import type { Rule } from "./context.js";
import { affectedOf, classifySides, sideSeverity } from "./context.js";

const rank = { blocked: 0, warning: 1, info: 2 } as const;

/** blocked (must) / warning (should): worst case violates the requirement by more than the stated uncertainty AND the RSS limit fails too. */
export const fitFails: Rule = {
  info: {
    id: "fit-fails",
    title: "Fit fails even statistically (worst case and RSS both violate the requirement)",
    source: "Worst-case and RSS stack-up methods as described in the README (Methods). The decision rule (blocked only when both fail) is this package's own policy.",
    assumption: true
  },
  run(ctx) {
    const sides = classifySides(ctx).filter((s) => s.status === "fails");
    if (!sides.length) return [];
    const severity = sides.map(sideSeverity).sort((x, y) => rank[x] - rank[y])[0]!;
    const reqLabel = sides.map((s) => (ctx.locale === "en" ? s.labelEn : s.label)).join(" / ");
    const c = { ...ctx, reqLabel };
    return [{ ruleId: "fit-fails", severity, affected: affectedOf(ctx), message: ctx.m.fitFails(c), evidence: ctx.m.evidence(ctx.a), fix: ctx.m.fix(c) || undefined }];
  }
};
