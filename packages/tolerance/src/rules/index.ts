import { nominalFails } from "./nominal-fails.js";
import { fitFails } from "./fit-fails.js";
import { fitFailsSometimes } from "./fit-fails-sometimes.js";
import { topContributor } from "./top-contributor.js";
import { suggestedFix } from "./suggested-fix.js";
import { assumedTolerance } from "./assumed-tolerance.js";
import type { Rule } from "./context.js";

export const ALL_RULES: Rule[] = [nominalFails, fitFails, fitFailsSometimes, suggestedFix, topContributor, assumedTolerance];
export const FIT_RULE_IDS = ["nominal-fails", "fit-fails", "fit-fails-sometimes", "suggested-fix"];
