import { has, type Endpoint } from "../model.js";
import type { Analysis } from "../analysis.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export function uartRole(a: Analysis, e: Endpoint): "tx" | "rx" | null {
  if (e.part?.kind === "board") {
    const fw = a.firmwareOf(e.key);
    if (fw.includes("uart-tx")) return "tx";
    if (fw.includes("uart-rx")) return "rx";
    if (e.part.board?.anyPinMux) return null;
  }
  if (has(e.pin, "uart-tx")) return "tx";
  if (has(e.pin, "uart-rx")) return "rx";
  return null;
}

export const uartNotCrossed: Rule = {
  info: { id: "uart-not-crossed", title: "UART TX wired to TX or RX to RX (not crossed)", source: SRC.uartBasics + "; " + SRC.kicadHappy, assumption: false },
  run({ a, report }) {
    for (const net of a.nets.filter((n) => n.kind === "signal")) {
      const tx = net.ends.filter((e) => uartRole(a, e) === "tx");
      const rx = net.ends.filter((e) => uartRole(a, e) === "rx");
      if (new Set(tx.map((e) => e.ref)).size > 1) report({ severity: "blocked", affected: [net.name, ...tx.map((e) => e.key)], variant: "txTx", params: { net: net.name, pins: tx.map((e) => e.key).join(" ↔ ") }, evidence: `${net.name}: ${tx.map((e) => e.key).join(", ")} are all TX` });
      if (new Set(rx.map((e) => e.ref)).size > 1 && !tx.length) report({ severity: "blocked", affected: [net.name, ...rx.map((e) => e.key)], variant: "rxRx", params: { net: net.name, pins: rx.map((e) => e.key).join(" ↔ ") }, evidence: `${net.name}: ${rx.map((e) => e.key).join(", ")} are all RX, nothing transmits` });
    }
  },
};
