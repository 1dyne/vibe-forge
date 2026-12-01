import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { SRC } from "../sources.js";
import { FDM_HOLE_WARN_MM, RESIN_HOLE_WARN_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "hole-too-small",
  title: "Hole smaller than the process's minimum",
  source: `FDM: ${SRC.protolabsFdm} — "Minimum Hole Diameter 2.0mm". Resin: ${SRC.formlabs} — "Holes with a diameter of less than 0.5 mm ... may close during printing"`,
  assumption: false,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `warning when diameter < ${FDM_HOLE_WARN_MM} mm (FDM) / < ${RESIN_HOLE_WARN_MM} mm (resin). (v0.3: the unsourced 'blocked below 2× nozzle' tier was removed)`
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const min = ctx.process.kind === "fdm" ? FDM_HOLE_WARN_MM : RESIN_HOLE_WARN_MM;
    for (const { f, ref, label } of featuresOf(ctx, "hole")) {
      const miss = missing(f, ["diameterMm"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      if (f.diameterMm! < min) ctx.emit(info.id, "warning", [ref], ctx.t["hole-too-small"].small({ ref: label, d: f.diameterMm!, min, blocked: false }));
    }
  }
};
