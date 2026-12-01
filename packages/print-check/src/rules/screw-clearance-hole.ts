import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { SRC } from "../sources.js";
import { CLEARANCE_EXTRA_MM, CLEARANCE_LOOSE_EXTRA_MM, NOMINAL_D_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "screw-clearance-hole",
  title: "Clearance hole size for a metric screw",
  source: `${SRC.hubsEnclosure} — "Add 0.25 mm to the diameter of screw and fastener clearance holes. For more accurate clearance holes, drill the holes after printing." Nominal diameter = the M size (M3 = 3 mm). 'Loose' limit: assumption`,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `blocked when hole < nominal diameter (geometry); warning when hole < nominal + ${CLEARANCE_EXTRA_MM} mm (Hubs); info when hole > nominal + ${CLEARANCE_EXTRA_MM} + ${CLEARANCE_LOOSE_EXTRA_MM} mm (assumption). (v0.3: replaces the remembered ISO 273 table)`,
  verifyAgainst: "ISO 273 for the loose limit (not reachable: iso.org is not an allowed host)"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["screw-clearance-hole"];
    for (const { f, ref, label } of featuresOf(ctx, "screw")) {
      if (f.method !== "clearance") continue;
      const miss = missing(f, ["screw", "holeDiameterMm"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const d = f.holeDiameterMm!, screw = f.screw!, nominal = NOMINAL_D_MM[screw], want = nominal + CLEARANCE_EXTRA_MM;
      if (d < nominal) ctx.emit(info.id, "blocked", [ref], m.tooSmall({ ref: label, d, screw, nominal }));
      else if (d < want - 1e-9) ctx.emit(info.id, "warning", [ref], m.tight({ ref: label, d, screw, want, vertical: ctx.process.kind === "fdm" && f.axis === "vertical" }));
      else if (d > want + CLEARANCE_LOOSE_EXTRA_MM + 1e-9) ctx.emit(info.id, "info", [ref], m.loose({ ref: label, d, screw, want }));
    }
  }
};
