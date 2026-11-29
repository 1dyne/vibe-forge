import { fmtV, has, hasAny } from "../model.js";
import type { Rule } from "../rule.js";

// A driver whose high level is above what the receiver's inputs can take.
export const logicLevelMismatch: Rule = {
  info: {
    id: "logic-level-mismatch",
    title: "Signal driven above the receiving part's logic voltage (e.g. 5 V output into a 3.3 V-only input)",
    source: "Each part's `logicVolts` and `fiveVoltTolerant` (from its datasheet). Inputs that are not 5 V tolerant may only take up to their own supply level.",
    assumption: false,
  },
  run({ a, report, skip }) {
    for (const net of a.nets.filter((n) => n.kind === "signal")) {
      if (net.ends.some((e) => hasAny(e.pin, ["i2c-sda", "i2c-scl"]))) continue; // open-drain: see i2c-pullup-overvoltage
      for (const d of net.ends) {
        if (!d.part || a.drives(d) !== true) continue;
        const dv = a.logicVoltsOf(d.part);
        for (const r of net.ends) {
          if (r === d || !r.part || r.ref === d.ref || a.drives(r) === true) continue;
          if (has(r.pin, "nc") || has(r.pin, "passive") || has(r.pin, "unknown")) continue;
          const rv = a.logicVoltsOf(r.part);
          if (dv == null || rv == null) { skip("noLevel", { net: net.name, ref: dv == null ? d.ref : r.ref }, [`parts[${dv == null ? d.ref : r.ref}].logicVolts`]); continue; }
          if (dv <= rv + 0.05) continue;
          if (r.part.fiveVoltTolerant === true && dv <= 5.25) continue;
          if (r.part.fiveVoltTolerant == null) { skip("noTolerance", { ref: r.ref, net: net.name }, [`parts[${r.ref}].fiveVoltTolerant`]); continue; }
          report({
            severity: "blocked", affected: [d.key, r.key, net.name], variant: "over",
            params: { from: d.key, to: r.key, dv: fmtV(dv), rv: fmtV(rv), net: net.name },
            evidence: `${net.name}: ${d.key} drives ${fmtV(dv)} high; ${r.ref} runs at ${fmtV(rv)} and is not 5 V tolerant`,
          });
        }
      }
    }
  },
};
