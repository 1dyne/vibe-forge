import { has, hasAny } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const powerGroundShort: Rule = {
  info: { id: "power-ground-short", title: "Supply pin and ground pin on the same net (short circuit)", source: SRC.circuitBasics, assumption: false },
  run({ a, report }) {
    for (const net of a.nets) {
      const grounds = net.ends.filter((e) => has(e.pin, "ground"));
      const supplies = net.ends.filter((e) => hasAny(e.pin, ["power-out", "power-in"]));
      if (!grounds.length || !supplies.length) {
        if (net.net.kind === "power" && grounds.length) report({ severity: "blocked", affected: [net.name, ...grounds.map((g) => g.key)], variant: "groundOnPowerNet", params: { net: net.name, pins: grounds.map((g) => g.key).join(", ") }, evidence: `${net.name} is a power net and contains ground pin(s) ${grounds.map((g) => g.key).join(", ")}` });
        else if (net.net.kind === "ground" && supplies.length) report({ severity: "blocked", affected: [net.name, ...supplies.map((g) => g.key)], variant: "powerOnGroundNet", params: { net: net.name, pins: supplies.map((g) => g.key).join(", ") }, evidence: `${net.name} is a ground net and contains supply pin(s) ${supplies.map((g) => g.key).join(", ")}` });
        continue;
      }
      const src = supplies.find((e) => has(e.pin, "power-out"));
      report({
        severity: src ? "blocked" : "warning",
        affected: [net.name, ...supplies.map((e) => e.key), ...grounds.map((e) => e.key)],
        variant: src ? "short" : "powerInToGround",
        params: { net: net.name, supply: (src ?? supplies[0]!).key, ground: grounds[0]!.key },
        evidence: `${net.name}: supply ${supplies.map((e) => e.key).join(", ")} + ground ${grounds.map((e) => e.key).join(", ")}`,
      });
    }
  },
};
