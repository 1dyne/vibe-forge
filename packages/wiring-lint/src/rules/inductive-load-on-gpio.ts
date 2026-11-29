import { isInductive } from "../model.js";
import type { Rule } from "../rule.js";

export const inductiveLoadOnGpio: Rule = {
  info: {
    id: "inductive-load-on-gpio",
    title: "Motor, relay or solenoid driven straight from a GPIO pin",
    source: null,
    assumption: true, // motors/coils draw far more than a GPIO's few tens of mA and kick back voltage; exact numbers are part-specific
  },
  run({ a, report }) {
    for (const part of a.parts.filter((p) => isInductive(p) && !p.hasDriver)) {
      for (const pin of part.pins) {
        for (const net of a.netsOf(part.ref, pin)) {
          const g = a.gpioOn(net);
          if (!g) continue;
          report({ severity: "blocked", affected: [part.ref, g.key, net.name], variant: "direct", params: { ref: part.ref, pin: g.key, kind: part.kind }, evidence: `${part.ref}.${pin.name} (${part.kind}) on ${net.name} with ${g.key}; no driver between them` });
        }
      }
    }
  },
};
