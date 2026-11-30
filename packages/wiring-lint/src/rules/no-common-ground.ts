import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

// Parts that exchange signals must share a ground: a signal is a voltage measured against ground.
export const noCommonGround: Rule = {
  info: { id: "no-common-ground", title: "Parts that share signals do not share a ground", source: SRC.circuitBasics + " (a logic level is measured against ground, so connected parts need one common ground)", assumption: false },
  run({ a, report }) {
    // Union-find over parts joined by ground nets.
    const parent = new Map<string, string>();
    const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
    const join = (x: string, y: string) => { parent.set(find(x), find(y)); };
    const grounded = new Set<string>();
    for (const net of a.nets.filter((n) => n.kind === "ground")) {
      // A board pin on a ground net counts (a GPIO held low is flagged separately by gpio-as-ground).
      const refs = net.ends.filter((e) => e.part && (has(e.pin, "ground") || e.part.kind === "board")).map((e) => e.ref);
      for (const r of refs) grounded.add(r);
      for (let i = 1; i < refs.length; i++) join(refs[0]!, refs[i]!);
    }
    if (!a.nets.some((n) => n.kind === "ground") && a.parts.some((p) => p.pins.some((pin) => has(pin, "ground")))) {
      report({ severity: "blocked", affected: a.parts.map((p) => p.ref), variant: "noGroundNet", evidence: "no net of kind ground" });
      return;
    }
    const seen = new Set<string>();
    for (const net of a.nets.filter((n) => n.kind === "signal")) {
      const refs = [...new Set(net.ends.filter((e) => e.part && e.part.pins.some((p) => has(p, "ground") || e.part!.kind === "board")).map((e) => e.ref))];
      for (let i = 0; i < refs.length; i++) for (let j = i + 1; j < refs.length; j++) {
        const x = refs[i]!, y = refs[j]!;
        if (!grounded.has(x) || !grounded.has(y)) continue; // power-without-ground reports the unconnected one
        if (find(x) === find(y)) continue;
        const pair = [x, y].sort().join("|");
        if (seen.has(pair)) continue;
        seen.add(pair);
        report({ severity: "blocked", affected: [x, y, net.name], variant: "split", params: { a: x, b: y, net: net.name }, evidence: `${x} and ${y} share signal ${net.name} but their grounds are on different nets` });
      }
    }
  },
};
