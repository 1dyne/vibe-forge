import { Analysis } from "./analysis.js";
import { en, type Catalog } from "./messages/en.js";
import { ko } from "./messages/ko.js";
import type { Params, Report } from "./rule.js";
import { ALL_RULES } from "./rules/index.js";
import type { CheckOptions, CheckResult, Finding, RuleInfo, WiringInput } from "./types.js";

export const RULES: RuleInfo[] = ALL_RULES.map((r) => ({ ...r.info }));

const CATALOGS: Record<"ko" | "en", Catalog> = { ko, en };
const ORDER = { blocked: 0, warning: 1, info: 2 } as const;

function text(locale: "ko" | "en", ruleId: string, variant: string, params: Params) {
  const entry = CATALOGS[locale][ruleId]?.[variant] ?? CATALOGS.en[ruleId]?.[variant];
  if (!entry) return { message: `${ruleId}:${variant}`, fix: undefined };
  return { message: entry.m(params), fix: entry.fix?.(params) };
}

/** Check a wiring description. Pure: same input → same output. */
export function checkWiring(input: WiringInput, options: CheckOptions = {}): CheckResult {
  const locale = options.locale ?? "ko";
  const disabled = new Set(options.disable ?? []);
  const findings: Finding[] = [];
  const skipped: CheckResult["skipped"] = [];
  const seen = new Set<string>();
  const a = new Analysis(input ?? { parts: [], nets: [] });

  for (const rule of ALL_RULES) {
    const ruleId = rule.info.id;
    if (disabled.has(ruleId)) continue;
    const report = (r: Report) => {
      const { message, fix } = text(locale, ruleId, r.variant, r.params ?? {});
      const affected = [...new Set(r.affected)];
      const key = `${ruleId}|${r.severity}|${affected.join(",")}|${message}`;
      if (seen.has(key)) return;
      seen.add(key);
      findings.push({ ruleId, severity: r.severity, affected, message, evidence: r.evidence, ...(fix ? { fix } : {}) });
    };
    const skip = (variant: string, params: Params = {}) => {
      const why = text(locale, ruleId, `skip:${variant}`, params).message;
      if (!skipped.some((s) => s.ruleId === ruleId && s.why === why)) skipped.push({ ruleId, why });
    };
    rule.run({ a, report, skip });
  }

  findings.sort((x, y) => ORDER[x.severity] - ORDER[y.severity]);
  const summary = { blocked: 0, warning: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  return { findings, summary, skipped };
}
