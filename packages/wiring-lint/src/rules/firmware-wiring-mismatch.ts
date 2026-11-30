import type { Rule } from "../rule.js";

// Firmware intent vs. what is wired: reading a pin nobody drives, or driving into a module output.
export const firmwareWiringMismatch: Rule = {
  info: { id: "firmware-wiring-mismatch", title: "Firmware pin use does not match the wiring", source: "Pin direction: an input needs something that drives it; an output must not face another output", assumption: false },
  run({ a, report }) {
    for (const use of a.boardUses) {
      if (!use.firmware.length) continue;
      if (!use.nets.length && !use.pin.internal) {
        report({ severity: "info", affected: [use.key], variant: "unwired", params: { pin: use.key, use: use.firmware.join(", ") }, evidence: `${use.key}: firmware ${use.firmware.join(", ")}, not on any net` });
        continue;
      }
      const others = use.nets.filter((n) => n.kind === "signal").flatMap((n) => n.ends.filter((e) => e.ref !== use.board.ref));
      if (use.firmware.includes("digital-in") && others.length && others.every((e) => a.drives(e) === false) && !use.nets.some((n) => a.pullUpsOn(n).length)) {
        report({ severity: "warning", affected: [use.key, ...others.map((e) => e.key)], variant: "nobodyDrives", params: { pin: use.key, others: others.map((e) => e.key).join(", ") }, evidence: `${use.key}: firmware digital-in; ${others.map((e) => e.key).join(", ")} are inputs too` });
      }
    }
    for (const fw of a.unresolvedFirmware) {
      report({ severity: "warning", affected: [fw.pin], variant: "unknownPin", params: { pin: fw.pin }, evidence: `firmware references ${fw.pin}, which no part has` });
    }
  },
};
