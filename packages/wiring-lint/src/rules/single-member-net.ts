import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const singleMemberNet: Rule = {
  usesPinRoles: false,
  info: { id: "single-member-net", title: "Net with only one pin (wire goes nowhere)", source: SRC.kicadHappy + " (\"single-pin nets\")", assumption: false },
  run({ a, report }) {
    for (const net of a.nets) {
      if (new Set(net.ends.map((e) => e.key)).size > 1) continue;
      report({ severity: "warning", affected: [net.name, ...net.ends.map((e) => e.key)], variant: net.ends.length ? "one" : "empty", params: { net: net.name, pin: net.ends[0]?.key ?? "" }, evidence: `${net.name}: ${net.ends.map((e) => e.key).join(", ") || "no members"}` });
    }
  },
};
