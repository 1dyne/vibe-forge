import { has, uniq, type ResolvedNet } from "../model.js";
import type { Analysis } from "../analysis.js";
import type { Part } from "../types.js";

export type Bus = { line: "sda" | "scl"; net: ResolvedNet; devices: Part[] };

/** Nets that carry I2C SDA or SCL, with the modules on them. */
export function i2cBuses(a: Analysis): Bus[] {
  const out: Bus[] = [];
  for (const net of a.nets) {
    for (const line of ["sda", "scl"] as const) {
      const role = line === "sda" ? "i2c-sda" : "i2c-scl";
      const fwRole = role;
      const onNet = net.ends.filter((e) => has(e.pin, role) || (e.part?.kind === "board" && a.firmwareOf(e.key).includes(fwRole)));
      const modules = uniq(onNet.filter((e) => e.part && e.part.kind !== "board").map((e) => e.part!));
      if (modules.length) out.push({ line, net, devices: modules });
    }
  }
  return out;
}

/** Pull-ups on an I2C line: discrete resistors to a rail, plus module-fitted ones. */
export function pullUps(a: Analysis, bus: Bus) {
  const resistors = a.pullUpsOn(bus.net).map(({ r, to }) => ({ from: r.ref, ohms: r.resistor?.ohms ?? null, volts: to.voltage }));
  const onModules = bus.devices.filter((d) => d.i2c?.pullUps).map((d) => {
    const pu = d.i2c!.pullUps as { ohms?: number; toVolts?: number };
    return { from: d.ref, ohms: pu.ohms ?? null, volts: pu.toVolts ?? a.supplyVoltsOf(d) };
  });
  const unknown = bus.devices.filter((d) => d.i2c?.pullUps === undefined);
  return { all: [...resistors, ...onModules], unknown };
}
