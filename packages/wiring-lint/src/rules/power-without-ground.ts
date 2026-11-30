import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const powerWithoutGround: Rule = {
  info: { id: "power-without-ground", title: "Part has supply but no ground connection (or ground but no supply)", source: SRC.circuitBasics + " (current needs a return path)", assumption: false },
  run({ a, report }) {
    for (const part of a.parts) {
      if (part.kind === "board") continue;
      const powerPins = part.pins.filter((p) => has(p, "power-in"));
      const groundPins = part.pins.filter((p) => has(p, "ground"));
      if (!powerPins.length || !groundPins.length) continue;
      const powered = powerPins.some((p) => a.isConnected(part.ref, p));
      const grounded = groundPins.some((p) => a.isConnected(part.ref, p));
      if (powered && !grounded) report({ severity: "blocked", affected: [part.ref, ...groundPins.map((p) => `${part.ref}.${p.name}`)], variant: "noGround", params: { ref: part.ref, pin: groundPins[0]!.name }, evidence: `${part.ref}: ${powerPins.map((p) => p.name).join("/")} connected, ${groundPins.map((p) => p.name).join("/")} not on any net` });
      else if (grounded && !powered) report({ severity: "warning", affected: [part.ref, ...powerPins.map((p) => `${part.ref}.${p.name}`)], variant: "noPower", params: { ref: part.ref, pin: powerPins[0]!.name }, evidence: `${part.ref}: ${groundPins.map((p) => p.name).join("/")} connected, ${powerPins.map((p) => p.name).join("/")} not on any net` });
    }
  },
};
