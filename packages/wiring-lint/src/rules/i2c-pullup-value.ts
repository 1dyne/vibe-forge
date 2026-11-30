import { fmtOhm } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";
import { i2cBuses, pullUps } from "./i2c-shared.js";

export const i2cPullupValue: Rule = {
  info: { id: "i2c-pullup-value", title: "I2C pull-up resistance outside 1–10 kΩ (all pull-ups on the line in parallel)", source: SRC.espI2cPullup, assumption: false },
  run({ a, report, skip }) {
    for (const bus of i2cBuses(a)) {
      const { all } = pullUps(a, bus);
      if (!all.length) continue;
      if (all.some((p) => p.ohms == null)) { skip("noOhms", { net: bus.net.name, refs: all.filter((p) => p.ohms == null).map((p) => p.from).join(", ") }, all.filter((p) => p.ohms == null).map((p) => (a.part(p.from)?.kind === "resistor" ? `parts[${p.from}].resistor.ohms` : `parts[${p.from}].i2c.pullUps.ohms`))); continue; }
      const eff = 1 / all.reduce((s, p) => s + 1 / p.ohms!, 0);
      const ev = `${bus.net.name}: ${all.map((p) => `${p.from} ${fmtOhm(p.ohms!)}`).join(" ∥ ")} = ${fmtOhm(eff)}`;
      if (eff < 1000) report({ severity: "warning", affected: [bus.net.name, ...all.map((p) => p.from)], variant: "tooLow", params: { net: bus.net.name, ohms: fmtOhm(eff), n: all.length }, evidence: ev });
      else if (eff > 10000) report({ severity: "warning", affected: [bus.net.name, ...all.map((p) => p.from)], variant: "tooHigh", params: { net: bus.net.name, ohms: fmtOhm(eff) }, evidence: ev });
    }
  },
};
