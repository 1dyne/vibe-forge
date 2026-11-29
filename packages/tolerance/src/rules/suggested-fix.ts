import type { Rule } from "./context.js";
import { classifySides } from "./context.js";

/** info: numeric fix options for a stack whose worst case fails. */
export const suggestedFix: Rule = {
  info: { id: "suggested-fix", title: "Suggested fixes: open/close the gap, tighten the worst contributor, or use an adjustable fit", source: null, assumption: false },
  run(ctx) {
    if (!classifySides(ctx).length) return [];
    const text = ctx.m.fix(ctx);
    if (!text) return [];
    const p = ctx.plan;
    const ev = [
      p.shiftForAll != null ? `shiftForAll=${p.shiftForAll}` : "shiftForAll=none",
      p.shiftForMost != null ? `shiftForMost=${p.shiftForMost}` : "shiftForMost=none",
      p.tighten ? `tighten ${p.tighten.id}: ±${p.tighten.fromHalf}→±${p.tighten.toHalf}${p.tighten.feasible ? "" : " (not enough alone)"}` : null,
      p.windowTooNarrow ? "windowTooNarrow" : null
    ].filter(Boolean).join("; ");
    return [{ ruleId: "suggested-fix", severity: "info", affected: [ctx.a.id, ...(p.adjustableId ? [`${ctx.a.id}.${p.adjustableId}`] : [])], message: ctx.m.suggestedFix(ctx), evidence: ev, fix: text }];
  }
};
