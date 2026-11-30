import type { Rule } from "../rule.js";

export const pinMultipleNets: Rule = {
  usesPinRoles: false,
  info: { id: "pin-multiple-nets", title: "One pin listed in two different nets", source: "A physical pin is one electrical node; two nets that share a pin are really one net, which joins signals that were meant to be separate", assumption: false },
  run({ a, report }) {
    for (const [key, nets] of a.netsOfPin) {
      if (nets.length < 2) continue;
      const kinds = new Set(nets.map((n) => n.kind));
      report({ severity: kinds.size > 1 || nets.every((n) => n.kind === "signal") ? "blocked" : "warning", affected: [key, ...nets.map((n) => n.name)], variant: "dup", params: { pin: key, nets: nets.map((n) => n.name).join(", ") }, evidence: `${key} is in ${nets.map((n) => `${n.name} (${n.kind})`).join(", ")}` });
    }
  },
};
