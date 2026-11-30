import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const outputContention: Rule = {
  info: { id: "output-contention", title: "Two outputs drive the same signal net", source: SRC.kicadHappy + " (\"output-to-output shorts\")", assumption: false },
  run({ a, report }) {
    for (const net of a.nets.filter((n) => n.kind === "signal")) {
      const drivers = net.ends.filter((e) => a.drives(e) === true);
      if (new Set(drivers.map((d) => d.ref)).size < 2) continue;
      report({ severity: "blocked", affected: [net.name, ...drivers.map((d) => d.key)], variant: "two", params: { net: net.name, pins: drivers.map((d) => d.key).join(", ") }, evidence: `${net.name}: outputs ${drivers.map((d) => d.key).join(", ")}` });
    }
  },
};
