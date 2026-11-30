import { has, hasAny } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

// A signal output tied to a supply or ground rail: when the output switches the other way it shorts the rail.
export const outputOnPowerNet: Rule = {
  info: { id: "output-on-power-net", title: "Signal pin tied to a supply or ground rail", source: SRC.circuitBasics + " (an output driving against a rail is a short)", assumption: false },
  run({ a, report }) {
    for (const net of a.nets.filter((n) => n.kind !== "signal")) {
      // Only a net with a real source (rail output, or the ground of a board / supply) can be shorted.
      // A GPIO serving as a module's ground or supply is reported by ground-via-gpio instead.
      const SOURCES = ["board", "regulator", "battery", "charger"];
      const sourced = net.ends.some((e) => has(e.pin, "power-out") || (has(e.pin, "ground") && !!e.part && SOURCES.includes(e.part.kind)));
      if (!sourced) continue;
      for (const e of net.ends) {
        if (!e.part || !e.pin) continue;
        const moduleOut = e.part.kind !== "board" && hasAny(e.pin, ["digital-out", "uart-tx", "analog-out", "spi-miso"]);
        const fw = a.firmwareOf(e.key);
        const boardOut = e.part.kind === "board" && fw.some((u) => ["digital-out", "pwm", "dac", "uart-tx", "spi-sck", "spi-mosi", "spi-cs"].includes(u));
        if (!moduleOut && !boardOut) continue;
        report({ severity: "blocked", affected: [e.key, net.name], variant: "tied", params: { pin: e.key, net: net.name }, evidence: `${e.key} (${moduleOut ? e.pin.roles.join("/") : `firmware ${fw.join(", ")}`}) is on ${net.kind} net ${net.name}` });
      }
    }
  },
};
