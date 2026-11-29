import type { Rule } from "../rule.js";

export const unknownPin: Rule = {
  usesPinRoles: false,
  info: { id: "unknown-pin", title: "Net refers to a part or pin that does not exist", source: "Input consistency: every \"REF.PIN\" must name a listed part and one of its pins", assumption: false },
  run({ a, report }) {
    for (const net of a.nets) for (const e of net.ends) {
      if (!e.part) report({ severity: "blocked", affected: [e.raw, net.name], variant: "noPart", params: { ref: e.ref, net: net.name }, evidence: `${net.name}: ${e.raw} — no part ${e.ref}` });
      else if (!e.pin) report({ severity: "blocked", affected: [e.raw, net.name], variant: "noPin", params: { ref: e.ref, pin: e.pinName, net: net.name, pins: e.part.pins.map((p) => p.name).slice(0, 16).join(", ") }, evidence: `${net.name}: ${e.raw} — ${e.ref} has pins ${e.part.pins.map((p) => p.name).join(", ")}` });
    }
  },
};
