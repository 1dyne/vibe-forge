import type { Messages, Ctx } from "./types.js";
import type { StackAnalysis } from "../types.js";
import { n2, pct, perBase } from "./format.js";
import { findPreset, THERMAL_MATERIALS } from "../presets.js";

const reqText = (a: StackAnalysis) => {
  const q = a.requirement;
  if (!q) return "no requirement";
  if (q.min != null && q.max != null) return `${n2(q.min)} to ${n2(q.max)} mm`;
  if (q.min != null) return `at least ${n2(q.min)} mm`;
  return `at most ${n2(q.max!)} mm`;
};

const gapWord = (c: Ctx) => {
  const s = new Set((c.sides ?? []).map((x) => x.side));
  return s.has("min") && s.has("max") ? "the gap is too small or too large" : s.has("max") ? "the gap is too large" : "the gap is too small";
};
const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1);
const firstLabel = (c: Ctx) => c.sides?.[0]?.label ?? c.reqLabel;
const clause1 = (c: Ctx) => c.a.requirement?.failTextEn?.replace(/\.$/, "") ?? gapWord(c);
const howOften = (c: Ctx): string | null => {
  const p = c.a.monteCarlo?.outOfSpec;
  if (p == null || p === 0) return null;
  const { n, base } = perBase(p);
  const count = `about ${n} of every ${base.toLocaleString("en-US")} builds`;
  if (c.a.requirement?.failTextEn) return `That happens in ${count}.`;
  const label = (c.sides?.length ?? 0) > 1 ? null : firstLabel(c);
  return `${cap(count)} ${label ? `will not meet "${label}"` : "will not fit"}.`;
};

export const en: Messages = {
  glossary: {
    worstCase: "Worst case: the result if every part happens to be made at the worst end of its tolerance at the same time.",
    statistical: "Statistical: errors partly cancel in real builds, so this is the range that about 99.7 % of builds fall into.",
    monteCarlo: "Simulation: the computer builds tens of thousands of random assemblies and counts how many do not fit."
  },
  evidence(c) {
    const a = c.a; const mc = a.monteCarlo;
    return [
      `"${c.title}"`,
      c.reqLabel ? `"${c.reqLabel}": required ${reqText(a)}` : `required ${reqText(a)}`,
      `as designed ${n2(a.nominal)} mm`,
      `worst case ${n2(a.worstCase.min)} to ${n2(a.worstCase.max)} mm`,
      `statistical (RSS ${a.rss.sigma}σ) ${n2(a.rss.min)} to ${n2(a.rss.max)} mm`,
      `modified RSS (×${a.mrss.factor.toFixed(2)}) ${n2(a.mrss.min)} to ${n2(a.mrss.max)} mm`,
      mc ? `Monte Carlo ${mc.samples} runs (seed ${mc.seed})${mc.outOfSpec != null ? `: ${pct(mc.outOfSpec)} out of spec` : ""}` : null
    ].filter(Boolean).join("; ");
  },
  nominalFails: (c: Ctx) => c.a.requirement?.failTextEn
    ? `Even built exactly as drawn, ${clause1(c)}. No amount of precision in the parts changes that.`
    : `Even built exactly as drawn, ${gapWord(c)}. As designed, "${firstLabel(c)}" cannot be met.`,
  fitFails: (c: Ctx) => `${cap(clause1(c))}. ${howOften(c) ?? "This happens often."}`,
  fitFailsSometimes: (c: Ctx) => {
    const p = c.a.monteCarlo?.outOfSpec;
    return `Most builds are fine, but sometimes ${clause1(c)}. ${p ? howOften(c) : "It only happens in the rare case where every part comes out at its worst end."}`;
  },
  fix(c) {
    const p = c.plan; const opts: string[] = [];
    const locate = p.handPlaced ? "print a ledge or slot that locates the part instead of taping it by hand" : "make the two parts locate directly on each other with a ledge or dowel pin";
    if (p.suggestAdjustable && p.handPlaced) opts.push(locate);
    if (p.shiftForAll != null && p.shiftForAll !== 0) opts.push(`${p.shiftForAll > 0 ? "open" : "close"} the gap by ${n2(Math.abs(p.shiftForAll))} mm and every build fits`);
    else if (p.shiftForMost != null && p.shiftForMost !== 0) opts.push(`${p.shiftForMost > 0 ? "open" : "close"} the gap by ${n2(Math.abs(p.shiftForMost))} mm and most builds fit`);
    if (p.tighten?.feasible) opts.push(`make "${p.tighten.labelEn}" more precise (±${n2(p.tighten.fromHalf)} → ±${n2(p.tighten.toHalf)} mm)`);
    if (p.suggestAdjustable && !p.handPlaced) opts.push(locate);
    return opts.slice(0, 2).map((o, i) => (i ? `Or ${o}` : cap(o)) + ".").join(" ");
  },
  suggestedFix(c) {
    const parts = (c.sides ?? []).map((s) => `${n2(s.worstCaseViolation)} mm too ${s.side === "min" ? "small" : "large"}`);
    const narrow = c.plan.windowTooNarrow ? " Changing one size alone will not fix it." : "";
    return `In the worst case the gap is ${parts.join(" or ")}.${narrow}`;
  },
  suggestedFixEvidence(c) {
    const p = c.plan;
    return [
      `"${c.title}"`,
      ...(c.sides ?? []).map((s) => `"${s.label}": worst case ${n2(s.worstCaseViolation)} mm ${s.side === "min" ? "short" : "over"}, statistical (RSS) ${s.rssViolation > 1e-9 ? `${n2(s.rssViolation)} mm ${s.side === "min" ? "short" : "over"}` : `${n2(-s.rssViolation)} mm to spare`}`),
      p.shiftForAll != null ? `gap change for all builds ${p.shiftForAll >= 0 ? "+" : ""}${n2(p.shiftForAll)} mm` : "no gap change fits all builds",
      p.shiftForMost != null ? `gap change for most builds ${p.shiftForMost >= 0 ? "+" : ""}${n2(p.shiftForMost)} mm` : null,
      p.tighten ? `"${p.tighten.labelEn}" ±${n2(p.tighten.fromHalf)} → ±${n2(p.tighten.toHalf)} mm${p.tighten.feasible ? "" : " (not enough alone)"}` : null,
      p.windowTooNarrow ? "allowed window narrower than the tolerance sum" : null
    ].filter(Boolean).join("; ");
  },
  topContributor: (c) => {
    const t = c.a.contributions[0]!;
    return `"${c.title}": the dimension that moves the gap most is "${t.labelEn}" (${Math.round(t.worstCaseShare * 100)}% of the tolerance budget). Making it more precise or adjustable helps most.`;
  },
  topContributorEvidence: (c) => c.a.contributions.slice(0, 4).map((x) => `${x.labelEn} ±${n2(x.worstCaseMm)} mm (${Math.round(x.worstCaseShare * 100)}%)`).join("; "),
  assumed: (c, count, notes) => {
    const parts: string[] = [];
    if (count) parts.push(`${count} tolerance value(s) are assumptions, not checked data`);
    if (notes.length) parts.push(`${notes.length} thing(s) had to be assumed to build the stack`);
    return `"${c.title}": ${parts.join("; ")}. Measuring the real parts or checking the source may change the result.`;
  },
  assumedEvidence: (_c, items, notes) => [...items.map((i) => `${i.label}: ${i.basis}`), ...notes].join("; "),
  basisName: (basis) => {
    if (basis.startsWith("thermal:")) {
      const m = THERMAL_MATERIALS.find((x) => `thermal:${x.id}` === basis);
      return m ? `${m.title} expansion coefficient` : "expansion coefficient from the input";
    }
    return findPreset(basis)?.title ?? basis;
  }
};
