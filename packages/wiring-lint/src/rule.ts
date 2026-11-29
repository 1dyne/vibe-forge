import type { Analysis } from "./analysis.js";
import type { RuleInfo, Severity } from "./types.js";

export type Params = Record<string, string | number>;

export type Report = {
  severity: Severity;
  affected: string[];
  /** Message variant inside the rule's catalog entry. */
  variant: string;
  params?: Params;
  evidence: string;
};

export type RuleContext = {
  a: Analysis;
  report(r: Report): void;
  /** Record that the rule (or part of it) could not run. `variant` picks the text from the catalog's skip entries. */
  skip(variant: string, params?: Params, needs?: string[]): void;
};

export type Rule = {
  info: RuleInfo;
  /** false when the rule does not look at pin roles (it then ignores `unknown` pins). Default true. */
  usesPinRoles?: boolean;
  run(ctx: RuleContext): void;
};
