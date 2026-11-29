import { has, isInductive } from "../model.js";
import type { Rule } from "../rule.js";

export const motorOnBoardRail: Rule = {
  info: {
    id: "motor-on-board-rail",
    title: "Motor powered from the dev board's own supply pin",
    source: null,
    assumption: true, // start-up current dips the shared rail and can reset the board; magnitude depends on the motor
  },
  run({ a, report }) {
    for (const part of a.parts.filter((p) => isInductive(p) || p.kind === "motor-driver")) {
      for (const net of a.powerNetsOf(part)) {
        const rail = net.ends.find((e) => e.part?.kind === "board" && has(e.pin, "power-out"));
        if (!rail) continue;
        report({ severity: "warning", affected: [part.ref, rail.key, net.name], variant: "shared", params: { ref: part.ref, rail: rail.key }, evidence: `${part.ref} (${part.kind}) supply on ${net.name}, fed by ${rail.key}` });
      }
    }
  },
};
