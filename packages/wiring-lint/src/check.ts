import { Analysis } from "./analysis.js";
import { has } from "./model.js";
import { en, type Catalog } from "./messages/en.js";
import { ko } from "./messages/ko.js";
import type { Params, Report } from "./rule.js";
import { ALL_RULES } from "./rules/index.js";
import type { CheckOptions, CheckResult, Finding, Part, RuleInfo, WiringInput } from "./types.js";

export const RULES: RuleInfo[] = ALL_RULES.map((r) => ({ ...r.info }));

const CATALOGS: Record<"ko" | "en", Catalog> = { ko, en };
const ORDER = { blocked: 0, warning: 1, info: 2 } as const;
const GENERIC_SKIP = {
  ko: (pins: string) => `핀 역할을 몰라서 확인하지 못했어요: ${pins}.`,
  en: (pins: string) => `Pin role unknown, not checked: ${pins}.`,
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Puts a part's human label in front of its REF / REF.PIN inside message parameters. */
function labeller(parts: Part[]): (p: Params) => Params {
  const labelled = parts.filter((p) => typeof p.label === "string" && p.label.trim() && p.label.trim() !== p.ref);
  if (!labelled.length) return (p) => p;
  const byRef = new Map(labelled.map((p) => [p.ref, p.label!.trim()]));
  const re = new RegExp(`(?<![\\w.])(${labelled.map((p) => escapeRe(p.ref)).sort((x, y) => y.length - x.length).join("|")})(\\.[^\\s,;()]+)?(?![\\w])`, "g");
  return (params) => {
    const out: Params = {};
    for (const [k, v] of Object.entries(params)) out[k] = typeof v === "string" ? v.replace(re, (m, ref: string) => `${byRef.get(ref)} [${m}]`) : v;
    return out;
  };
}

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
  const label = labeller(a.parts);

  // Pins the caller marked "unknown" that are actually wired: every role-based rule skips them.
  const unknownPins = a.parts.flatMap((p) => p.pins.filter((pin) => has(pin, "unknown") && a.isConnected(p.ref, pin)).map((pin) => ({ ref: p.ref, pin: pin.name })));

  const addSkip = (ruleId: string, why: string, needs: string[]) => {
    const prev = skipped.find((s) => s.ruleId === ruleId && s.why === why);
    if (prev) { if (needs.length) prev.needs = [...new Set([...(prev.needs ?? []), ...needs])]; return; }
    skipped.push(needs.length ? { ruleId, why, needs: [...new Set(needs)] } : { ruleId, why });
  };

  for (const rule of ALL_RULES) {
    const ruleId = rule.info.id;
    if (disabled.has(ruleId)) continue;
    const report = (r: Report) => {
      const { message, fix } = text(locale, ruleId, r.variant, label(r.params ?? {}));
      const affected = [...new Set(r.affected)];
      const key = `${ruleId}|${r.severity}|${affected.join(",")}|${message}`;
      if (seen.has(key)) return;
      seen.add(key);
      findings.push({ ruleId, severity: r.severity, affected, message, evidence: r.evidence, ...(fix ? { fix } : {}) });
    };
    const skip = (variant: string, params: Params = {}, needs: string[] = []) => addSkip(ruleId, text(locale, ruleId, `skip:${variant}`, label(params)).message, needs);
    rule.run({ a, report, skip });
    if (rule.usesPinRoles !== false && unknownPins.length) {
      const names = unknownPins.map((u) => `${u.ref}.${u.pin}`).join(", ");
      addSkip(ruleId, GENERIC_SKIP[locale](label({ names }).names as string), unknownPins.map((u) => `parts[${u.ref}].pins[${u.pin}].roles`));
    }
  }

  findings.sort((x, y) => ORDER[x.severity] - ORDER[y.severity]);
  const summary = { blocked: 0, warning: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  return { findings, summary, skipped };
}
