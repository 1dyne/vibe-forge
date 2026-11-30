import { has } from "../model.js";
import type { Rule } from "../rule.js";

// One summary of the parts the caller knows too little about (pins marked "unknown", or no pins at all).
export const partDataUnknown: Rule = {
  usesPinRoles: false,
  info: { id: "part-data-unknown", title: "Parts too little is known about to check", source: "Input completeness: pins marked `unknown` (or a part with no pins) cannot be checked; rules that need pin roles list them in `skipped` instead of passing", assumption: false },
  run({ a, report }) {
    const parts = a.parts
      .map((p) => ({ p, unknown: p.pins.filter((pin) => has(pin, "unknown")).map((pin) => pin.name) }))
      .filter(({ p, unknown }) => unknown.length || !p.pins.length);
    if (!parts.length) return;
    const list = parts.map(({ p, unknown }) => (unknown.length ? `${p.ref} (${unknown.join(", ")})` : p.ref)).join("; ");
    report({ severity: "info", affected: parts.map(({ p }) => p.ref), variant: "unknown", params: { refs: parts.map(({ p }) => p.ref).join(", "), n: parts.length }, evidence: `pins with role unknown / parts without pins: ${list}` });
  },
};
