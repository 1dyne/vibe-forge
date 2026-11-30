import { BRIDGE_ROLES, has } from "../model.js";
import type { Rule } from "../rule.js";
import type { PinRole } from "../types.js";
import { SRC } from "../sources.js";

const PAIR: Record<string, PinRole> = { "bridge-exc+": "bridge-exc-", "bridge-exc-": "bridge-exc+", "bridge-sig+": "bridge-sig-", "bridge-sig-": "bridge-sig+" };

export const loadCellWiring: Rule = {
  info: { id: "load-cell-wiring", title: "Load-cell wires on the wrong amplifier terminals (E+/E−/A+/A−)", source: SRC.sparkfunLoadCellColours + "; " + SRC.hx711Datasheet, assumption: false },
  run({ a, report }) {
    for (const net of a.nets) {
      const cell = net.ends.filter((e) => e.part?.kind === "load-cell");
      const amp = net.ends.filter((e) => e.part?.kind === "load-cell-amp");
      for (const c of cell) for (const m of amp) {
        const cr = BRIDGE_ROLES.find((r) => has(c.pin, r)), mr = BRIDGE_ROLES.find((r) => has(m.pin, r));
        if (!cr || !mr || cr === mr) continue;
        const exc = (r: string) => r.startsWith("bridge-exc");
        const swappedPair = PAIR[cr] === mr;
        if (swappedPair && !exc(cr)) report({ severity: "info", affected: [c.key, m.key], variant: "signalSwapped", params: { cell: c.key, amp: m.key }, evidence: `${c.key} (${cr}) on ${m.key} (${mr})` });
        else if (swappedPair) report({ severity: "warning", affected: [c.key, m.key], variant: "excSwapped", params: { cell: c.key, amp: m.key }, evidence: `${c.key} (${cr}) on ${m.key} (${mr})` });
        else report({ severity: "blocked", affected: [c.key, m.key], variant: "crossed", params: { cell: c.key, amp: m.key, cr, mr }, evidence: `${c.key} (${cr}) on ${m.key} (${mr}): excitation and signal wires mixed` });
      }
    }
  },
};
