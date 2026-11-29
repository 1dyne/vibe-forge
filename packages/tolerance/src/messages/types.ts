import type { StackAnalysis } from "../types.js";
import type { FixPlan } from "../fix.js";

/** One violated side of a requirement (positive violation = past the limit, mm). */
export type Side = { side: "min" | "max"; limit: number; nominalViolation: number; worstCaseViolation: number; rssViolation: number; label: string };

export type Ctx = {
  a: StackAnalysis;
  /** Stack title in the locale (falls back to name, then id). */
  title: string;
  reqLabel: string;
  plan: FixPlan;
  /** false when the statistical limit fails too on the side reported. */
  rssOk?: boolean;
  sides?: Side[];
};

export type AssumedItem = { label: string; basis: string };

export type Messages = {
  /** One sentence each, for people with no engineering background. */
  glossary: { worstCase: string; statistical: string; monteCarlo: string };
  /** Title, requirement and every number (worst case, statistical, MRSS, Monte Carlo). */
  evidence(c: Ctx): string;
  /** At most two short sentences in everyday words: what does not fit and how often. Numbers go to evidence. */
  nominalFails(c: Ctx): string;
  fitFails(c: Ctx): string;
  fitFailsSometimes(c: Ctx): string;
  /** Action only, one or two sentences, the most practical option first. Empty string when there is no standard action. */
  fix(c: Ctx): string;
  /** What is wrong and by how much (the action is in `fix`). */
  suggestedFix(c: Ctx): string;
  suggestedFixEvidence(c: Ctx): string;
  topContributor(c: Ctx): string;
  topContributorEvidence(c: Ctx): string;
  assumed(c: Ctx, count: number, notes: string[]): string;
  assumedEvidence(c: Ctx, items: AssumedItem[], notes: string[]): string;
  /** Name of a tolerance basis (preset / material) for people. */
  basisName(basis: string): string;
};
