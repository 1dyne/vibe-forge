import { fmtV, has } from "../model.js";
import type { Rule } from "../rule.js";

export const supplyVoltageRange: Rule = {
  info: {
    id: "supply-voltage-range",
    title: "Supply voltage outside the part's allowed range",
    source: "Each part's own supply range (`supplyRange`, from its datasheet) compared with the rail voltage on its power-in pins",
    assumption: false,
  },
  run({ a, report, skip }) {
    for (const part of a.parts) {
      for (const pin of part.pins.filter((p) => has(p, "power-in"))) {
        for (const net of a.netsOf(part.ref, pin)) {
          if (has(pin, "power-out") && net.claimedVoltages.some((c) => c.by === `${part.ref}.${pin.name}`)) continue;
          const key = `${part.ref}.${pin.name}`;
          if (!part.supplyRange || (part.supplyRange.min == null && part.supplyRange.max == null)) { skip("noRange", { ref: part.ref }, [`parts[${part.ref}].supplyRange`]); continue; }
          if (net.voltage == null) { skip("noVoltage", { key, net: net.name }, [`nets[${net.name}].voltage`]); continue; }
          const { min, max } = part.supplyRange;
          const range = `${min != null ? fmtV(min) : "?"}–${max != null ? fmtV(max) : "?"}`;
          const evidence = `${net.name} = ${fmtV(net.voltage)} at ${key}; ${part.ref}${part.model ? ` (${part.model})` : ""} allows ${range}`;
          if (max != null && net.voltage > max + 1e-9) report({ severity: "blocked", affected: [part.ref, key, net.name], variant: "over", params: { ref: part.ref, v: fmtV(net.voltage), max: fmtV(max) }, evidence });
          else if (min != null && net.voltage < min - 1e-9) report({ severity: "warning", affected: [part.ref, key, net.name], variant: "under", params: { ref: part.ref, v: fmtV(net.voltage), min: fmtV(min) }, evidence });
        }
      }
    }
  },
};
