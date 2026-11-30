import { isInductive } from "../model.js";
import type { Rule } from "../rule.js";

export const inductiveLoadNoFlyback: Rule = {
  info: {
    id: "inductive-load-no-flyback",
    title: "Coil or motor without a flyback diode",
    source: null,
    assumption: true, // standard practice (a coil's stored energy must have a path when switched off); no single primary source opened
  },
  run({ a, report }) {
    const diodes = a.parts.filter((p) => p.kind === "diode");
    for (const part of a.parts.filter((p) => isInductive(p) && !p.flybackBuiltIn && !p.hasDriver)) {
      const nets = part.pins.flatMap((p) => a.netsOf(part.ref, p));
      if (nets.length < 2) continue;
      if (nets.some((n) => n.ends.some((e) => e.part?.kind === "motor-driver"))) continue; // driver outputs carry their own clamps
      const across = diodes.some((d) => { const dn = d.pins.flatMap((p) => a.netsOf(d.ref, p)); return dn.length >= 2 && dn.every((n) => nets.includes(n)); });
      if (across) continue;
      report({ severity: "warning", affected: [part.ref], variant: "missing", params: { ref: part.ref, kind: part.kind }, evidence: `${part.ref} (${part.kind}) terminals on ${nets.map((n) => n.name).join(" / ")}; no diode across them, flybackBuiltIn not set` });
    }
  },
};
