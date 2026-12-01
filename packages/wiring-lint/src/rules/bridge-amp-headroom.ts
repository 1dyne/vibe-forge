import { fmtV, has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

// HX711: the excitation (AVDD) regulator needs VSUP ≥ AVDD + 0.1 V. A breakout set for ~4.3 V AVDD
// (SparkFun: 20 kΩ / 8.2 kΩ) run from 3.3 V cannot regulate: the excitation just follows the supply.
export const bridgeAmpHeadroom: Rule = {
  info: { id: "bridge-amp-headroom", title: "Load-cell amplifier supply too low for its excitation regulator (HX711 AVDD headroom)", source: SRC.hx711SparkfunCdn + "; " + SRC.sparkfunHx711, assumption: false },
  run({ a, report, skip }) {
    for (const part of a.parts.filter((p) => p.kind === "load-cell-amp")) {
      const vsup = a.supplyVoltsOf(part);
      const avdd = part.bridgeAmp?.analogSupplyVolts;
      const head = part.bridgeAmp?.headroomVolts ?? 0.1;
      if (!part.pins.some((p) => has(p, "power-in") && a.isConnected(part.ref, p))) continue;
      if (avdd == null) { skip("noAvdd", { ref: part.ref }, [`parts[${part.ref}].bridgeAmp.analogSupplyVolts`]); continue; }
      if (vsup == null) { skip("noSupply", { ref: part.ref }, a.powerNetsOf(part).map((n) => `nets[${n.name}].voltage`)); continue; }
      if (vsup >= avdd + head - 1e-9) continue;
      report({ severity: "warning", affected: [part.ref], variant: "low", params: { ref: part.ref, vsup: fmtV(vsup), avdd: fmtV(avdd), need: fmtV(avdd + head) }, evidence: `${part.ref}: supply ${fmtV(vsup)}; AVDD set to ${fmtV(avdd)} needs supply ≥ ${fmtV(avdd + head)} (AVDD + ${fmtV(head)})` });
    }
  },
};
