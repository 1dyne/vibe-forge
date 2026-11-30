import type { AnalysisSettings, Contribution, MonteCarloResult, Range, Requirement, ResolvedContributor, StackAnalysis, Verdict } from "../types.js";
import { createRng } from "./prng.js";
import { sampleUnit, sigmaFactor } from "./distribution.js";

export const DEFAULTS = { sigma: 3, mrssFactor: 1.5, samples: 20000, seed: 1 } as const;

/** Signed coefficient a = direction · sensitivity. */
export const coef = (c: ResolvedContributor) => c.direction * c.sensitivity;
/** Centre of the band: nominal + (plus − minus)/2. */
export const mid = (c: ResolvedContributor) => c.nominal + (c.plus - c.minus) / 2;
/** Half-band: (plus + minus)/2. */
export const half = (c: ResolvedContributor) => (c.plus + c.minus) / 2;

const clean = (x: number) => Math.round(x * 1e9) / 1e9;

export function nominalGap(cs: ResolvedContributor[]): number {
  return clean(cs.reduce((s, c) => s + coef(c) * c.nominal, 0));
}

export function meanGap(cs: ResolvedContributor[]): number {
  return clean(cs.reduce((s, c) => s + coef(c) * mid(c), 0));
}

/** Worst case: every dimension at the band end that hurts most. gap = Σ a·mid ± Σ |a|·h. */
export function worstCase(cs: ResolvedContributor[]): Range {
  const m = meanGap(cs);
  const t = cs.reduce((s, c) => s + Math.abs(coef(c)) * half(c), 0);
  return { min: clean(m - t), max: clean(m + t) };
}

/** Standard deviation of the gap: √Σ (a·σᵢ)², σᵢ = hᵢ · sigmaFactor(distributionᵢ). */
export function gapStdDev(cs: ResolvedContributor[]): number {
  return Math.sqrt(cs.reduce((s, c) => s + (coef(c) * half(c) * sigmaFactor(c.distribution)) ** 2, 0));
}

/**
 * RSS limits: mean ± min(k·σ_gap, T_wc). With all-normal Cpk=1 inputs and k=3 this is the textbook √Σ(a·t)².
 * Capped at the worst case: a few bounded (uniform/triangular) contributors can make k·σ wider than
 * physically possible, and a statistical range is never wider than the worst case.
 */
export function rss(cs: ResolvedContributor[], k: number = DEFAULTS.sigma): Range & { sigma: number; stdDev: number } {
  const m = meanGap(cs);
  const sd = gapStdDev(cs);
  const tw = cs.reduce((s, c) => s + Math.abs(coef(c)) * half(c), 0);
  const t = Math.min(k * sd, tw);
  return { min: clean(m - t), max: clean(m + t), sigma: k, stdDev: clean(sd) };
}

/** Drake's variable correction factor: Cf = 0.5·(T_wc − T_rss)/(T_rss·(√n − 1)) + 1, n = contributors with a tolerance. */
export function drakeFactor(cs: ResolvedContributor[], k: number = DEFAULTS.sigma): number {
  const n = cs.filter((c) => half(c) * Math.abs(coef(c)) > 0).length;
  const tr = k * gapStdDev(cs);
  const tw = cs.reduce((s, c) => s + Math.abs(coef(c)) * half(c), 0);
  if (n < 2 || tr <= 0) return 1;
  return 0.5 * (tw - tr) / (tr * (Math.sqrt(n) - 1)) + 1;
}

/** Modified RSS: mean ± min(Cf · T_rss, T_wc). Never wider than worst case. */
export function mrss(cs: ResolvedContributor[], k: number = DEFAULTS.sigma, factor: number | "drake" = DEFAULTS.mrssFactor): Range & { factor: number; method: "fixed" | "drake" } {
  const m = meanGap(cs);
  const tr = k * gapStdDev(cs);
  const tw = cs.reduce((s, c) => s + Math.abs(coef(c)) * half(c), 0);
  const f = factor === "drake" ? drakeFactor(cs, k) : factor;
  const t = Math.min(f * tr, tw);
  return { min: clean(m - t), max: clean(m + t), factor: clean(f), method: factor === "drake" ? "drake" : "fixed" };
}

export function monteCarlo(cs: ResolvedContributor[], req: Requirement | null, samples: number = DEFAULTS.samples, seed: number = DEFAULTS.seed): MonteCarloResult {
  const rng = createRng(seed);
  const parts = cs.map((c) => ({ a: coef(c), m: mid(c), h: half(c), d: c.distribution }));
  let mean = 0, m2 = 0, lo = Infinity, hi = -Infinity, below = 0, above = 0;
  for (let i = 0; i < samples; i++) {
    let g = 0;
    for (const p of parts) g += p.a * (p.m + p.h * sampleUnit(p.d, rng));
    const delta = g - mean; mean += delta / (i + 1); m2 += delta * (g - mean); // Welford
    if (g < lo) lo = g;
    if (g > hi) hi = g;
    if (req?.min != null && g < req.min) below++;
    else if (req?.max != null && g > req.max) above++;
  }
  const std = Math.sqrt(Math.max(0, m2 / samples));
  const has = req != null && (req.min != null || req.max != null);
  const p = (below + above) / samples;
  return {
    samples, seed, mean: clean(mean), std: clean(std), min: clean(lo), max: clean(hi),
    outOfSpec: has ? p : null,
    belowMin: has ? below / samples : null,
    aboveMax: has ? above / samples : null,
    outOfSpecStdError: has ? Math.sqrt(p * (1 - p) / samples) : null
  };
}

export function contributions(cs: ResolvedContributor[]): Contribution[] {
  const wc = cs.map((c) => Math.abs(coef(c)) * half(c));
  const v = cs.map((c) => (coef(c) * half(c) * sigmaFactor(c.distribution)) ** 2);
  const tw = wc.reduce((a, b) => a + b, 0);
  const tv = v.reduce((a, b) => a + b, 0);
  return cs
    .map((c, i) => ({ id: c.id, label: c.label, labelEn: c.labelEn, worstCaseMm: clean(wc[i]!), worstCaseShare: tw > 0 ? clean(wc[i]! / tw) : 0, varianceShare: tv > 0 ? clean(v[i]! / tv) : 0 }))
    .sort((x, y) => y.worstCaseMm - x.worstCaseMm || y.varianceShare - x.varianceShare || (x.id < y.id ? -1 : 1));
}

/** How far a range goes past the requirement (> 0 violated, ≤ 0 = margin left). */
export function violation(r: Range, req: Requirement | null): number | null {
  if (!req || (req.min == null && req.max == null)) return null;
  const parts: number[] = [];
  if (req.min != null) parts.push(req.min - r.min);
  if (req.max != null) parts.push(r.max - req.max);
  return clean(Math.max(...parts));
}

const verdictOf = (r: Range, req: Requirement | null): Verdict => {
  const v = violation(r, req);
  return v == null ? "none" : v > 1e-9 ? "fail" : "pass";
};

export function analyzeResolved(id: string, title: string, cs: ResolvedContributor[], req: Requirement | null, settings: AnalysisSettings = {}): StackAnalysis {
  const k = settings.sigma ?? DEFAULTS.sigma;
  const f = settings.mrssFactor ?? DEFAULTS.mrssFactor;
  const samples = settings.monteCarlo?.samples ?? DEFAULTS.samples;
  const seed = settings.monteCarlo?.seed ?? DEFAULTS.seed;
  const nominal = nominalGap(cs);
  const wc = worstCase(cs);
  const r = rss(cs, k);
  const mr = mrss(cs, k, f);
  return {
    id, title, contributors: cs, nominal, mean: meanGap(cs),
    worstCase: wc, rss: r, mrss: mr,
    monteCarlo: samples > 0 ? monteCarlo(cs, req, samples, seed) : null,
    contributions: contributions(cs),
    requirement: req,
    verdict: { nominal: verdictOf({ min: nominal, max: nominal }, req), worstCase: verdictOf(wc, req), rss: verdictOf(r, req), mrss: verdictOf(mr, req) },
    worstCaseViolation: violation(wc, req),
    rssViolation: violation(r, req)
  };
}
