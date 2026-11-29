import { fmtV, has, hasAny } from "../model.js";
import type { Rule } from "../rule.js";

export const logicHighTooLow: Rule = {
  info: {
    id: "logic-high-too-low",
    title: "Signal high level may be too low for the receiver (e.g. 3.3 V into a 5 V part)",
    source: "Threshold 0.7 × receiver supply is the common CMOS input-high level; the exact VIH is in each receiver's datasheet",
    assumption: true,
  },
  run({ a, report, skip }) {
    for (const net of a.nets.filter((n) => n.kind === "signal")) {
      if (net.ends.some((e) => hasAny(e.pin, ["i2c-sda", "i2c-scl"]))) continue;
      for (const d of net.ends) {
        if (!d.part || a.drives(d) !== true) continue;
        const dv = a.logicVoltsOf(d.part);
        for (const r of net.ends) {
          if (r === d || !r.part || r.ref === d.ref || a.drives(r) === true || has(r.pin, "passive") || has(r.pin, "unknown") || has(r.pin, "nc")) continue;
          const rv = a.logicVoltsOf(r.part);
          if (dv == null || rv == null) { skip("noLevel", { net: net.name }, [...(dv == null ? [`parts[${d.ref}].logicVolts`] : []), ...(rv == null ? [`parts[${r.ref}].logicVolts`] : [])]); continue; }
          if (dv >= 0.7 * rv) continue;
          report({ severity: "warning", affected: [d.key, r.key, net.name], variant: "low", params: { from: d.key, to: r.key, dv: fmtV(dv), rv: fmtV(rv), need: fmtV(0.7 * rv) }, evidence: `${net.name}: ${d.key} high = ${fmtV(dv)}; ${r.ref} at ${fmtV(rv)} typically needs ≥ ${fmtV(0.7 * rv)}` });
        }
      }
    }
  },
};
