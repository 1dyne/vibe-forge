// Public types. The contract part (Severity … CheckOptions) is copied verbatim from CONTRACT.md.

export type Severity = "info" | "warning" | "blocked";

export type Finding = {
  /** Stable id, kebab-case, never reused for a different meaning. */
  ruleId: string;
  severity: Severity;
  /** What the finding is about: stack ids and contributor ids. */
  affected: string[];
  /** One or two plain sentences a beginner can act on. In the requested locale. */
  message: string;
  /** The numbers that triggered it. */
  evidence: string;
  /** What to do about it, when there is a standard fix. */
  fix?: string;
};

export type RuleInfo = {
  id: string;
  title: string;
  /** Where the threshold or rule comes from (URL or citation). */
  source: string | null;
  /** true when no source exists and the threshold is our own assumption. */
  assumption: boolean;
};

export type CheckResult = {
  findings: Finding[];
  summary: { blocked: number; warning: number; info: number };
  /** Rules that could not run because the input lacked the data. */
  skipped: Array<{
    ruleId: string;
    why: string;
    /**
     * Which input values are missing or unusable, as dotted paths a caller can ask the person for:
     * "stacks", "<stackId>.contributors", "<stackId>.requirement", "<stackId>.uncertaintyMm",
     * "<stackId>.<contributorId>.<field>" with field = nominal | tolerance | direction | sensitivity | distribution | thermal | id.
     */
    needs?: string[];
  }>;
};

export type CheckOptions = { locale?: "ko" | "en"; disable?: string[] };

// ── Input ────────────────────────────────────────────────────────────────────

/**
 * How a dimension is spread inside its tolerance band.
 * - normal: the tolerance band is ±3σ/Cpk around the band centre (Cpk defaults to 1, i.e. band = ±3σ).
 * - uniform: every value inside the band is equally likely (σ = half-band / √3).
 * - triangular: symmetric triangle over the band, peak at the centre (σ = half-band / √6).
 */
export type Distribution =
  | { kind: "normal"; cpk?: number }
  | { kind: "uniform" }
  | { kind: "triangular" };

/** Symmetric (±t) or asymmetric tolerance. Both magnitudes are ≥ 0: the part lies in [nominal − minus, nominal + plus]. */
export type Tolerance = number | { plus: number; minus: number };

/** A plain dimension in the loop. All lengths in millimetres. */
export type DimensionContributor = {
  kind?: "dimension";
  id: string;
  /** Plain words shown to people. `name` is accepted as an alias. Messages never fall back to the id when one is given. */
  label?: string;
  labelEn?: string;
  name?: string;
  nominal: number;
  /** Give either `tolerance` or `preset`. If both are missing the stack is skipped — a missing value is never a pass. */
  tolerance?: Tolerance;
  /** Id of a built-in preset (see PRESETS). Used only when `tolerance` is absent. */
  preset?: string;
  /** +1 when the dimension opens the closing gap, −1 when it closes it. */
  direction: 1 | -1;
  /** Multiplier for simple 2-D effects (cos of an angle, lever ratio). Default 1. */
  sensitivity?: number;
  distribution?: Distribution;
  /** true when the position is set by hand at assembly (tape, glue, slotted hole). Changes the fix advice. */
  adjustable?: boolean;
  note?: string;
};

/** Thermal growth ΔL = α · L · ΔT, spread uniformly between ΔT min and max. */
export type ThermalContributor = {
  kind: "thermal";
  id: string;
  label?: string;
  labelEn?: string;
  name?: string;
  /** Built-in material id (see THERMAL_MATERIALS) or give alphaPerK directly. */
  material?: string;
  /** Coefficient of linear expansion in 1/K (e.g. 68e-6). Overrides `material`. */
  alphaPerK?: number;
  lengthMm: number;
  /** Temperature change from the temperature the dimensions were measured at, in K (°C difference). */
  deltaTMinK: number;
  deltaTMaxK: number;
  direction: 1 | -1;
  sensitivity?: number;
  note?: string;
};

export type Contributor = DimensionContributor | ThermalContributor;

export type Requirement = {
  /** The closing gap must be ≥ min (e.g. 0 = "the board must slide in"). */
  min?: number;
  /** The closing gap must be ≤ max (e.g. 0.6 = "must not rattle"). */
  max?: number;
  /** Plain words for what the requirement protects, in Korean (default locale). */
  label: string;
  labelEn?: string;
  /** "must" = the device cannot be built/used if it fails (can be blocked). "should" = comfort/quality (at most warning). Default "must". */
  kind?: "must" | "should";
  /** Optional overrides for the max side, when it protects something different (e.g. min "must slide in" = must, max "must not rattle" = should). */
  maxLabel?: string;
  maxLabelEn?: string;
  maxKind?: "must" | "should";
  /**
   * What a person sees when it fails, as one everyday 해요체 sentence (e.g. "보드가 끼거나 USB를 꽂을 때 밀려요").
   * Used as the first sentence of fit messages instead of the generic "틈이 모자라요".
   */
  failText?: string;
  /** English clause, lower-case start, no full stop (e.g. "the board jams or slides back when USB is plugged in"). */
  failTextEn?: string;
};

export type Stack = {
  id: string;
  /** Plain words shown to people (Korean). `name` is accepted as an alias. */
  title?: string;
  titleEn?: string;
  name?: string;
  /** Ordered contributors of the closed loop. Gap = Σ direction · sensitivity · dimension. */
  contributors: Contributor[];
  requirement?: Requirement;
  /** How far past the requirement the worst case must go before we call it definite (model/measurement uncertainty), mm. Default 0. */
  uncertaintyMm?: number;
  /** Plain-language list of what the caller had to assume to build this stack (e.g. from quickFit). Reported by assumed-tolerance. */
  assumed?: string[];
  assumedEn?: string[];
  note?: string;
};

export type AnalysisSettings = {
  /** Number of standard deviations for the RSS limits. Default 3. */
  sigma?: number;
  /**
   * Modified-RSS correction factor. A number (default 1.5, the fixed factor used e.g. by Fischer's
   * "adjusted RSS"), or "drake" for the variable factor Cf = 0.5·(T_wc − T_rss)/(T_rss·(√n − 1)) + 1
   * (Drake, Dimensioning and Tolerancing Handbook, ch. 9).
   */
  mrssFactor?: number | "drake";
  /** Monte Carlo samples (default 20000) and seed (default 1). samples = 0 turns it off. */
  monteCarlo?: { samples?: number; seed?: number };
};

export type ToleranceInput = {
  stacks: Stack[];
  settings?: AnalysisSettings;
};

// ── Output ───────────────────────────────────────────────────────────────────

export type Range = { min: number; max: number };

export type ResolvedContributor = {
  id: string;
  label: string;
  labelEn: string;
  nominal: number;
  plus: number;
  minus: number;
  direction: 1 | -1;
  sensitivity: number;
  distribution: Distribution;
  adjustable: boolean;
  /** Where the tolerance came from: "input", a preset id, or "thermal:<material>". */
  basis: string;
  /** true when the tolerance value is an assumption (preset flagged as assumption). */
  assumption: boolean;
};

export type Contribution = {
  id: string;
  label: string;
  labelEn: string;
  /** |direction · sensitivity| · half-band, mm: what this dimension adds to the worst-case spread. */
  worstCaseMm: number;
  /** Share of the worst-case spread, 0–1. */
  worstCaseShare: number;
  /** (a·σ)² share of the gap variance, 0–1. */
  varianceShare: number;
};

export type MonteCarloResult = {
  samples: number;
  seed: number;
  mean: number;
  std: number;
  min: number;
  max: number;
  /** Fraction of simulated builds outside the requirement, 0–1. null without a requirement. */
  outOfSpec: number | null;
  belowMin: number | null;
  aboveMax: number | null;
  /** Standard error of outOfSpec (binomial). */
  outOfSpecStdError: number | null;
};

export type Verdict = "pass" | "fail" | "none";

export type StackAnalysis = {
  id: string;
  title: string;
  contributors: ResolvedContributor[];
  /** Gap with every dimension at its nominal value. */
  nominal: number;
  /** Gap with every dimension at the centre of its tolerance band (differs from nominal for asymmetric tolerances). */
  mean: number;
  worstCase: Range;
  rss: Range & { sigma: number; stdDev: number };
  mrss: Range & { factor: number; method: "fixed" | "drake" };
  monteCarlo: MonteCarloResult | null;
  contributions: Contribution[];
  requirement: Requirement | null;
  verdict: { nominal: Verdict; worstCase: Verdict; rss: Verdict; mrss: Verdict };
  /** Worst-case amount past the requirement (mm, > 0 means violated; ≤ 0 means margin). null without requirement. */
  worstCaseViolation: number | null;
  rssViolation: number | null;
};

export type ToleranceResult = CheckResult & { analyses: StackAnalysis[] };
