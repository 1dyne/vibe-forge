import type { Finding, RuleInfo, Stack, StackAnalysis } from "../types.js";
import type { FixPlan } from "../fix.js";
import type { Messages, Side } from "../messages/index.js";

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

export type SideResult = Side & {
  /**
   * nominal   = the gap with every dimension at its nominal value is already past the limit (and so is the worst case): pure arithmetic;
   * fails     = worst case past the limit by more than uncertaintyMm AND the RSS limit also past it;
   * sometimes = worst case past the limit, but neither of the above.
   */
  status: "nominal" | "fails" | "sometimes";
  kind: "must" | "should";
};

const EPS = 1e-9;

/** Every side of the requirement that the worst case violates, with its status. */
export function classifySides(ctx: RuleCtx): SideResult[] {
  const { a, stack } = ctx;
  const q = a.requirement;
  if (!q) return [];
  const u = stack.uncertaintyMm ?? 0;
  const out: SideResult[] = [];
  const sides: Array<["min" | "max", number, number, number, number]> = [];
  if (q.min != null) sides.push(["min", q.min, q.min - a.nominal, q.min - a.worstCase.min, q.min - a.rss.min]);
  if (q.max != null) sides.push(["max", q.max, a.nominal - q.max, a.worstCase.max - q.max, a.rss.max - q.max]);
  for (const [side, limit, nomV, wcV, rssV] of sides) {
    if (wcV <= EPS) continue;
    const kind = side === "max" ? q.maxKind ?? q.kind ?? "must" : q.kind ?? "must";
    const label = side === "max" ? q.maxLabel ?? q.label : q.label;
    const labelEn = side === "max" ? q.maxLabelEn ?? q.labelEn ?? label : q.labelEn ?? q.label;
    const status = nomV > EPS ? "nominal" : wcV > u && rssV > EPS ? "fails" : "sometimes";
    out.push({ side, limit, nominalViolation: nomV, worstCaseViolation: wcV, rssViolation: rssV, status, kind, label: ctx.locale === "en" ? labelEn : label });
  }
  return out;
}

const rank = { blocked: 0, warning: 1, info: 2 } as const;

/** Severity for a side. nominal/fails: must → blocked, should → warning. sometimes: must → warning, should → info. */
export function sideSeverity(s: SideResult): "blocked" | "warning" | "info" {
  if (s.status === "nominal" || s.status === "fails") return s.kind === "must" ? "blocked" : "warning";
  return s.kind === "must" ? "warning" : "info";
}

export const worstSeverity = (sides: SideResult[]) => sides.map(sideSeverity).sort((x, y) => rank[x] - rank[y])[0]!;

export const joinLabels = (sides: SideResult[]) => [...new Set(sides.map((s) => s.label))].join(" / ");

export const affectedOf = (ctx: RuleCtx, n = 3) => [ctx.a.id, ...ctx.a.contributions.filter((c) => c.worstCaseMm > 0).slice(0, n).map((c) => `${ctx.a.id}.${c.id}`)];
