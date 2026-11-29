import type { Rule } from "./context.js";
import { affectedOf, classifySides, sideSeverity } from "./context.js";

const rank = { blocked: 0, warning: 1, info: 2 } as const;

/** warning (must) / info (should): worst case violates the requirement but RSS passes — most builds fit, some will not. */
export const fitFailsSometimes: Rule = {
  info: {
    id: "fit-fails-sometimes",
    title: "Most builds fit, some will not (worst case fails, RSS passes)",
    source: "Worst-case vs RSS stack-up methods as described in the README (Methods). Severity mapping is this package's own policy.",
    assumption: true
  },
  run(ctx) {
    const all = classifySides(ctx);
    const sides = all.filter((s) => s.status === "sometimes");
    if (!sides.length) return [];
    const severity = sides.map(sideSeverity).sort((x, y) => rank[x] - rank[y])[0]!;
    const reqLabel = sides.map((s) => (ctx.locale === "en" ? s.labelEn : s.label)).join(" / ");
    const q = ctx.a.requirement!;
    const rssOk = sides.every((s) => (s.side === "min" ? ctx.a.rss.min >= q.min! - 1e-9 : ctx.a.rss.max <= q.max! + 1e-9));
    const c = { ...ctx, reqLabel, rssOk };
    return [{ ruleId: "fit-fails-sometimes", severity, affected: affectedOf(ctx), message: ctx.m.fitFailsSometimes(c), evidence: ctx.m.evidence(ctx.a), fix: ctx.m.fix(c) || undefined }];
  }
};
