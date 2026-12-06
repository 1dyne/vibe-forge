import { has, hasAny } from "../model.js";
import type { Rule } from "../rule.js";

// A module's GND or VCC wired to a board GPIO instead of a real GND/3V3 pin (the load-cell scale example does this with G7).
export const groundViaGpio: Rule = {
  info: {
    id: "ground-via-gpio",
    title: "Module ground or supply taken from a GPIO pin",
    source: null,
    // The datasheets give one typical VOL/IOL point (ESP32/ESP32-S3: 0.495 V at 28 mA, maximum drive) and no VOL at
    // small currents or at the default drive level, so the offset in the evidence is an estimate, not a sourced figure.
    assumption: true,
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
          // Estimate of how far the "ground" sits above 0 V: the board's datasheet VOL/IOL point taken as a resistance
          // (a straight-line estimate from typical figures), times the module's known current or chip-only lower bound.
          const low = gpio.part?.board?.gpioLowLevel;
          const cur = a.currentOf(end.part)?.ma ?? end.part.bridgeAmp?.chipCurrentMa;
          const lowerBound = a.currentOf(end.part) == null;
          const offset = low && cur != null && low.ma > 0 ? (low.volts / low.ma) * cur * 1000 : null;
          const est = offset != null && low && cur != null ? `; estimated offset ${lowerBound ? "≥ " : "≈ "}${offset.toFixed(0)} mV (${low.volts} V / ${low.ma} mA typical ⇒ ${(low.volts / low.ma * 1000).toFixed(1)} Ω × ${cur} mA${lowerBound ? " chip only, load-cell excitation not included" : ""}; straight-line estimate, the datasheet gives no VOL at this current)` : "";
          const unset = a.input.firmware ? !fw.includes("ground-low") && !fw.includes("digital-out") : false;
          report({ severity: "warning", affected: [end.key, gpio.key, net.name], variant: unset ? "groundNoFirmware" : "ground", params: { pin: end.key, gpio: gpio.key }, evidence: `${end.key} (ground) is wired to ${gpio.key} on ${net.name}; no board GND pin on this net${fw.length ? `; firmware: ${fw.join(", ")}` : ""}${est}` });
        }
        if (hasAny(end.pin, ["power-in"]) && !realRail) {
          const unset = a.input.firmware ? !fw.includes("power-high") && !fw.includes("digital-out") : false;
          report({ severity: "warning", affected: [end.key, gpio.key, net.name], variant: unset ? "powerNoFirmware" : "power", params: { pin: end.key, gpio: gpio.key }, evidence: `${end.key} (supply) is wired to ${gpio.key} on ${net.name}; no rail pin on this net${fw.length ? `; firmware: ${fw.join(", ")}` : ""}` });
        }
      }
    }
  },
};
