import type { StackAnalysis } from "../types.js";
import type { FixPlan } from "../fix.js";

export type Ctx = { a: StackAnalysis; title: string; reqLabel: string; plan: FixPlan; /** false when the statistical limit fails too on the side reported */ rssOk?: boolean };

export type Messages = {
  /** One sentence each, for people with no engineering background. */
  glossary: { worstCase: string; statistical: string; monteCarlo: string };
  evidence(a: StackAnalysis): string;
  fitFails(c: Ctx): string;
  fitFailsSometimes(c: Ctx): string;
  fix(c: Ctx): string;
  topContributor(c: Ctx): string;
  topContributorEvidence(c: Ctx): string;
  suggestedFix(c: Ctx): string;
  assumed(c: Ctx, ids: string[]): string;
  assumedEvidence(c: Ctx, items: Array<{ id: string; basis: string }>): string;
};
