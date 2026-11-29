import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";
import { i2cBuses, pullUps } from "./i2c-shared.js";

export const i2cMissingPullup: Rule = {
  info: { id: "i2c-missing-pullup", title: "I2C line without pull-up resistors", source: SRC.espI2cPullup, assumption: false },
  run({ a, report, skip }) {
    for (const bus of i2cBuses(a)) {
      const { all, unknown } = pullUps(a, bus);
      if (all.length) continue;
      if (unknown.length) { skip("unknown", { net: bus.net.name, refs: unknown.map((d) => d.ref).join(", ") }, unknown.map((d) => `parts[${d.ref}].i2c.pullUps`)); continue; }
      report({ severity: "warning", affected: [bus.net.name, ...bus.devices.map((d) => d.ref)], variant: "missing", params: { net: bus.net.name, line: bus.line.toUpperCase() }, evidence: `${bus.net.name} (${bus.line.toUpperCase()}): no resistor to a rail, and ${bus.devices.map((d) => d.ref).join(", ")} declare no on-board pull-ups` });
    }
  },
};
