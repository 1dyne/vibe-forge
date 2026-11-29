import type { Finding, RuleInfo, Stack, StackAnalysis } from "../types.js";
import type { FixPlan } from "../fix.js";
import type { Messages } from "../messages/index.js";

export type RuleCtx = {
  a: StackAnalysis;
  stack: Stack;
  plan: FixPlan;
  m: Messages;
  locale: "ko" | "en";
  title: string;
  reqLabel: string;
};

export type Rule = { info: RuleInfo; run(ctx: RuleCtx): Finding[] };

export type SideResult = { side: "min" | "max"; status: "fails" | "sometimes"; kind: "must" | "should"; label: string; labelEn: string };

/**
 * Per side of the requirement:
 *  fails     = worst case past the limit by more than uncertaintyMm AND the RSS limit also past it;
 *  sometimes = worst case past the limit, but not "fails" (RSS passes, or within the uncertainty).
 */
export function classifySides(ctx: RuleCtx): SideResult[] {
  const { a, stack } = ctx;
  const q = a.requirement;
  if (!q) return [];
  const u = stack.uncertaintyMm ?? 0;
  const out: SideResult[] = [];
  const sides: Array<["min" | "max", number, number]> = [];
  if (q.min != null) sides.push(["min", q.min - a.worstCase.min, q.min - a.rss.min]);
  if (q.max != null) sides.push(["max", a.worstCase.max - q.max, a.rss.max - q.max]);
  for (const [side, wcV, rssV] of sides) {
    if (wcV <= 1e-9) continue;
    const kind = side === "max" ? q.maxKind ?? q.kind ?? "must" : q.kind ?? "must";
    const label = side === "max" ? q.maxLabel ?? q.label : q.label;
    const labelEn = side === "max" ? q.maxLabelEn ?? q.labelEn ?? label : q.labelEn ?? q.label;
    out.push({ side, status: wcV > u && rssV > 1e-9 ? "fails" : "sometimes", kind, label, labelEn });
  }
  return out;
}

/** Severity for a side: must+fails = blocked, must+sometimes = warning, should+fails = warning, should+sometimes = info. */
export function sideSeverity(s: SideResult): "blocked" | "warning" | "info" {
  if (s.status === "fails") return s.kind === "must" ? "blocked" : "warning";
  return s.kind === "must" ? "warning" : "info";
}

export const affectedOf = (ctx: RuleCtx, n = 3) => [ctx.a.id, ...ctx.a.contributions.filter((c) => c.worstCaseMm > 0).slice(0, n).map((c) => `${ctx.a.id}.${c.id}`)];
