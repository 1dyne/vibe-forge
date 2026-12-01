import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { FDM_HORIZONTAL_HOLE_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "hole-horizontal-sag",
  title: "Large horizontal hole without supports (FDM)",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `FDM, hole axis horizontal, supports not planned: warning when diameter > ${FDM_HORIZONTAL_HOLE_MM} mm (top of the circle is a flat overhang)`,
  verifyAgainst: "Opened Hubs FDM guide (2026-12-01): it says horizontal holes need support or a 90° reorientation, but names no diameter"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    if (ctx.process.kind !== "fdm") return;
    for (const { f, ref, label } of featuresOf(ctx, "hole")) {
      if (f.axis === "vertical") continue;
      const miss = missing(f, ["diameterMm", "axis"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      if (f.diameterMm! > FDM_HORIZONTAL_HOLE_MM) ctx.emit(info.id, "warning", [ref], ctx.t["hole-horizontal-sag"].sag({ ref: label, d: f.diameterMm!, limit: FDM_HORIZONTAL_HOLE_MM }));
    }
  }
};
