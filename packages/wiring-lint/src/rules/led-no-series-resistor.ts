import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const ledNoSeriesResistor: Rule = {
  info: { id: "led-no-series-resistor", title: "LED (or similar) without a series resistor", source: SRC.ohmsLaw + " — with no resistor nothing limits the current", assumption: false },
  run({ a, report }) {
    for (const p of a.ledPaths()) {
      if (!p.anodeNet || !p.cathodeNet || p.resistor) continue;
      report({ severity: "blocked", affected: [p.led.ref, p.anodeNet.name, p.cathodeNet.name], variant: "missing", params: { ref: p.led.ref }, evidence: `${p.led.ref}: anode on ${p.anodeNet.name}, cathode on ${p.cathodeNet.name}; no resistor on either side` });
    }
  },
};
