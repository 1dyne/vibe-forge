import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { CLEARANCE_HOLE_MM, CLEARANCE_LOOSE_EXTRA_MM, NOMINAL_D_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "screw-clearance-hole",
  title: "Clearance hole size for a metric screw",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `blocked when hole < screw nominal diameter; warning when hole < medium clearance (${Object.entries(CLEARANCE_HOLE_MM).map(([k, v]) => `${k} ${v}`).join(", ")} mm); info when > table + ${CLEARANCE_LOOSE_EXTRA_MM} mm`,
  verifyAgainst: "ISO 273 (clearance holes for bolts and screws, medium series)"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["screw-clearance-hole"];
    for (const { f, ref, label } of featuresOf(ctx, "screw")) {
      if (f.method !== "clearance") continue;
      const miss = missing(f, ["screw", "holeDiameterMm"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const d = f.holeDiameterMm!, screw = f.screw!, want = CLEARANCE_HOLE_MM[screw], nominal = NOMINAL_D_MM[screw];
      if (d < nominal) ctx.emit(info.id, "blocked", [ref], m.tooSmall({ ref: label, d, screw, nominal }));
      else if (d < want) ctx.emit(info.id, "warning", [ref], m.tight({ ref: label, d, screw, want, vertical: ctx.process.kind === "fdm" && f.axis === "vertical" }));
      else if (d > want + CLEARANCE_LOOSE_EXTRA_MM) ctx.emit(info.id, "info", [ref], m.loose({ ref: label, d, screw, want }));
    }
  }
};
