import type { Rule } from "../rule.js";

export const requiredPinUnconnected: Rule = {
  usesPinRoles: false,
  info: { id: "required-pin-unconnected", title: "A pin the part needs is not connected", source: "Pins marked `required` in the part data (from its datasheet / module documentation)", assumption: false },
  run({ a, report }) {
    for (const part of a.parts) {
      const missing = part.pins.filter((p) => p.required && !a.isConnected(part.ref, p));
      if (!missing.length) continue;
      const touched = part.pins.some((p) => a.isConnected(part.ref, p));
      report({ severity: "blocked", affected: [part.ref, ...missing.map((p) => `${part.ref}.${p.name}`)], variant: touched ? "some" : "none", params: { ref: part.ref, pins: missing.map((p) => p.name).join(", ") }, evidence: `${part.ref}: required ${missing.map((p) => p.name).join(", ")} on no net` });
    }
  },
};
