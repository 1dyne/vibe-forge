import { fmtV, uniq } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const powerRailMixing: Rule = {
  info: { id: "power-rail-mixing", title: "Two different supply voltages joined on one net", source: SRC.circuitBasics, assumption: false },
  run({ a, report }) {
    for (const net of a.nets) {
      const volts = uniq(net.claimedVoltages.map((c) => c.volts));
      if (net.net.voltage != null && net.claimedVoltages.some((c) => Math.abs(c.volts - net.net.voltage!) > 0.05)) volts.push(net.net.voltage);
      const distinct = uniq(volts.map((v) => Math.round(v * 100) / 100));
      if (distinct.length < 2) continue;
      const by = net.claimedVoltages.map((c) => `${c.by} ${fmtV(c.volts)}`).join(", ");
      report({ severity: "blocked", affected: [net.name, ...net.claimedVoltages.map((c) => c.by)], variant: "mixed", params: { net: net.name, volts: distinct.map(fmtV).join(" / ") }, evidence: `${net.name}: ${by}${net.net.voltage != null ? `; net declared ${fmtV(net.net.voltage)}` : ""}` });
    }
  },
};
