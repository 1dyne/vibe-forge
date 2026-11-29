import type { Distribution } from "../types.js";
import type { Rng } from "./prng.js";

export const DEFAULT_DISTRIBUTION: Distribution = { kind: "normal", cpk: 1 };

/** Standard deviation as a fraction of the half-band h: σ = h · sigmaFactor(d). */
export function sigmaFactor(d: Distribution): number {
  switch (d.kind) {
    case "normal": return 1 / (3 * (d.cpk ?? 1));
    case "uniform": return 1 / Math.sqrt(3);
    case "triangular": return 1 / Math.sqrt(6);
  }
}

/** A sample in units of the half-band, centred on 0 (so value = mid + h · sample). */
export function sampleUnit(d: Distribution, rng: Rng): number {
  switch (d.kind) {
    case "normal": return rng.normal() / (3 * (d.cpk ?? 1));
    case "uniform": return 2 * rng.next() - 1;
    case "triangular": return rng.next() + rng.next() - 1;
  }
}
