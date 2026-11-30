import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";
import { i2cBuses } from "./i2c-shared.js";

const norm = (x: string) => { const n = Number.parseInt(x, x.toLowerCase().startsWith("0x") ? 16 : 10); return Number.isFinite(n) ? `0x${n.toString(16).toUpperCase().padStart(2, "0")}` : x; };

export const i2cAddressConflict: Rule = {
  info: { id: "i2c-address-conflict", title: "Two I2C devices on one bus with the same address", source: SRC.i2cBasics, assumption: false },
  run({ a, report, skip }) {
    const seen = new Set<string>();
    for (const bus of i2cBuses(a).filter((b) => b.line === "sda")) {
      const devs = bus.devices.filter((d) => d.i2c);
      for (const d of bus.devices.filter((d) => !d.i2c?.addresses?.length)) skip("noAddress", { ref: d.ref }, [`parts[${d.ref}].i2c.addresses`]);
      for (let i = 0; i < devs.length; i++) for (let j = i + 1; j < devs.length; j++) {
        const x = devs[i]!, y = devs[j]!;
        const ax = (x.i2c!.addresses ?? []).map(norm), ay = (y.i2c!.addresses ?? []).map(norm);
        const both = ax.filter((v) => ay.includes(v));
        if (!both.length) continue;
        const key = [x.ref, y.ref].sort().join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        const fixedX = !(x.i2c!.selectable ?? ax.length > 1), fixedY = !(y.i2c!.selectable ?? ay.length > 1);
        const certain = fixedX && fixedY;
        report({ severity: certain ? "blocked" : "warning", affected: [x.ref, y.ref, bus.net.name], variant: certain ? "same" : "maybe", params: { a: x.ref, b: y.ref, addr: both.join(", ") }, evidence: `${bus.net.name}: ${x.ref} [${ax.join(", ")}] vs ${y.ref} [${ay.join(", ")}]` });
      }
    }
  },
};
