import { en } from "./messages/en.js";
import type { Msg } from "./messages/format.js";
import { ko, type Messages } from "./messages/ko.js";
import { DEFAULT_DIM_ERROR_MM, materialKey, resinErrorForSize, type MaterialKey } from "./thresholds.js";
import type { CheckOptions, CheckResult, Feature, Finding, PrintInput, PrintPart, PrintRuleInfo, ProcessSpec, Severity, SkipEntry } from "./types.js";

/** Why a rule was skipped, beyond "these input fields are missing" */
export type SkipReason = { kind: "missing" } | { kind: "notClosed" } | { kind: "unknownMaterial"; material: string } | { kind: "unknownRef"; ref: string };

export type BaseCtx = {
  t: Messages;
  process: ProcessSpec;
  emit(ruleId: string, severity: Severity, affected: string[], m: Msg): void;
  /**
   * Record a skip. `id` goes to `affected`, `subject` is the display name, `fields` are input paths:
   * "process.*" and "fits.*" are kept as is, anything else is relative to `id` ("thicknessMm" → "<id>.thicknessMm").
   * Skips with the same rule, needs and reason are merged into one entry.
   */
  skip(ruleId: string, id: string, subject: string, fields: string[], reason?: SkipReason): void;
};

export type Ctx = BaseCtx & { input: PrintInput };

export type Rule<C> = { info: PrintRuleInfo; run(ctx: C): void };

export function messagesFor(options?: CheckOptions): Messages {
  return options?.locale === "en" ? en : ko;
}

function absolute(id: string, field: string): string {
  return /^(process|fits)\./.test(field) ? field : `${id}.${field}`;
}

export function runRules<C extends BaseCtx>(rules: Array<Rule<C>>, make: (base: BaseCtx) => C, process: ProcessSpec, options?: CheckOptions): CheckResult {
  const findings: Finding[] = [];
  const t = messagesFor(options);
  const disabled = new Set(options?.disable ?? []);
  type Group = { ruleId: string; needs: string[]; reason: SkipReason; ids: string[]; subjects: string[]; shared: boolean };
  const groups = new Map<string, Group>();
  const base: BaseCtx = {
    t,
    process,
    emit(ruleId, severity, affected, m) {
      const f: Finding = { ruleId, severity, affected, message: m.message, evidence: m.evidence };
      if (m.fix) f.fix = m.fix;
      findings.push(f);
    },
    skip(ruleId, id, subject, fields, reason = { kind: "missing" }) {
      const needs = [...new Set(fields.map((f) => absolute(id, f)))];
      // Group by rule + reason + the *kind* of need: needs that are shared input (process.*) merge across parts;
      // per-feature needs are keyed by their field names, so "thicknessMm missing" on 5 walls is one entry too.
      const shape = needs.map((p) => (p.startsWith("process.") ? p : p.split(".").slice(id.split(".").length).join("."))).sort().join("|");
      const key = `${ruleId}#${reason.kind}:${"material" in reason ? reason.material : "ref" in reason ? reason.ref : ""}#${shape}`;
      const g = groups.get(key) ?? { ruleId, needs: [], reason, ids: [], subjects: [], shared: needs.every((p) => p.startsWith("process.")) };
      for (const p of needs) if (!g.needs.includes(p)) g.needs.push(p);
      if (!g.ids.includes(id)) g.ids.push(id);
      if (!g.subjects.includes(subject)) g.subjects.push(subject);
      groups.set(key, g);
    }
  };
  const ctx = make(base);
  for (const rule of rules) {
    if (disabled.has(rule.info.id)) continue;
    rule.run(ctx);
  }
  const skipped: SkipEntry[] = [...groups.values()].map((g) => {
    const labels = [...new Set(g.needs.map((p) => t.field(p)))];
    const why = g.reason.kind === "notClosed" ? t.notClosed(g.subjects)
      : g.reason.kind === "unknownMaterial" ? t.unknownMaterial(g.subjects, g.reason.material)
      : g.reason.kind === "unknownRef" ? t.unknownRef(g.subjects, g.reason.ref)
      : t.skip(g.subjects, labels);
    return { ruleId: g.ruleId, why, needs: g.needs, affected: g.ids };
  });
  const order: Record<Severity, number> = { blocked: 0, warning: 1, info: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const summary = { blocked: 0, warning: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  return { findings, summary, skipped };
}

// ── helpers shared by parametric rules ──

export type FeatureOf<T extends Feature["type"]> = Extract<Feature, { type: T }>;

export function partLabel(ctx: BaseCtx, part: { id: string; name?: string }): string {
  return ctx.t.label.part(part.name ?? part.id);
}
export function featureLabel(ctx: BaseCtx, part: PrintPart, f: Feature): string {
  return ctx.t.label.feature(partLabel(ctx, part), f.type, f.name);
}

/** Every feature of a type: `ref` = "partId.featureId" (for `affected`), `label` = display name (for messages) */
export function* featuresOf<T extends Feature["type"]>(ctx: Ctx, type: T): Generator<{ part: PrintPart; f: FeatureOf<T>; ref: string; label: string }> {
  for (const part of ctx.input.parts) {
    for (const f of part.features ?? []) {
      if (f.type === type) yield { part, f: f as FeatureOf<T>, ref: `${part.id}.${f.id}`, label: featureLabel(ctx, part, f) };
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

type ErrSource = { dimensionalErrorMm?: number; toleranceMm?: number } | undefined;

/** Printer dimensional error stated in the input: the first of the given sources (fit, part …), then the process. */
export function statedError(ctx: BaseCtx, ...sources: ErrSource[]): number | undefined {
  for (const s of [...sources, ctx.process]) {
    const v = s?.dimensionalErrorMm ?? s?.toleranceMm;
    if (v !== undefined && Number.isFinite(v)) return v;
  }
  return undefined;
}

/**
 * Stated error, else the per-process default from the guides (Prusa ±0.2 mm FDM; Formlabs size-banded for resin).
 * `assumed` = the input did not state it, so callers must say so in the evidence. `sizeMm` picks the resin band.
 */
export function errorOrDefault(ctx: BaseCtx, sizeMm: number | undefined, ...sources: ErrSource[]): { tol: number; assumed: boolean } {
  const s = statedError(ctx, ...sources);
  if (s !== undefined) return { tol: s, assumed: false };
  return { tol: ctx.process.kind === "resin" ? resinErrorForSize(sizeMm) : DEFAULT_DIM_ERROR_MM.fdm, assumed: true };
}

export function isFdm(ctx: BaseCtx): boolean {
  return ctx.process.kind === "fdm";
}
