// Input checking and conversion of contributors into resolved form.
// Never throws on bad input: returns the reason so the caller can put it in `skipped`.

import type { Contributor, Distribution, ResolvedContributor, Stack } from "./types.js";
import { DEFAULT_DISTRIBUTION } from "./methods/distribution.js";
import { findPreset, presetTolerance, THERMAL_MATERIALS } from "./presets.js";

export type Resolved = { ok: true; contributors: ResolvedContributor[] } | { ok: false; why: string; needs: string[] };

/** Which field of a contributor a resolveContributor() error is about. */
function fieldOf(why: string): string {
  if (/nominal/.test(why)) return "nominal";
  if (/tolerance|preset|band/.test(why)) return "tolerance";
  if (/direction/.test(why)) return "direction";
  if (/sensitivity/.test(why)) return "sensitivity";
  if (/cpk|distribution/.test(why)) return "distribution";
  if (/thermal|alphaPerK|deltaT/.test(why)) return "thermal";
  return "id";
}

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

function checkDistribution(d: Distribution | undefined): string | null {
  if (d == null) return null;
  if (d.kind === "normal") return d.cpk == null || (finite(d.cpk) && d.cpk > 0) ? null : "cpk must be a number > 0";
  if (d.kind === "uniform" || d.kind === "triangular") return null;
  return `unknown distribution "${(d as { kind: string }).kind}"`;
}

export function resolveContributor(c: Contributor): ResolvedContributor | string {
  if (!c || typeof c.id !== "string" || !c.id) return "a contributor has no id";
  if (c.direction !== 1 && c.direction !== -1) return `contributor "${c.id}": direction must be +1 or −1`;
  const sensitivity = c.sensitivity ?? 1;
  if (!finite(sensitivity)) return `contributor "${c.id}": sensitivity must be a number`;

  if (c.kind === "thermal") {
    let alpha = c.alphaPerK;
    let basis = "thermal:input";
    let assumption = false;
    if (alpha == null) {
      const m = THERMAL_MATERIALS.find((x) => x.id.toLowerCase() === (c.material ?? "").toLowerCase());
      if (!m) return `contributor "${c.id}": thermal contributor needs alphaPerK or a known material (${THERMAL_MATERIALS.map((x) => x.id).join(", ")})`;
      alpha = m.alphaPerK; basis = `thermal:${m.id}`; assumption = m.assumption;
    }
    if (!finite(alpha) || !finite(c.lengthMm) || !finite(c.deltaTMinK) || !finite(c.deltaTMaxK)) return `contributor "${c.id}": thermal contributor needs numeric alphaPerK, lengthMm, deltaTMinK, deltaTMaxK`;
    if (c.deltaTMaxK < c.deltaTMinK) return `contributor "${c.id}": deltaTMaxK is below deltaTMinK`;
    const lo = alpha * c.lengthMm * c.deltaTMinK;
    const hi = alpha * c.lengthMm * c.deltaTMaxK;
    const nominal = (lo + hi) / 2;
    const h = Math.abs(hi - lo) / 2;
    return { id: c.id, label: c.label ?? c.name ?? c.id, labelEn: c.labelEn ?? c.label ?? c.name ?? c.id, nominal, plus: h, minus: h, direction: c.direction, sensitivity, distribution: { kind: "uniform" }, adjustable: false, basis, assumption };
  }

  if (!finite(c.nominal)) return `contributor "${c.id}": nominal is missing or not a number`;
  const dErr = checkDistribution(c.distribution);
  if (dErr) return `contributor "${c.id}": ${dErr}`;
  let plus: number, minus: number, basis = "input", assumption = false, distribution = c.distribution, adjustable = c.adjustable ?? false;
  if (c.tolerance != null) {
    if (finite(c.tolerance)) {
      if (c.tolerance < 0) return `contributor "${c.id}": a symmetric tolerance must be ≥ 0`;
      plus = minus = c.tolerance;
    } else if (typeof c.tolerance === "object" && finite(c.tolerance.plus) && finite(c.tolerance.minus)) {
      plus = c.tolerance.plus; minus = c.tolerance.minus;
      if (plus + minus < 0) return `contributor "${c.id}": the band [nominal − minus, nominal + plus] is empty (plus + minus < 0)`;
    } else return `contributor "${c.id}": tolerance must be a number or { plus, minus }`;
  } else if (c.preset != null) {
    const p = findPreset(c.preset);
    if (!p) return `contributor "${c.id}": unknown preset "${c.preset}"`;
    const t = presetTolerance(p, c.nominal);
    if (!t) return `contributor "${c.id}": size ${c.nominal} mm is outside the range of preset "${p.id}"`;
    plus = t.plus; minus = t.minus; basis = p.id; assumption = p.assumption;
    distribution = distribution ?? p.distribution;
    adjustable = c.adjustable ?? p.adjustable ?? false;
  } else {
    return `contributor "${c.id}": no tolerance and no preset — a missing value is never a pass`;
  }
  return { id: c.id, label: c.label ?? c.name ?? c.id, labelEn: c.labelEn ?? c.label ?? c.name ?? c.id, nominal: c.nominal, plus, minus, direction: c.direction, sensitivity, distribution: distribution ?? DEFAULT_DISTRIBUTION, adjustable, basis, assumption };
}

export function resolveStack(s: Stack): Resolved {
  if (!s || typeof s.id !== "string" || !s.id) return { ok: false, why: "a stack has no id", needs: ["stacks"] };
  if (!Array.isArray(s.contributors) || s.contributors.length === 0) return { ok: false, why: `stack "${s.id}": no contributors`, needs: [`${s.id}.contributors`] };
  const seen = new Set<string>();
  const out: ResolvedContributor[] = [];
  for (const c of s.contributors) {
    const r = resolveContributor(c);
    if (typeof r === "string") return { ok: false, why: `stack "${s.id}": ${r}`, needs: [`${s.id}.${c && typeof c.id === "string" && c.id ? c.id : "contributors"}.${fieldOf(r)}`] };
    if (seen.has(r.id)) return { ok: false, why: `stack "${s.id}": contributor id "${r.id}" is used twice`, needs: [`${s.id}.${r.id}.id`] };
    seen.add(r.id);
    out.push(r);
  }
  const q = s.requirement;
  if (q) {
    if (q.min != null && !finite(q.min)) return { ok: false, why: `stack "${s.id}": requirement.min is not a number`, needs: [`${s.id}.requirement`] };
    if (q.max != null && !finite(q.max)) return { ok: false, why: `stack "${s.id}": requirement.max is not a number`, needs: [`${s.id}.requirement`] };
    if (q.min != null && q.max != null && q.min > q.max) return { ok: false, why: `stack "${s.id}": requirement.min is above requirement.max`, needs: [`${s.id}.requirement`] };
  }
  if (s.uncertaintyMm != null && (!finite(s.uncertaintyMm) || s.uncertaintyMm < 0)) return { ok: false, why: `stack "${s.id}": uncertaintyMm must be ≥ 0`, needs: [`${s.id}.uncertaintyMm`] };
  return { ok: true, contributors: out };
}
