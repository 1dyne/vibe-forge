import { has, hasAny } from "../model.js";
import type { Rule } from "../rule.js";

// A module's GND or VCC wired to a board GPIO instead of a real GND/3V3 pin (the Samantha scale does this with G7).
export const groundViaGpio: Rule = {
  info: {
    id: "ground-via-gpio",
    title: "Module ground or supply taken from a GPIO pin",
    source: null,
    assumption: true, // a GPIO has its own current limit and output resistance; no single published threshold
  },
  run({ a, report }) {
    for (const net of a.nets) {
      const gpio = a.gpioOn(net);
      if (!gpio) continue;
      const realGround = net.ends.some((e) => e.part?.kind === "board" && has(e.pin, "ground"));
      const realRail = net.ends.some((e) => has(e.pin, "power-out"));
      const fw = a.firmwareOf(gpio.key);
      for (const end of net.ends) {
        if (!end.part || end.part.kind === "board") continue;
        if (has(end.pin, "ground") && !realGround) {
          const unset = a.input.firmware ? !fw.includes("ground-low") && !fw.includes("digital-out") : false;
          report({ severity: "warning", affected: [end.key, gpio.key, net.name], variant: unset ? "groundNoFirmware" : "ground", params: { pin: end.key, gpio: gpio.key }, evidence: `${end.key} (ground) is wired to ${gpio.key} on ${net.name}; no board GND pin on this net${fw.length ? `; firmware: ${fw.join(", ")}` : ""}` });
        }
        if (hasAny(end.pin, ["power-in"]) && !realRail) {
          const unset = a.input.firmware ? !fw.includes("power-high") && !fw.includes("digital-out") : false;
          report({ severity: "warning", affected: [end.key, gpio.key, net.name], variant: unset ? "powerNoFirmware" : "power", params: { pin: end.key, gpio: gpio.key }, evidence: `${end.key} (supply) is wired to ${gpio.key} on ${net.name}; no rail pin on this net${fw.length ? `; firmware: ${fw.join(", ")}` : ""}` });
        }
      }
    }
  },
};
