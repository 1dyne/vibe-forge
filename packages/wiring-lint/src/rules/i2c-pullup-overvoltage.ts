import { fmtV, uniq } from "../model.js";
import type { Rule } from "../rule.js";
import { i2cBuses, pullUps } from "./i2c-shared.js";

// I2C is open-drain: the high level is whatever the pull-ups pull to. 5 V pull-ups on a 3.3 V board push 5 V into it.
export const i2cPullupOvervoltage: Rule = {
  info: {
    id: "i2c-pullup-overvoltage",
    title: "I2C pulled up to a higher voltage than a device on the bus can take",
    source: "I2C lines are open-drain, so the bus high level equals the pull-up voltage; compared with each device's `logicVolts` / `fiveVoltTolerant`",
    assumption: false,
  },
  run({ a, report, skip }) {
    for (const bus of i2cBuses(a)) {
      const { all } = pullUps(a, bus);
      const pv = all.map((p) => p.volts).filter((v): v is number => v != null);
      if (!pv.length) { if (all.length) skip("noVoltage", { net: bus.net.name }, all.map((p) => (a.part(p.from)?.kind === "resistor" ? `nets[${bus.net.name}].voltage` : `parts[${p.from}].i2c.pullUps.toVolts`))); continue; }
      const top = Math.max(...pv);
      const src = all.filter((p) => p.volts === top).map((p) => p.from);
      const parts = uniq(bus.net.ends.filter((e) => e.part).map((e) => e.part!));
      for (const part of parts) {
        if (part.kind === "resistor") continue;
        const lv = a.logicVoltsOf(part);
        if (lv == null) { skip("noLevel", { ref: part.ref }, [`parts[${part.ref}].logicVolts`]); continue; }
        if (top <= lv + 0.05) continue;
        if (part.fiveVoltTolerant === true && top <= 5.25) continue;
        if (part.fiveVoltTolerant == null) { skip("noTolerance", { ref: part.ref }, [`parts[${part.ref}].fiveVoltTolerant`]); continue; }
        report({ severity: "blocked", affected: [part.ref, bus.net.name, ...src], variant: "over", params: { ref: part.ref, net: bus.net.name, pv: fmtV(top), lv: fmtV(lv), by: src.join(", ") }, evidence: `${bus.net.name}: pulled up to ${fmtV(top)} by ${src.join(", ")}; ${part.ref} logic ${fmtV(lv)}, not 5 V tolerant` });
      }
    }
  },
};
