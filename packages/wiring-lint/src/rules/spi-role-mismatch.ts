import { has, type Endpoint } from "../model.js";
import type { Analysis } from "../analysis.js";
import type { Rule } from "../rule.js";
import type { PinRole } from "../types.js";
import { SRC } from "../sources.js";

const SPI: PinRole[] = ["spi-sck", "spi-mosi", "spi-miso", "spi-cs"];

function spiRole(a: Analysis, e: Endpoint): PinRole | null {
  if (e.part?.kind === "board") {
    const fw = a.firmwareOf(e.key).find((u) => (SPI as string[]).includes(u));
    if (fw) return fw as PinRole;
    if (e.part.board?.anyPinMux) return null;
  }
  return SPI.find((r) => has(e.pin, r)) ?? null;
}

export const spiRoleMismatch: Rule = {
  info: { id: "spi-role-mismatch", title: "SPI pins with different roles joined (e.g. MOSI to MISO, SCK to CS)", source: SRC.spiBasics, assumption: false },
  run({ a, report }) {
    for (const net of a.nets.filter((n) => n.kind === "signal")) {
      const roles = net.ends.map((e) => ({ e, r: spiRole(a, e) })).filter((x) => x.r);
      const distinct = [...new Set(roles.map((x) => x.r))];
      if (distinct.length < 2) continue;
      report({ severity: "blocked", affected: [net.name, ...roles.map((x) => x.e.key)], variant: "mismatch", params: { net: net.name, pins: roles.map((x) => `${x.e.key} (${x.r!.replace("spi-", "").toUpperCase()})`).join(", ") }, evidence: `${net.name}: ${roles.map((x) => `${x.e.key}=${x.r}`).join(", ")}` });
    }
  },
};
