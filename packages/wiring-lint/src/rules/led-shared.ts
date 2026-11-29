import type { Analysis, LedPath } from "../analysis.js";

/** LED current in mA from Ohm's law, or null when a value is missing. */
export function ledCurrent(a: Analysis, p: LedPath): number | null {
  const vf = p.led.led?.forwardVolts;
  const r = p.resistor?.resistor?.ohms;
  const top = a.sourceVolts(p.topNet, p.gpio);
  const bottomIsGround = p.bottomNet?.kind === "ground" || (p.gpio?.sinks ?? false);
  if (vf == null || r == null || r <= 0 || top == null || !bottomIsGround) return null;
  return Math.max(0, ((top - vf) / r) * 1000);
}
