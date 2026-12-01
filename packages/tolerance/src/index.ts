import type { CheckOptions, Finding, RuleInfo, Stack, StackAnalysis, ToleranceInput, ToleranceResult, AnalysisSettings } from "./types.js";
import { resolveStack } from "./resolve.js";
import { analyzeResolved } from "./methods/analyze.js";
import { planFix } from "./fix.js";
import { MESSAGES } from "./messages/index.js";
import { ALL_RULES, FIT_RULE_IDS } from "./rules/index.js";
import type { RuleCtx } from "./rules/context.js";

export * from "./types.js";
export { PRESETS, THERMAL_MATERIALS, findPreset, presetTolerance } from "./presets.js";
export type { Preset, SizeBand, PercentBand, ThermalMaterial } from "./presets.js";
export { shaftInHole, partInPocket, stackUnderLid, openingToConnector, thermal, quickFit } from "./helpers.js";
export type { Dim, QuickFitInput } from "./helpers.js";
export { createRng } from "./methods/prng.js";
export { worstCase, rss, mrss, monteCarlo, contributions, nominalGap, meanGap, gapStdDev, drakeFactor, DEFAULTS } from "./methods/analyze.js";
export { planFix } from "./fix.js";
export type { FixPlan } from "./fix.js";
export { MESSAGES, josa, particle } from "./messages/index.js";
export type { Pair } from "./messages/index.js";

export const RULES: RuleInfo[] = ALL_RULES.map((r) => r.info);

/** Analyse one stack. Returns the reason instead when the input lacks data. */
export function analyzeStack(stack: Stack, settings: AnalysisSettings = {}): StackAnalysis | { skipped: string; needs: string[] } {
  const r = resolveStack(stack);
  if (!r.ok) return { skipped: r.why, needs: r.needs };
  return analyzeResolved(stack.id, stack.title ?? stack.name ?? stack.id, r.contributors, stack.requirement ?? null, settings);
}

/** Main entry: analyse every stack and turn the results into findings (CONTRACT.md). */
export function checkTolerances(input: ToleranceInput, options: CheckOptions = {}): ToleranceResult {
  const locale = options.locale === "en" ? "en" : "ko";
  const disabled = new Set(options.disable ?? []);
  const m = MESSAGES[locale];
  const findings: Finding[] = [];
  const skipped: ToleranceResult["skipped"] = [];
  const analyses: StackAnalysis[] = [];
  const stacks = Array.isArray(input?.stacks) ? input.stacks : [];
  if (!stacks.length) for (const r of ALL_RULES) if (!disabled.has(r.info.id)) skipped.push({ ruleId: r.info.id, why: "input has no stacks", needs: ["stacks"] });

  for (const stack of stacks) {
    const res = analyzeStack(stack, input.settings);
    if ("skipped" in res) {
      for (const r of ALL_RULES) if (!disabled.has(r.info.id)) skipped.push({ ruleId: r.info.id, why: res.skipped, needs: res.needs });
      continue;
    }
    analyses.push(res);
    const title = (locale === "en" ? stack.titleEn ?? stack.title : stack.title) ?? stack.name ?? stack.id;
    const q = stack.requirement;
    const reqLabel = q ? (locale === "en" ? q.labelEn ?? q.label : q.label) : "";
    const ctx: RuleCtx = { a: res, stack, plan: planFix(res), m, locale, title, reqLabel };
    if (!q || (q.min == null && q.max == null)) {
      for (const id of FIT_RULE_IDS) if (!disabled.has(id)) skipped.push({ ruleId: id, why: `stack "${stack.id}": no requirement (min/max) on the closing gap`, needs: [`${stack.id}.requirement`] });
    }
    for (const r of ALL_RULES) if (!disabled.has(r.info.id)) findings.push(...r.run(ctx));
  }
  const order = { blocked: 0, warning: 1, info: 2 } as const;
  findings.sort((x, y) => order[x.severity] - order[y.severity]);
  const summary = { blocked: 0, warning: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  return { findings, summary, skipped, analyses };
}

/** Alias following the check…() naming of the contract. */
export const check = checkTolerances;
