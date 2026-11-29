import { en } from "./messages/en.js";
import type { Msg } from "./messages/format.js";
import { ko, type Messages } from "./messages/ko.js";
import { materialKey, type MaterialKey } from "./thresholds.js";
import type { CheckOptions, CheckResult, Feature, Finding, PrintInput, PrintPart, PrintRuleInfo, ProcessSpec, Severity } from "./types.js";

export type BaseCtx = {
  t: Messages;
  process: ProcessSpec;
  emit(ruleId: string, severity: Severity, affected: string[], m: Msg): void;
  skip(ruleId: string, why: string): void;
};

export type Ctx = BaseCtx & { input: PrintInput };

export type Rule<C> = { info: PrintRuleInfo; run(ctx: C): void };

export function messagesFor(options?: CheckOptions): Messages {
  return options?.locale === "en" ? en : ko;
}

export function runRules<C extends BaseCtx>(rules: Array<Rule<C>>, make: (base: BaseCtx) => C, process: ProcessSpec, options?: CheckOptions): CheckResult {
  const findings: Finding[] = [];
  const skipped: CheckResult["skipped"] = [];
  const t = messagesFor(options);
  const disabled = new Set(options?.disable ?? []);
  const base: BaseCtx = {
    t,
    process,
    emit(ruleId, severity, affected, m) {
      const f: Finding = { ruleId, severity, affected, message: m.message, evidence: m.evidence };
      if (m.fix) f.fix = m.fix;
      findings.push(f);
    },
    skip(ruleId, why) {
      skipped.push({ ruleId, why });
    }
  };
  const ctx = make(base);
  for (const rule of rules) {
    if (disabled.has(rule.info.id)) continue;
    rule.run(ctx);
  }
  const order: Record<Severity, number> = { blocked: 0, warning: 1, info: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const summary = { blocked: 0, warning: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  return { findings, summary, skipped };
}

// ── helpers shared by parametric rules ──

export type FeatureOf<T extends Feature["type"]> = Extract<Feature, { type: T }>;

export function* featuresOf<T extends Feature["type"]>(input: PrintInput, type: T): Generator<{ part: PrintPart; f: FeatureOf<T>; ref: string }> {
  for (const part of input.parts) {
    for (const f of part.features ?? []) {
      if (f.type === type) yield { part, f: f as FeatureOf<T>, ref: `${part.id}.${f.id}` };
    }
  }
}

/** Names of fields that are undefined / not finite numbers */
export function missing(obj: object, keys: string[]): string[] {
  const o = obj as Record<string, unknown>;
  return keys.filter((k) => o[k] === undefined || o[k] === null || (typeof o[k] === "number" && !Number.isFinite(o[k] as number)));
}

export function partMaterial(ctx: BaseCtx, part: { material?: string }): { name: string | undefined; key: MaterialKey | null } {
  const name = part.material ?? ctx.process.material;
  return { name, key: materialKey(name) };
}

export function partTolerance(ctx: BaseCtx, part: PrintPart | undefined): number | undefined {
  return part?.toleranceMm ?? ctx.process.toleranceMm;
}

export function isFdm(ctx: BaseCtx): boolean {
  return ctx.process.kind === "fdm";
}
